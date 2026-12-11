import { NextResponse } from "next/server";
import { db } from "@/backend/database/db";
import {
  parseWebhook,
  verifyWebhookSignature,
} from "@/backend/integrations/whatsapp";
import { decryptSecrets } from "@/backend/auth/crypto";
import { applyStatusUpdate } from "@/backend/services/messaging/dispatcher";
import { handleInboundMessage } from "@/backend/services/messaging/bot";
import type { WhatsAppSecrets } from "@/backend/integrations/registry";

/**
 * Webhook de WhatsApp.
 *
 * Es el unico endpoint publico del sistema, asi que concentra tres cuidados:
 *
 *   1. FIRMA. Meta firma cada cuerpo con HMAC-SHA256. Sin verificarla,
 *      cualquiera podria hacerle creer al bot que un inquilino escribio algo.
 *
 *   2. RESPONDER 200 SIEMPRE. Si el endpoint devuelve error, Meta reintenta y
 *      termina desactivando el webhook de la cuenta. Los errores se registran,
 *      no se propagan.
 *
 *   3. IDENTIFICAR LA ORGANIZACION. En un SaaS multi-inmobiliaria, todos los
 *      clientes apuntan al mismo endpoint. El `phone_number_id` que viene en el
 *      cuerpo es lo que dice de quien es el mensaje.
 */

export const dynamic = "force-dynamic";

/** Verificacion inicial del webhook (Meta manda un GET con un desafio). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode !== "subscribe" || !token) {
    return new NextResponse("Bad Request", { status: 400 });
  }

  // Se acepta si el token coincide con el de CUALQUIER organizacion: en el alta
  // todavia no se sabe de quien es el numero.
  const integrations = await db.integration.findMany({
    where: { provider: "WHATSAPP" },
    select: { secretsEncrypted: true },
  });

  for (const integration of integrations) {
    try {
      const secrets = decryptSecrets<WhatsAppSecrets>(integration.secretsEncrypted);
      if (secrets?.verifyToken === token) {
        return new NextResponse(challenge ?? "", { status: 200 });
      }
    } catch {
      // Credencial ilegible: se ignora y se sigue con la siguiente.
    }
  }

  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(request: Request) {
  const raw = await request.text();

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }

  const { messages, statuses } = parseWebhook(payload);

  // FIRMA OBLIGATORIA (falla cerrado). Se valida el cuerpo contra el secreto de
  // cada integracion: solo cuentan las organizaciones cuyo secreto firmo este
  // cuerpo. Sin firma valida no se aplica nada, ni mensajes ni estados.
  const signedBy = await orgsThatSigned(raw, request.headers.get("x-hub-signature-256"));
  if (signedBy.size === 0) {
    console.warn("[whatsapp] cuerpo sin firma valida: descartado");
    return NextResponse.json({ ok: true });
  }

  for (const status of statuses) {
    try {
      await applyStatusUpdate({ ...status, orgIds: [...signedBy] });
    } catch (error) {
      console.error("[whatsapp] fallo al aplicar estado:", error);
    }
  }

  for (const message of messages) {
    try {
      const resolved = await resolveOrg(message.phoneNumberId);
      if (!resolved) {
        console.warn(
          `[whatsapp] mensaje para un phone_number_id desconocido: ${message.phoneNumberId}`,
        );
        continue;
      }

      // El numero tiene que ser de una organizacion que firmo el cuerpo: una
      // inmobiliaria no puede inyectar mensajes en el numero de otra.
      if (!signedBy.has(resolved.orgId)) {
        console.warn("[whatsapp] mensaje para un numero de otra organizacion: descartado");
        continue;
      }

      await handleInboundMessage({
        orgId: resolved.orgId,
        from: message.from,
        text: message.text,
        profileName: message.profileName,
        providerId: message.providerId,
      });
    } catch (error) {
      console.error("[whatsapp] fallo al procesar mensaje:", error);
    }
  }

  return NextResponse.json({ ok: true });
}

/** Organizaciones activas cuyo secreto de app valida la firma del cuerpo. */
async function orgsThatSigned(raw: string, signature: string | null): Promise<Set<string>> {
  const signed = new Set<string>();
  if (!signature) return signed;
  const integrations = await db.integration.findMany({
    where: { provider: "WHATSAPP", isActive: true },
    select: { orgId: true, secretsEncrypted: true },
  });
  for (const integration of integrations) {
    try {
      const appSecret = decryptSecrets<WhatsAppSecrets>(integration.secretsEncrypted)?.appSecret;
      if (appSecret && verifyWebhookSignature(raw, signature, appSecret)) signed.add(integration.orgId);
    } catch {
      // Credencial ilegible: esa organizacion no puede validar nada.
    }
  }
  return signed;
}

/** De que organizacion es el numero que recibio el mensaje. */
async function resolveOrg(phoneNumberId: string): Promise<{ orgId: string } | null> {
  if (!phoneNumberId) return null;

  const integrations = await db.integration.findMany({
    where: { provider: "WHATSAPP", isActive: true },
    select: { orgId: true, config: true },
  });

  for (const integration of integrations) {
    const config = integration.config
      ? (JSON.parse(integration.config) as { phoneNumberId?: string })
      : {};
    if (config.phoneNumberId === phoneNumberId) return { orgId: integration.orgId };
  }

  return null;
}
