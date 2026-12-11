import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SignJWT, jwtVerify } from "jose";
import { decryptSecrets } from "@/backend/auth/crypto";
import { hit, retryMessage } from "@/backend/auth/rate-limit";
import { verifyTotp } from "@/backend/auth/totp";
import { db } from "@/backend/database/db";
import { burnTime, hashPassword, verifyPassword } from "@/backend/auth/password";
import { type UserRole, isStaffRole } from "@/shared/domain/enums";
import {
  PIN_LENGTH,
  checkPin,
  normalizeDigits,
  normalizeDocument,
} from "@/backend/auth/pin";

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
/**
 * La sesion abierta con PIN dura menos que la de contrasena: un PIN de 6
 * digitos es comodo pero mas debil, y suele usarse en el celular que el
 * inquilino presta o pierde. Un dia obliga a volver a escribirlo.
 */
const PIN_SESSION_DAYS = 1;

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

export async function signSession(
  payload: SessionPayload,
  days: number = SESSION_DAYS,
): Promise<string> {
  const { issuedAt: _ignored, ...claims } = payload;
  void _ignored;
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${days}d`)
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

export async function createSession(
  payload: SessionPayload,
  opts: { days?: number } = {},
): Promise<void> {
  const days = opts.days ?? SESSION_DAYS;
  const token = await signSession(payload, days);
  const store = await cookies();

  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: days * 24 * 60 * 60,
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
  return session ? checkSession(session) : null;
});

/**
 * La firma prueba que el token lo emitimos nosotros, no que el usuario siga
 * habilitado: un acceso desactivado o una contrasena restablecida tienen que
 * cortar las sesiones abiertas. Compartido por la cookie (web) y el token
 * Bearer (app movil).
 */
async function checkSession(session: SessionPayload): Promise<SessionPayload | null> {
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { isActive: true, sessionsRevokedAt: true, role: true, orgId: true, contactId: true },
  });
  if (!user || !user.isActive || user.orgId !== session.orgId) return null;
  if (
    user.sessionsRevokedAt &&
    (session.issuedAt ?? 0) < Math.floor(user.sessionsRevokedAt.getTime() / 1000)
  ) {
    return null;
  }
  // El rol y la ficha de contacto son los de la base, no los del token. El rol,
  // para que bajarselo a alguien tenga efecto en el proximo pedido y no cuando
  // vence la sesion. El contactId, porque es la identidad con la que el portal
  // filtra contratos, cuotas y recibos: si se corrige a que persona apunta un
  // usuario, la sesion abierta no puede seguir mostrando los datos del anterior.
  return { ...session, role: user.role as UserRole, contactId: user.contactId };
}

/**
 * Sesion de la app movil: el token viaja en `Authorization: Bearer <token>`
 * (una app nativa no maneja cookies). Mismas verificaciones que la web.
 */
export async function getBearerSession(req: Request): Promise<SessionPayload | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return null;
  const session = await verifySession(token);
  return session ? checkSession(session) : null;
}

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

// --- Ingreso con PIN (portal) ----------------------------------------------

/**
 * Ingreso de inquilinos y propietarios con DOCUMENTO + PIN desde una sola
 * pantalla.
 *
 * Por que documento y no solo PIN: ver `src/backend/auth/pin.ts`. En resumen, un PIN
 * suelto hace que cada intento al azar entre en la cuenta de cualquiera; con
 * el documento, cada intento apunta a una sola persona y el limite por
 * documento lo corta.
 *
 * LIMITES DELIBERADOS (los tres juntos, no uno):
 *   - por documento: frena probar muchos PIN contra una persona;
 *   - por IP: frena probar un PIN contra muchas personas desde un lugar;
 *   - por organizacion: es el unico que ve el ataque repartido entre IP, y
 *     deja rastro en la bitacora para que alguien lo mire.
 *
 * El equipo nunca ve el PIN de nadie: se guarda hasheado y, si se pierde, se
 * genera uno nuevo.
 */
export async function loginWithPin(
  documentRaw: string,
  pinRaw: string,
  ip: string,
  opts: { cookie?: boolean } = {},
): Promise<LoginResult & { mustChangePin?: boolean; token?: string }> {
  const GENERIC = "Documento o PIN incorrectos.";

  const document = normalizeDocument(documentRaw);
  const pin = normalizeDigits(pinRaw);

  if (!document || pin.length !== PIN_LENGTH) {
    await burnTime(pin);
    return { ok: false, error: GENERIC };
  }

  // Limite por documento y por IP. El de la organizacion se evalua abajo, una
  // vez que se sabe a que inmobiliaria pertenece el documento.
  const perDoc = await hit(`pin:doc:${document}`, 5, 15 * 60);
  if (!perDoc.allowed) return { ok: false, error: retryMessage(perDoc.retryAfterSeconds) };
  const perIp = await hit(`pin:ip:${ip}`, 20, 15 * 60);
  if (!perIp.allowed) return { ok: false, error: retryMessage(perIp.retryAfterSeconds) };

  /**
   * Solo usuarios de portal con PIN cargado. Un PIN nunca abre una cuenta del
   * equipo: seis digitos no pueden ser el camino a un administrador.
   *
   * El documento se compara sin puntos ni guiones en memoria porque en la base
   * convive "20123456789" con "20-12345678-9" segun como se haya cargado.
   *
   * ponytail: trae los usuarios de portal con PIN (cientos, no miles) y filtra
   * aca. Con carteras muy grandes, guardar el documento normalizado en una
   * columna indexada.
   */
  const candidates = await db.user.findMany({
    where: {
      isActive: true,
      pinHash: { not: null },
      role: { in: ["TENANT", "LANDLORD"] },
      contact: { docNumber: { not: null } },
    },
    select: {
      id: true,
      orgId: true,
      email: true,
      fullName: true,
      role: true,
      contactId: true,
      pinHash: true,
      pinMustChange: true,
      contact: { select: { docNumber: true } },
    },
  });

  const matching = candidates.filter(
    (u) => normalizeDigits(u.contact?.docNumber ?? "") === document,
  );

  if (matching.length === 0) {
    // Mismo tiempo de respuesta que un PIN equivocado: el mensaje no delata
    // si ese documento existe en la cartera.
    await burnTime(pin);
    return { ok: false, error: GENERIC };
  }

  const verified: typeof matching = [];
  for (const user of matching) {
    if (user.pinHash && (await verifyPassword(pin, user.pinHash))) verified.push(user);
  }

  // Dos personas con el mismo documento Y el mismo PIN en dos inmobiliarias
  // distintas: no se puede saber a cual entrar, asi que no se entra a ninguna.
  if (verified.length !== 1) {
    const user = matching[0]!;
    await db.auditLog.create({
      data: {
        orgId: user.orgId,
        action: "LOGIN",
        entityType: "PIN",
        entityId: null,
        changes: JSON.stringify({ resultado: verified.length === 0 ? "pin-incorrecto" : "ambiguo" }),
        ipAddress: ip,
      },
    });
    const perOrg = await hit(`pin:org:${user.orgId}`, 100, 15 * 60);
    if (!perOrg.allowed) {
      await db.notification.create({
        data: {
          orgId: user.orgId,
          kind: "SYSTEM",
          title: "Muchos intentos fallidos de ingreso al portal",
          body: "Se probaron mas de 100 PIN equivocados en 15 minutos. Puede ser alguien probando PIN al azar.",
          link: "/inquilinos",
          severity: "WARN",
        },
      });
    }
    return { ok: false, error: GENERIC };
  }

  const user = verified[0]!;

  const session: SessionPayload = {
    userId: user.id,
    orgId: user.orgId,
    role: user.role as UserRole,
    email: user.email,
    fullName: user.fullName,
    contactId: user.contactId,
  };

  // La app movil no usa cookies: recibe el token y lo manda como Bearer.
  let token: string | undefined;
  if (opts.cookie === false) token = await signSession(session, PIN_SESSION_DAYS);
  else await createSession(session, { days: PIN_SESSION_DAYS });
  await Promise.all([
    db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
    db.auditLog.create({
      data: {
        orgId: user.orgId,
        userId: user.id,
        action: "LOGIN",
        entityType: "PIN",
        entityId: user.id,
        changes: JSON.stringify({ resultado: "ok" }),
        ipAddress: ip,
      },
    }),
  ]);

  return { ok: true, session, mustChangePin: user.pinMustChange, token };
}

/**
 * Cambia el PIN del usuario de la sesion. Lo usa el inquilino desde el portal;
 * el equipo nunca elige el PIN de nadie, solo genera uno al azar.
 */
export async function changeOwnPin(
  currentPin: string,
  newPin: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSession();

  const limit = await hit(`pin-change:${session.userId}`, 10, 15 * 60);
  if (!limit.allowed) return { ok: false, error: retryMessage(limit.retryAfterSeconds) };

  const user = await db.user.findUniqueOrThrow({
    where: { id: session.userId },
    select: { pinHash: true },
  });
  if (!user.pinHash) return { ok: false, error: "Tu cuenta todavia no tiene PIN." };

  if (!(await verifyPassword(normalizeDigits(currentPin), user.pinHash))) {
    return { ok: false, error: "El PIN actual no es correcto." };
  }

  const checked = checkPin(newPin);
  if (!checked.ok) return { ok: false, error: checked.error };

  await db.user.update({
    where: { id: session.userId },
    data: {
      pinHash: await hashPassword(checked.pin),
      pinSetAt: new Date(),
      pinMustChange: false,
    },
  });

  return { ok: true };
}
