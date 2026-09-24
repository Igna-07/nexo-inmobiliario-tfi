import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SignJWT, jwtVerify } from "jose";
import { decryptSecrets } from "@/lib/crypto";
import { hit, retryMessage } from "@/lib/rate-limit";
import { verifyTotp } from "@/lib/totp";
import { db } from "@/lib/db";
import { burnTime, hashPassword, verifyPassword } from "@/lib/password";
import { type UserRole, isStaffRole } from "@/lib/domain/enums";

/**
 * Autenticacion por sesion firmada en cookie.
 *
 * Se eligio un JWT propio en cookie httpOnly en vez de una libreria de auth
 * completa por dos razones concretas del proyecto:
 *
 * 1. El sistema tiene tres audiencias con permisos muy distintos (staff de la
 *    inmobiliaria, inquilino, propietario) y el rol define que datos puede ver
 *    cada uno. Controlar el contenido del token nosotros hace explicito el
 *    aislamiento en vez de esconderlo detras de un adaptador.
 * 2. El token lleva el orgId, que es la clave del aislamiento multi-tenant.
 *    Toda consulta lo filtra. Que ese dato venga firmado y no de la URL o de un
 *    header es lo que impide que un usuario lea la cartera de otra inmobiliaria.
 *
 * La cookie es httpOnly y sameSite=lax: no la puede leer JavaScript del cliente
 * y no viaja en peticiones cross-site, que cubre XSS y CSRF de navegacion.
 */

const COOKIE_NAME = "renta_session";
const SESSION_DAYS = 7;

function secret(): Uint8Array {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) {
    throw new Error(
      "AUTH_SECRET falta o es demasiado corto (minimo 32 caracteres). Genera uno con: openssl rand -base64 32",
    );
  }
  return new TextEncoder().encode(value);
}

export interface SessionPayload {
  userId: string;
  orgId: string;
  role: UserRole;
  email: string;
  fullName: string;
  /** Ficha de contacto asociada, si el usuario es inquilino o propietario. */
  contactId: string | null;
  /** `iat` del token, en segundos. Solo al leer una sesion, no al emitirla. */
  issuedAt?: number;
}

// --- Contrasenas -----------------------------------------------------------

// Viven en `@/lib/password` para que los scripts de linea de comandos (el seed,
// el alta de usuarios) puedan usarlas sin arrastrar `server-only`.
export { hashPassword, verifyPassword };

// --- Token -----------------------------------------------------------------

export async function signSession(payload: SessionPayload): Promise<string> {
  const { issuedAt: _ignored, ...claims } = payload;
  void _ignored;
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());
}

export async function verifySession(
  token: string,
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), {
      algorithms: ["HS256"],
    });
    if (
      typeof payload.userId !== "string" ||
      typeof payload.orgId !== "string" ||
      typeof payload.role !== "string"
    ) {
      return null;
    }
    return {
      userId: payload.userId,
      orgId: payload.orgId,
      role: payload.role as UserRole,
      email: String(payload.email ?? ""),
      fullName: String(payload.fullName ?? ""),
      contactId:
        typeof payload.contactId === "string" ? payload.contactId : null,
      issuedAt: typeof payload.iat === "number" ? payload.iat : 0,
    };
  } catch {
    return null;
  }
}

// --- Ciclo de vida de la sesion -------------------------------------------

export async function createSession(payload: SessionPayload): Promise<void> {
  const token = await signSession(payload);
  const store = await cookies();

  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

/**
 * Sesion actual, o null si no hay.
 *
 * Envuelta en `cache` de React: durante un mismo render, varios componentes de
 * servidor pueden pedir la sesion y el token se verifica una sola vez.
 */
export const getSession = cache(async (): Promise<SessionPayload | null> => {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await verifySession(token);
  if (!session) return null;

  // La firma prueba que el token lo emitimos nosotros, no que el usuario siga
  // habilitado: un acceso desactivado o una contrasena restablecida tienen que
  // cortar las sesiones abiertas. Una consulta por render (cache de React).
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { isActive: true, sessionsRevokedAt: true, role: true, orgId: true },
  });
  if (!user || !user.isActive || user.orgId !== session.orgId) return null;
  if (
    user.sessionsRevokedAt &&
    (session.issuedAt ?? 0) < Math.floor(user.sessionsRevokedAt.getTime() / 1000)
  ) {
    return null;
  }
  // El rol es el de la base, no el del token: si a alguien le bajan el rol,
  // pierde los permisos en el proximo pedido y no cuando vence la sesion.
  return { ...session, role: user.role as UserRole };
});

/**
 * Instante de revocacion, truncado al segundo porque `iat` del token viene en
 * segundos: una sesion abierta en el mismo segundo (la del propio usuario que
 * acaba de cambiar su contrasena) sigue valiendo.
 */
export function revokeSessionsNow(): Date {
  return new Date(Math.floor(Date.now() / 1000) * 1000);
}

// --- Guardas ---------------------------------------------------------------

export class UnauthorizedError extends Error {
  constructor(message = "Necesitas iniciar sesion.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  constructor(message = "No tenes permisos para esta operacion.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** Sesion obligatoria. Lanza si no hay. */
export async function requireSession(): Promise<SessionPayload> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  return session;
}

/**
 * A donde pertenece cada rol.
 *
 * Un usuario que llega a una seccion que no le corresponde tiene que ser
 * REDIRIGIDO, no rechazado con un error. `requireRole` lanza, y eso esta bien
 * dentro de una Server Action, pero en una pagina produce un 500: una pantalla
 * de error fea y un registro de falla del sistema por algo que no es una falla.
 */
export function homeFor(role: UserRole): string {
  return role === "TENANT" || role === "LANDLORD" ? "/portal" : "/tablero";
}

/**
 * Guarda para PAGINAS: sin sesion va al login; con un rol que no corresponde,
 * a su inicio. Las Server Actions siguen usando requireStaff/requireRole, que
 * lanzan.
 */
export async function requirePageRole(...roles: UserRole[]): Promise<SessionPayload> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!roles.includes(session.role)) redirect(homeFor(session.role));
  return session;
}

/** Sesion de un usuario del staff de la inmobiliaria. */
export async function requireStaff(): Promise<SessionPayload> {
  const session = await requireSession();
  if (!isStaffRole(session.role)) {
    throw new ForbiddenError("Esta seccion es solo para el equipo interno.");
  }
  return session;
}

/** Sesion con uno de los roles indicados. */
export async function requireRole(
  ...roles: UserRole[]
): Promise<SessionPayload> {
  const session = await requireSession();
  if (!roles.includes(session.role)) {
    throw new ForbiddenError();
  }
  return session;
}

// --- Login -----------------------------------------------------------------

export interface LoginResult {
  ok: boolean;
  error?: string;
  session?: SessionPayload;
  /** La contrasena es correcta pero falta el codigo de la verificacion en dos pasos. */
  needsTotp?: boolean;
}

// --- Verificacion en dos pasos -----------------------------------------------

const PENDING_COOKIE = "renta_2fa";
const PENDING_MINUTES = 5;

/**
 * Despues de una contrasena correcta, si el usuario tiene la verificacion en
 * dos pasos activa, NO se abre la sesion: se deja una marca firmada de cinco
 * minutos que solo sirve para pedir el codigo. Sin el codigo no hay sesion.
 */
async function startPendingTotp(userId: string): Promise<void> {
  const token = await new SignJWT({ userId, purpose: "2fa" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${PENDING_MINUTES}m`)
    .sign(secret());
  (await cookies()).set(PENDING_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: PENDING_MINUTES * 60,
  });
}

/** Usuario con el login a medias (contrasena ok, falta el codigo), o null. */
export async function pendingTotpUserId(): Promise<string | null> {
  const token = (await cookies()).get(PENDING_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    return payload.purpose === "2fa" && typeof payload.userId === "string" ? payload.userId : null;
  } catch {
    return null;
  }
}

/**
 * Segundo paso del login: valida el codigo y recien ahi abre la sesion.
 * Cinco intentos cada cinco minutos por usuario: un codigo de 6 digitos no
 * aguanta fuerza bruta sin limite.
 */
export async function completeTotpLogin(code: string): Promise<LoginResult> {
  const userId = await pendingTotpUserId();
  if (!userId) return { ok: false, error: "Se vencio el tiempo. Ingresa de nuevo con tu contrasena." };

  const limit = await hit(`totp:${userId}`, 5, 300);
  if (!limit.allowed) return { ok: false, error: retryMessage(limit.retryAfterSeconds) };

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      orgId: true,
      email: true,
      fullName: true,
      role: true,
      contactId: true,
      isActive: true,
      totpSecretEncrypted: true,
      totpEnabledAt: true,
    },
  });
  if (!user?.isActive || !user.totpEnabledAt || !user.totpSecretEncrypted) {
    return { ok: false, error: "No se pudo verificar. Ingresa de nuevo." };
  }
  const totp = decryptSecrets<{ secret: string }>(user.totpSecretEncrypted);
  if (!totp || !verifyTotp(totp.secret, code)) {
    return { ok: false, error: "El codigo no es correcto." };
  }

  const session: SessionPayload = {
    userId: user.id,
    orgId: user.orgId,
    role: user.role as UserRole,
    email: user.email,
    fullName: user.fullName,
    contactId: user.contactId,
  };
  (await cookies()).delete(PENDING_COOKIE);
  await createSession(session);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return { ok: true, session };
}

/**
 * Valida credenciales y abre la sesion.
 *
 * El mensaje de error es identico para usuario inexistente y contrasena
 * incorrecta, a proposito: distinguirlos le confirmaria a un atacante que
 * direcciones estan registradas.
 */
export async function login(
  email: string,
  password: string,
): Promise<LoginResult> {
  const normalized = email.trim().toLowerCase();

  const user = await db.user.findFirst({
    where: { email: normalized, isActive: true },
    select: {
      id: true,
      orgId: true,
      email: true,
      fullName: true,
      role: true,
      passwordHash: true,
      contactId: true,
      totpEnabledAt: true,
    },
  });

  const GENERIC = "Email o contrasena incorrectos.";

  if (!user) {
    // Se compara igual contra un hash ficticio para que el tiempo de respuesta
    // no delate si el usuario existe.
    await burnTime(password);
    return { ok: false, error: GENERIC };
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return { ok: false, error: GENERIC };

  if (user.totpEnabledAt) {
    await startPendingTotp(user.id);
    return { ok: true, needsTotp: true };
  }

  const session: SessionPayload = {
    userId: user.id,
    orgId: user.orgId,
    role: user.role as UserRole,
    email: user.email,
    fullName: user.fullName,
    contactId: user.contactId,
  };

  await createSession(session);
  await db.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  return { ok: true, session };
}
