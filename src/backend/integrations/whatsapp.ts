/**
 * NOTA sobre `server-only`: este modulo NO lo importa a proposito.
 *
 * `server-only` sirve para que un componente de cliente no pueda importar
 * codigo de servidor, pero tambien rompe los scripts de linea de comandos
 * (la corrida diaria, el seed), que son servidor igual. Ver la nota 15 de
 * docs/PROGRESS.md: es el mismo motivo por el que `hashPassword` no vive en
 * `auth.ts`.
 *
 * La proteccion real la da que este archivo usa modulos nativos de Node y
 * variables de entorno: si alguien lo importara desde un componente de
 * cliente, el build de Next falla al intentar empaquetar `node:crypto` para
 * el navegador. Falla en el build, que es donde tiene que fallar.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import {
  requireIntegration,
  type WhatsAppConfig,
  type WhatsAppSecrets,
} from "@/backend/integrations/registry";

/**
 * Adaptador de WhatsApp Business Cloud API (Meta, directo, sin BSP).
 *
 * DECISION: se integra la Cloud API de Meta directamente en vez de contratar un
 * BSP (Twilio, 360dialog, Wati). Razones:
 *
 *   1. Somos el proveedor de software, no el usuario final: el argumento de
 *      "una PyME conviene que arranque con un BSP" no aplica, porque el equipo
 *      de desarrollo somos nosotros.
 *   2. Un BSP agrega un margen sobre CADA mensaje. Con cientos de inmobiliarias
 *      enviando avisos de vencimiento todos los meses, ese margen es el costo
 *      variable mas grande del producto.
 *   3. La infraestructura de la Cloud API es gratis; solo se paga a Meta por
 *      plantilla enviada.
 *
 * Toda la superficie de Meta queda encapsulada en este archivo, asi que si un
 * dia conviene un BSP, se implementa la misma interfaz y no cambia nada mas.
 *
 * COSTOS, dato con fecha: hoy los mensajes dentro de la ventana de servicio de
 * 24 horas son gratis, pero desde el 1 de octubre de 2026 Meta cobra TODO
 * mensaje de servicio saliente por API. Por eso el bot esta disenado para
 * resolver en pocos turnos y no para conversar.
 */

const DEFAULT_API_VERSION = "v21.0";

export interface SendResult {
  ok: boolean;
  /** Identificador del mensaje en Meta (wamid...), para cruzar los webhooks. */
  providerId?: string;
  error?: string;
  /** true si reintentar tiene sentido (corte de red, 5xx, limite de tasa). */
  retryable?: boolean;
}

interface GraphError {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

/**
 * Normaliza un telefono argentino al formato E.164 que exige Meta.
 *
 * Es mas delicado de lo que parece. En Argentina la gente escribe el mismo
 * numero de seis formas: "11 5555-1234", "011 15 5555-1234", "+54 9 11 ...".
 * Meta exige "5491155551234". El 9 despues del 54 marca movil y es obligatorio
 * para WhatsApp; el 15 es un resto de la epoca de la telefonia fija y hay que
 * sacarlo.
 *
 * @returns el numero normalizado, o null si no parece un telefono valido.
 */
export function toE164Argentina(raw: string | null | undefined): string | null {
  if (!raw) return null;

  let digits = raw.replace(/\D/g, "");
  if (digits.length < 8) return null;

  // Prefijo internacional escrito como 0054.
  if (digits.startsWith("00")) digits = digits.slice(2);

  if (digits.startsWith("54")) {
    let rest = digits.slice(2);
    // Se saca el 0 de larga distancia nacional si quedo pegado.
    if (rest.startsWith("0")) rest = rest.slice(1);
    // Se asegura el 9 de movil.
    if (!rest.startsWith("9")) rest = `9${rest}`;
    // Se saca el 15 que a veces queda entre el codigo de area y el numero.
    rest = rest.replace(/^9(\d{2,4})15(\d{6,8})$/, "9$1$2");
    const full = `54${rest}`;
    return full.length >= 12 && full.length <= 15 ? full : null;
  }

  // Numero local: se le agrega el prefijo de pais y el 9 de movil.
  let local = digits;
  if (local.startsWith("0")) local = local.slice(1);
  local = local.replace(/^(\d{2,4})15(\d{6,8})$/, "$1$2");

  const full = `549${local}`;
  return full.length >= 12 && full.length <= 15 ? full : null;
}

// --- Envio -----------------------------------------------------------------

export interface TemplateMessage {
  to: string;
  templateName: string;
  /** Codigo de idioma de la plantilla aprobada en Meta. */
  languageCode?: string;
  /** Variables posicionales del cuerpo, en orden. */
  bodyVariables?: string[];
}

/**
 * Envia una plantilla aprobada. Es el unico modo permitido de INICIAR una
 * conversacion o de escribir fuera de la ventana de 24 horas.
 */
export async function sendTemplate(
  orgId: string,
  message: TemplateMessage,
): Promise<SendResult> {
  const to = toE164Argentina(message.to);
  if (!to) {
    return {
      ok: false,
      error: `El telefono "${message.to}" no es valido.`,
      retryable: false,
    };
  }

  return post(orgId, {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: message.templateName,
      language: { code: message.languageCode ?? "es_AR" },
      ...(message.bodyVariables && message.bodyVariables.length > 0
        ? {
            components: [
              {
                type: "body",
                parameters: message.bodyVariables.map((text) => ({
                  type: "text",
                  text,
                })),
              },
            ],
          }
        : {}),
    },
  });
}

/**
 * Envia texto libre. Solo funciona DENTRO de la ventana de 24 horas; fuera,
 * Meta lo rechaza. Es lo que usa el bot para responder.
 */
export async function sendText(
  orgId: string,
  to: string,
  body: string,
): Promise<SendResult> {
  const normalized = toE164Argentina(to);
  if (!normalized) {
    return { ok: false, error: `El telefono "${to}" no es valido.`, retryable: false };
  }

  return post(orgId, {
    messaging_product: "whatsapp",
    to: normalized,
    type: "text",
    // preview_url en false: un link de pago con vista previa se ve peor y filtra
    // el destino a los servidores de Meta.
    text: { body: body.slice(0, 4096), preview_url: false },
  });
}

/** Marca como leido el mensaje del usuario. Muestra el tilde azul. */
export async function markAsRead(
  orgId: string,
  providerMessageId: string,
): Promise<SendResult> {
  return post(orgId, {
    messaging_product: "whatsapp",
    status: "read",
    message_id: providerMessageId,
  });
}

async function post(
  orgId: string,
  payload: Record<string, unknown>,
): Promise<SendResult> {
  let config: WhatsAppConfig;
  let secrets: WhatsAppSecrets;

  try {
    const integration = await requireIntegration<WhatsAppConfig, WhatsAppSecrets>(
      orgId,
      "WHATSAPP",
    );
    config = integration.config;
    secrets = integration.secrets;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Integracion no disponible",
      // Falta configuracion: reintentar no lo va a arreglar.
      retryable: false,
    };
  }

  const version = config.apiVersion ?? DEFAULT_API_VERSION;
  const url = `https://graph.facebook.com/${version}/${config.phoneNumberId}/messages`;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secrets.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      // Sin esto, un cuelgue de Meta bloquearia el worker indefinidamente.
      signal: AbortSignal.timeout(20_000),
    });

    const json = (await response.json()) as GraphError & {
      messages?: { id: string }[];
    };

    if (!response.ok) {
      const code = json.error?.code;
      return {
        ok: false,
        error: `Meta ${response.status}: ${json.error?.message ?? "sin detalle"}`,
        // 4 = limite de tasa, 80007 = limite de la cuenta, 5xx = problema de Meta.
        retryable:
          response.status >= 500 || code === 4 || code === 80007 || code === 130429,
      };
    }

    return { ok: true, providerId: json.messages?.[0]?.id };
  } catch (error) {
    // Corte de red o timeout: siempre vale la pena reintentar.
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Error de red",
      retryable: true,
    };
  }
}

// --- Webhooks --------------------------------------------------------------

/**
 * Valida la firma `X-Hub-Signature-256` de un webhook de Meta.
 *
 * El endpoint del webhook es publico por necesidad, asi que sin esta
 * verificacion cualquiera podria hacerle creer al sistema que un inquilino
 * escribio algo. Se compara en tiempo constante para no filtrar informacion por
 * el tiempo de respuesta.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): boolean {
  if (!signatureHeader?.startsWith("sha256=")) return false;

  const expected = createHmac("sha256", appSecret)
    .update(rawBody, "utf8")
    .digest("hex");

  const received = signatureHeader.slice("sha256=".length);
  if (received.length !== expected.length) return false;

  return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

export interface InboundMessage {
  /** ID del mensaje en Meta. */
  providerId: string;
  /** Telefono del remitente, en E.164. */
  from: string;
  /** Nombre del perfil de WhatsApp, si Meta lo comparte. */
  profileName?: string;
  text: string;
  timestamp: Date;
  /** ID del numero de la inmobiliaria que lo recibio. Sirve para saber a que organizacion pertenece. */
  phoneNumberId: string;
}

export interface StatusUpdate {
  providerId: string;
  /** sent | delivered | read | failed */
  status: string;
  timestamp: Date;
  error?: string;
}

export interface ParsedWebhook {
  messages: InboundMessage[];
  statuses: StatusUpdate[];
}

/**
 * Extrae mensajes y actualizaciones de estado del cuerpo de un webhook.
 *
 * Meta manda una estructura muy anidada y con campos que aparecen y desaparecen
 * segun el tipo de evento. Se navega defensivamente: un webhook con una forma
 * inesperada devuelve listas vacias en vez de romper el endpoint, porque si el
 * endpoint devuelve error Meta lo reintenta y termina desactivandolo.
 */
/** Nota legible para un mensaje que no es texto. */
function mediaNote(msg: {
  type?: string;
  image?: { caption?: string };
  video?: { caption?: string };
  document?: { caption?: string; filename?: string };
  location?: { name?: string; address?: string };
}): string | undefined {
  const withCaption = (label: string, caption?: string) => (caption ? `${label}: ${caption}` : label);
  switch (msg.type) {
    case "audio":
    case "voice":
      return "[Mensaje de voz: todavia no se escucha desde el panel]";
    case "image":
      return withCaption("[Foto]", msg.image?.caption);
    case "video":
      return withCaption("[Video]", msg.video?.caption);
    case "document":
      return withCaption(`[Documento ${msg.document?.filename ?? ""}]`.replace(" ]", "]"), msg.document?.caption);
    case "location":
      return withCaption("[Ubicacion]", msg.location?.name ?? msg.location?.address);
    case "sticker":
      return "[Sticker]";
    case "contacts":
      return "[Compartio un contacto]";
    default:
      return undefined;
  }
}

export function parseWebhook(payload: unknown): ParsedWebhook {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];

  const body = payload as {
    entry?: {
      changes?: {
        value?: {
          metadata?: { phone_number_id?: string };
          contacts?: { profile?: { name?: string }; wa_id?: string }[];
          messages?: {
            id?: string;
            from?: string;
            timestamp?: string;
            type?: string;
            text?: { body?: string };
            button?: { text?: string };
            interactive?: {
              button_reply?: { title?: string };
              list_reply?: { title?: string };
            };
            image?: { caption?: string };
            video?: { caption?: string };
            document?: { caption?: string; filename?: string };
            location?: { name?: string; address?: string };
          }[];
          statuses?: {
            id?: string;
            status?: string;
            timestamp?: string;
            errors?: { title?: string; message?: string }[];
          }[];
        };
      }[];
    }[];
  };

  for (const entry of body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;

      const phoneNumberId = value.metadata?.phone_number_id ?? "";
      const profileName = value.contacts?.[0]?.profile?.name;

      for (const msg of value.messages ?? []) {
        if (!msg.id || !msg.from) continue;

        // Texto y respuestas a botones entran tal cual. Audios, fotos y demas
        // entran como una nota: el equipo tiene que ver que el cliente escribio
        // aunque el archivo todavia no se descargue al panel.
        const text =
          msg.text?.body ??
          msg.button?.text ??
          msg.interactive?.button_reply?.title ??
          msg.interactive?.list_reply?.title ??
          mediaNote(msg);

        if (!text) continue;

        messages.push({
          providerId: msg.id,
          from: msg.from,
          profileName,
          text,
          timestamp: msg.timestamp
            ? new Date(Number(msg.timestamp) * 1000)
            : new Date(),
          phoneNumberId,
        });
      }

      for (const st of value.statuses ?? []) {
        if (!st.id || !st.status) continue;
        statuses.push({
          providerId: st.id,
          status: st.status,
          timestamp: st.timestamp
            ? new Date(Number(st.timestamp) * 1000)
            : new Date(),
          error: st.errors?.[0]?.message ?? st.errors?.[0]?.title,
        });
      }
    }
  }

  return { messages, statuses };
}

/** Prueba de conexion: pide los datos del numero configurado. */
export async function testConnection(
  orgId: string,
): Promise<{ ok: boolean; detail: string }> {
  try {
    const { config, secrets } = await requireIntegration<
      WhatsAppConfig,
      WhatsAppSecrets
    >(orgId, "WHATSAPP");

    const version = config.apiVersion ?? DEFAULT_API_VERSION;
    const response = await fetch(
      `https://graph.facebook.com/${version}/${config.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
      {
        headers: { Authorization: `Bearer ${secrets.accessToken}` },
        signal: AbortSignal.timeout(15_000),
      },
    );

    const json = (await response.json()) as GraphError & {
      display_phone_number?: string;
      verified_name?: string;
      quality_rating?: string;
    };

    if (!response.ok) {
      return {
        ok: false,
        detail: `Meta ${response.status}: ${json.error?.message ?? "sin detalle"}`,
      };
    }

    return {
      ok: true,
      detail: `${json.verified_name ?? "sin nombre"} · ${json.display_phone_number ?? ""} · calidad ${json.quality_rating ?? "n/d"}`,
    };
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : "Error de conexion",
    };
  }
}
