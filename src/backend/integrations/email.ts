import { db } from "@/backend/database/db";
import {
  findIntegration,
  type EmailConfig,
  type EmailSecrets,
} from "@/backend/integrations/registry";
import type { SendResult } from "@/backend/integrations/whatsapp";

/**
 * Email saliente por Resend (deuda D16).
 *
 * DECISION: Resend y no SMTP. Es una llamada HTTP con JSON: no hace falta una
 * libreria de SMTP, no hay puertos bloqueados por el proveedor de hosting, y
 * acepta una clave de idempotencia, que es lo que impide que un reintento del
 * despachador mande el mismo aviso dos veces. Toda la superficie de Resend vive
 * en `sendWithResend`; cambiar de proveedor es reescribir esa funcion.
 *
 * Solo texto plano: los avisos son de dos lineas y un HTML armado a mano se ve
 * distinto en cada cliente de correo. Cuando haya que mandar liquidaciones con
 * formato, se agrega `html` al pedido.
 */

const RESEND_URL = "https://api.resend.com/emails";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  /** Misma clave, mismo envio: Resend descarta el duplicado durante 24 horas. */
  idempotencyKey?: string;
}

const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

export function isEmailAddress(value: string): boolean {
  return EMAIL_RE.test(value);
}

/** `"Inmobiliaria Sur" <avisos@sur.com.ar>`, sin comillas ni saltos que rompan el encabezado. */
export function formatFrom(address: string, name?: string): string {
  const clean = (name ?? "").replace(/["\r\n<>]/g, "").trim();
  return clean ? `"${clean}" <${address}>` : address;
}

/**
 * Envia un email por Resend. No lee la base: recibe las credenciales ya
 * descifradas y el `fetch` a usar, asi se puede probar sin red.
 */
export async function sendWithResend(
  config: EmailConfig,
  secrets: EmailSecrets,
  message: EmailMessage,
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  if (!isEmailAddress(message.to)) {
    return { ok: false, error: `"${message.to}" no es un email valido.`, retryable: false };
  }

  let res: Response;
  try {
    res = await fetchImpl(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secrets.apiKey}`,
        "Content-Type": "application/json",
        ...(message.idempotencyKey ? { "Idempotency-Key": message.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: formatFrom(config.fromAddress, config.fromName),
        to: [message.to],
        subject: message.subject.replace(/[\r\n]+/g, " ").slice(0, 200),
        text: message.text,
        ...(config.replyTo ? { reply_to: config.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    // Corte de red o timeout: el pedido pudo no haber llegado. Se reintenta con
    // la misma clave de idempotencia, asi que no hay riesgo de duplicar.
    // "fetch failed" no dice nada: la causa real (ENOTFOUND, ECONNRESET,
    // timeout) viene adentro.
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    const detail = cause?.code ?? cause?.message ?? (error instanceof Error ? error.message : "error de red");
    return {
      ok: false,
      error: `No se pudo contactar a Resend: ${detail}`,
      retryable: true,
    };
  }

  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (res.ok && data.id) return { ok: true, providerId: data.id };

  return {
    ok: false,
    error: `Resend respondio ${res.status}: ${data.message ?? "sin detalle"}`,
    // 429 y 5xx se arreglan solos; un 4xx (clave invalida, dominio sin
    // verificar) no, y reintentarlo solo gasta intentos.
    retryable: res.status === 429 || res.status >= 500,
  };
}

/** Envia con la integracion de email de la organizacion. */
export async function sendEmail(orgId: string, message: EmailMessage): Promise<SendResult> {
  const integration = await findIntegration<EmailConfig, EmailSecrets>(orgId, "EMAIL");
  if (!integration) {
    return {
      ok: false,
      error: "La integracion de email no esta configurada o esta apagada.",
      retryable: false,
    };
  }
  const fromName =
    integration.config.fromName ||
    (await db.organization.findUnique({ where: { id: orgId }, select: { name: true } }))?.name;
  return sendWithResend({ ...integration.config, fromName }, integration.secrets, message);
}

/** Si la organizacion tiene el email activo. No descifra nada. */
export async function emailEnabled(orgId: string): Promise<boolean> {
  const row = await db.integration.findFirst({
    where: { orgId, provider: "EMAIL", isActive: true, secretsEncrypted: { not: null } },
    select: { id: true },
  });
  return Boolean(row);
}

/**
 * Prueba de conexion: manda un email de verdad a quien aprieta el boton.
 *
 * Es la unica prueba que sirve. Una clave de solo envio no puede consultar
 * nada mas en Resend, y lo que suele fallar es el dominio sin verificar, que
 * solo aparece al enviar.
 */
export async function testConnection(
  orgId: string,
  to: string,
): Promise<{ ok: boolean; detail: string }> {
  const result = await sendEmail(orgId, {
    to,
    subject: "Prueba de email de Renta",
    text: "Si te llego este correo, los avisos por email de Renta estan funcionando.",
  });
  return result.ok
    ? { ok: true, detail: `Te mandamos un email de prueba a ${to}. Revisa la bandeja (y el spam).` }
    : { ok: false, detail: result.error ?? "No se pudo enviar." };
}
