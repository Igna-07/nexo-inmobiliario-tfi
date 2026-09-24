"use server";

import { appUrl } from "@/lib/app-url";
import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { emailEnabled, isEmailAddress, sendEmail } from "@/lib/integrations/email";
import { requireRole, revokeSessionsNow } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { db } from "@/lib/db";
import { STAFF_ROLES, type UserRole } from "@/lib/domain/enums";

/**
 * Alta y administracion del equipo comercial (staff): captadores, closers,
 * gerentes y contables.
 *
 * Solo ADMIN y MANAGER pueden dar de alta gente o tocar cuentas ajenas. Un
 * MANAGER no puede crear ni promover a ADMIN, ni tocar (rol, baja, reset) a un
 * usuario que ya es ADMIN: si pudiera, cualquier gerente se podria adueñar de
 * la cuenta de un administrador. Nadie puede desactivarse ni cambiarse el rol
 * a si mismo, y la organizacion siempre tiene que conservar al menos un ADMIN
 * activo, o nadie podria volver a dar altas.
 *
 * La contrasena temporal se muestra en pantalla UNA sola vez y, si la
 * inmobiliaria tiene el email configurado, tambien se le manda a la persona.
 * El generador y el envio son una copia deliberada de los de
 * `contactos/actions.ts` (ese archivo es "use server" y no se puede importar).
 */

export interface MemberActionState {
  ok?: boolean;
  error?: string;
  tempPassword?: string;
  email?: string;
  /** Resultado del envio por email: null si el email no esta configurado. */
  emailed?: { ok: boolean; error?: string } | null;
}

export interface RowActionState {
  ok?: boolean;
  error?: string;
}

/** Alfabeto sin caracteres ambiguos (0/O, 1/l/I): se dicta por telefono. */
const TEMP_PASSWORD_ALPHABET =
  "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

function generateTempPassword(length = 12): string {
  // randomInt y no un byte modulo el alfabeto: el modulo sesga hacia las
  // primeras letras.
  let out = "";
  for (let i = 0; i < length; i++) {
    out += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return out;
}

async function emailTempPassword(
  orgId: string,
  to: string,
  tempPassword: string,
  intro: string,
): Promise<MemberActionState["emailed"]> {
  if (!(await emailEnabled(orgId))) return null;
  const loginUrl = `${await appUrl()}/login`;
  const result = await sendEmail(orgId, {
    to,
    subject: "Tu acceso al sistema",
    text:
      `${intro}\n\n` +
      `Entrá en ${loginUrl}\nUsuario: ${to}\nContraseña temporal: ${tempPassword}\n\n` +
      `Al entrar, cambiala por una propia desde "Cambiar contraseña".`,
  });
  return { ok: result.ok, error: result.error };
}

/** Administradores activos de la organizacion, para no dejarla sin ninguno. */
function activeAdminCount(orgId: string): Promise<number> {
  return db.user.count({ where: { orgId, role: "ADMIN", isActive: true } });
}

/** Usuario de staff de la org que ADMIN/MANAGER puede administrar. */
function findManageableMember(orgId: string, userId: string) {
  return db.user.findFirst({
    where: { id: userId, orgId, role: { in: STAFF_ROLES as string[] } },
    select: { id: true, role: true, isActive: true, email: true },
  });
}

export async function createMemberAction(
  _prev: MemberActionState,
  formData: FormData,
): Promise<MemberActionState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const phone = String(formData.get("phone") ?? "").trim() || null;
  const role = String(formData.get("role") ?? "") as UserRole;

  if (!fullName) return { error: "Falta el nombre." };
  if (!isEmailAddress(email)) return { error: "El email no es valido." };
  if (!(STAFF_ROLES as readonly string[]).includes(role)) {
    return { error: "Elegi un rol valido." };
  }
  if (role === "ADMIN" && session.role !== "ADMIN") {
    return { error: "Solo un administrador puede sumar a otro administrador." };
  }

  // El email es unico en toda la instancia, no solo dentro de la org: el
  // login busca por email sin filtrar por organizacion.
  const existing = await db.user.findFirst({ where: { email }, select: { id: true } });
  if (existing) {
    return { error: `Ya existe un usuario con el email ${email}.` };
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);

  await db.user.create({
    data: { orgId: session.orgId, email, passwordHash, fullName, phone, role },
  });

  revalidatePath("/equipo");
  const emailed = await emailTempPassword(
    session.orgId,
    email,
    tempPassword,
    "Te sumaron al equipo comercial. Ya podes entrar al sistema.",
  );
  return { ok: true, tempPassword, email, emailed };
}

export async function resetMemberPasswordAction(
  _prev: MemberActionState,
  formData: FormData,
): Promise<MemberActionState> {
  const session = await requireRole("ADMIN", "MANAGER");
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { error: "Falta el usuario." };

  const user = await findManageableMember(session.orgId, userId);
  if (!user) return { error: "No existe el usuario." };
  if (user.role === "ADMIN" && session.role !== "ADMIN") {
    return { error: "Solo un administrador puede restablecer la contrasena de otro administrador." };
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  await db.user.update({
    where: { id: user.id },
    // Recuperacion de cuenta: si perdio el celular, tambien se le apaga la
    // verificacion en dos pasos (la vuelve a activar desde Mi cuenta).
    data: { passwordHash, sessionsRevokedAt: revokeSessionsNow(), totpEnabledAt: null, totpSecretEncrypted: null },
  });

  revalidatePath("/equipo");
  const emailed = await emailTempPassword(
    session.orgId,
    user.email,
    tempPassword,
    "Se restablecio tu contrasena.",
  );
  return { ok: true, tempPassword, email: user.email, emailed };
}

export async function setMemberActiveAction(
  _prev: RowActionState,
  formData: FormData,
): Promise<RowActionState> {
  const session = await requireRole("ADMIN", "MANAGER");
  const userId = String(formData.get("userId") ?? "");
  const active = formData.get("active") === "true";
  if (!userId) return { error: "Falta el usuario." };
  if (userId === session.userId) return { error: "No podes desactivar tu propia cuenta." };

  const user = await findManageableMember(session.orgId, userId);
  if (!user) return { error: "No existe el usuario." };
  if (user.role === "ADMIN" && session.role !== "ADMIN") {
    return { error: "Solo un administrador puede desactivar a otro administrador." };
  }
  if (!active && user.role === "ADMIN" && (await activeAdminCount(session.orgId)) <= 1) {
    return { error: "Tiene que quedar al menos un administrador activo." };
  }

  await db.user.update({
    where: { id: user.id },
    data: { isActive: active, ...(active ? {} : { sessionsRevokedAt: revokeSessionsNow() }) },
  });

  revalidatePath("/equipo");
  return { ok: true };
}

export async function setMemberRoleAction(
  _prev: RowActionState,
  formData: FormData,
): Promise<RowActionState> {
  const session = await requireRole("ADMIN", "MANAGER");
  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "") as UserRole;
  if (!userId) return { error: "Falta el usuario." };
  if (!(STAFF_ROLES as readonly string[]).includes(role)) return { error: "Rol invalido." };
  if (userId === session.userId) return { error: "No podes cambiar tu propio rol." };

  const user = await findManageableMember(session.orgId, userId);
  if (!user) return { error: "No existe el usuario." };
  if (session.role !== "ADMIN" && (user.role === "ADMIN" || role === "ADMIN")) {
    return { error: "Solo un administrador puede asignar o modificar el rol de administrador." };
  }
  if (user.role === "ADMIN" && role !== "ADMIN" && (await activeAdminCount(session.orgId)) <= 1) {
    return { error: "Tiene que quedar al menos un administrador activo." };
  }
  if (user.role === role) return { ok: true };

  await db.user.update({ where: { id: user.id }, data: { role } });
  revalidatePath("/equipo");
  return { ok: true };
}
