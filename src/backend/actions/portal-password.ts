"use server";

import { createSession, requireSession, revokeSessionsNow } from "@/backend/auth/auth";
import { hashPassword, verifyPassword } from "@/backend/auth/password";
import { hit, retryMessage } from "@/backend/auth/rate-limit";
import { db } from "@/backend/database/db";

/**
 * Cambio de contrasena desde el portal.
 *
 * Es lo que le permite a un inquilino o propietario reemplazar la contrasena
 * temporal que le paso el operador por WhatsApp (D21) por una propia. Pide la
 * actual para evitar que alguien que dejo la sesion abierta en una compu
 * compartida se la cambie a otro.
 */
export interface ChangePasswordState {
  ok?: boolean;
  error?: string;
}

export async function changePasswordAction(
  _prev: ChangePasswordState,
  formData: FormData,
): Promise<ChangePasswordState> {
  const session = await requireSession();

  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const repeat = String(formData.get("repeat") ?? "");

  if (!current) return { error: "Ingresa tu contrasena actual." };
  const limit = await hit(`pwchange:${session.userId}`, 10, 900);
  if (!limit.allowed) return { error: retryMessage(limit.retryAfterSeconds) };
  if (next.length < 10) {
    return { error: "La contrasena nueva tiene que tener al menos 10 caracteres." };
  }
  if (next !== repeat) return { error: "Las contrasenas nuevas no coinciden." };

  const user = await db.user.findFirst({
    where: { id: session.userId, orgId: session.orgId },
    select: { id: true, passwordHash: true },
  });
  if (!user) return { error: "No se encontro el usuario." };

  const valid = await verifyPassword(current, user.passwordHash);
  if (!valid) return { error: "La contrasena actual no es correcta." };

  const passwordHash = await hashPassword(next);
  // Cierra las demas sesiones abiertas (otro celular, una compu prestada); la
  // actual tambien cae (se emitio antes), asi que se le abre una nueva.
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash, sessionsRevokedAt: revokeSessionsNow() },
  });
  await createSession({
    userId: session.userId,
    orgId: session.orgId,
    role: session.role,
    email: session.email,
    fullName: session.fullName,
    contactId: session.contactId,
  });

  return { ok: true };
}
