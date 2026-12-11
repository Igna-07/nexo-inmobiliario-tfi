"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { decryptSecrets, encryptSecrets } from "@/backend/auth/crypto";
import { hit, retryMessage } from "@/backend/auth/rate-limit";
import { generateTotpSecret, totpUri, verifyTotp } from "@/backend/auth/totp";

export interface TotpState {
  ok?: boolean;
  error?: string;
  message?: string;
  /** Solo al empezar la activacion: la clave para cargar en la app. */
  secret?: string;
  uri?: string;
}

/**
 * Empieza la activacion: genera una clave nueva y la guarda cifrada, todavia
 * sin activar. Recien se activa cuando el usuario prueba un codigo valido:
 * asi nadie queda afuera por haber cargado mal la clave.
 */
export async function startTotpAction(): Promise<TotpState> {
  const session = await requireStaff();
  const user = await db.user.findUnique({ where: { id: session.userId }, select: { totpEnabledAt: true } });
  if (user?.totpEnabledAt) return { error: "La verificacion en dos pasos ya esta activa." };

  const secret = generateTotpSecret();
  await db.user.update({
    where: { id: session.userId },
    data: { totpSecretEncrypted: encryptSecrets({ secret }) },
  });
  return { ok: true, secret, uri: totpUri(secret, session.email) };
}

async function checkCode(userId: string, code: string): Promise<string | null> {
  const limit = await hit(`totp-setup:${userId}`, 5, 300);
  if (!limit.allowed) return retryMessage(limit.retryAfterSeconds);
  const user = await db.user.findUnique({ where: { id: userId }, select: { totpSecretEncrypted: true } });
  const totp = user?.totpSecretEncrypted ? decryptSecrets<{ secret: string }>(user.totpSecretEncrypted) : null;
  if (!totp || !verifyTotp(totp.secret, code)) {
    return "El codigo no es correcto. Revisa la hora del celular y proba de nuevo.";
  }
  return null;
}

/** Confirma la activacion con un codigo de la app. */
export async function confirmTotpAction(_prev: TotpState, formData: FormData): Promise<TotpState> {
  const session = await requireStaff();
  const error = await checkCode(session.userId, String(formData.get("code") ?? ""));
  if (error) return { error };
  await db.user.update({ where: { id: session.userId }, data: { totpEnabledAt: new Date() } });
  revalidatePath("/cuenta");
  return { ok: true, message: "Listo: desde ahora, al ingresar se te va a pedir el codigo." };
}

/** Desactiva la verificacion. Pide un codigo vigente: una sesion olvidada abierta no alcanza. */
export async function disableTotpAction(_prev: TotpState, formData: FormData): Promise<TotpState> {
  const session = await requireStaff();
  const error = await checkCode(session.userId, String(formData.get("code") ?? ""));
  if (error) return { error };
  await db.user.update({
    where: { id: session.userId },
    data: { totpEnabledAt: null, totpSecretEncrypted: null },
  });
  revalidatePath("/cuenta");
  return { ok: true, message: "Verificacion en dos pasos desactivada." };
}
