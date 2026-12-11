import { db } from "@/backend/database/db";
import { sendTemplate, sendText } from "@/backend/integrations/whatsapp";
import { sendEmail } from "@/backend/integrations/email";
import {
  AUTOMATION_EVENT_LABELS,
  type AutomationEvent,
  type Channel,
} from "@/shared/domain/automation-enums";

/**
 * DESPACHADOR DE LA COLA DE SALIDA
 *
 * Toma los mensajes PENDING cuya hora ya llego y los entrega al canal que
 * corresponda. Es la unica pieza del sistema que habla con el mundo exterior
 * para enviar, lo que concentra en un solo lugar el manejo de fallas.
 *
 * REINTENTOS con espera creciente: 1, 5, 25 y 125 minutos. Un corte de red de
 * treinta segundos se resuelve solo; una credencial vencida no, y por eso los
 * errores no reintentables se marcan FAILED en el primer intento en vez de
 * gastar cuatro llamadas.
 */

const MAX_ATTEMPTS = 4;
const BASE_BACKOFF_MINUTES = 1;

export interface DispatchResult {
  processed: number;
  sent: number;
  failed: number;
  retrying: number;
  errors: { messageId: string; error: string }[];
}

/**
 * Despacha un lote de mensajes.
 *
 * Trabaja de a lotes y no todo de una para que una corrida no quede corriendo
 * media hora si se acumularon miles de mensajes, y para no golpear el limite de
 * tasa de Meta.
 */
export async function dispatchPending(params: {
  orgId?: string;
  limit?: number;
  now?: Date;
}): Promise<DispatchResult> {
  const now = params.now ?? new Date();
  const limit = params.limit ?? 50;

  const pending = await db.outboundMessage.findMany({
    where: {
      ...(params.orgId ? { orgId: params.orgId } : {}),
      status: { in: ["PENDING", "FAILED"] },
      attempts: { lt: MAX_ATTEMPTS },
      scheduledFor: { lte: now },
    },
    orderBy: { scheduledFor: "asc" },
    take: limit,
    include: { rule: { select: { event: true } } },
  });

  const result: DispatchResult = {
    processed: 0,
    sent: 0,
    failed: 0,
    retrying: 0,
    errors: [],
  };

  for (const message of pending) {
    result.processed++;

    // Se marca SENDING antes de salir a la red. Si el proceso muere en el
    // medio, la fila queda en SENDING y no se reintenta a ciegas: es preferible
    // que un aviso no salga a que salga dos veces.
    const claimed = await db.outboundMessage.updateMany({
      where: { id: message.id, status: message.status },
      data: { status: "SENDING", attempts: { increment: 1 } },
    });
    // Otro worker se lo llevo primero.
    if (claimed.count === 0) continue;

    const variables = message.variables
      ? (JSON.parse(message.variables) as Record<string, string>)
      : {};

    const outcome = await deliver(message.orgId, {
      id: message.id,
      event: message.rule?.event ?? null,
      channel: message.channel as Channel,
      toAddress: message.toAddress,
      templateName: message.templateName,
      body: message.body,
      variables,
    });

    if (outcome.ok) {
      await db.outboundMessage.update({
        where: { id: message.id },
        data: {
          status: "SENT",
          sentAt: new Date(),
          providerId: outcome.providerId ?? null,
          lastError: null,
        },
      });
      result.sent++;
      continue;
    }

    const attempts = message.attempts + 1;
    const canRetry = outcome.retryable && attempts < MAX_ATTEMPTS;

    if (canRetry) {
      const delayMinutes = BASE_BACKOFF_MINUTES * 5 ** (attempts - 1);
      await db.outboundMessage.update({
        where: { id: message.id },
        data: {
          status: "PENDING",
          scheduledFor: new Date(Date.now() + delayMinutes * 60_000),
          lastError: outcome.error ?? "Error desconocido",
        },
      });
      result.retrying++;
    } else {
      await db.outboundMessage.update({
        where: { id: message.id },
        data: { status: "FAILED", lastError: outcome.error ?? "Error desconocido" },
      });
      result.failed++;
      result.errors.push({
        messageId: message.id,
        error: outcome.error ?? "Error desconocido",
      });
    }
  }

  return result;
}

interface DeliveryInput {
  id: string;
  event: string | null;
  channel: Channel;
  toAddress: string;
  templateName: string | null;
  body: string | null;
  variables: Record<string, string>;
}

/**
 * Entrega por el canal correspondiente.
 *
 * WhatsApp exige plantilla aprobada para iniciar una conversacion. Si la regla
 * define plantilla se usa esa; si solo hay cuerpo libre, se intenta como texto,
 * que solo va a funcionar si la ventana de 24 horas esta abierta. Meta devuelve
 * el error correspondiente y el despachador lo registra sin reintentar.
 */
async function deliver(orgId: string, input: DeliveryInput) {
  switch (input.channel) {
    case "WHATSAPP": {
      if (input.templateName) {
        return sendTemplate(orgId, {
          to: input.toAddress,
          templateName: input.templateName,
          bodyVariables: templateVariableOrder(input.variables),
        });
      }
      if (input.body) return sendText(orgId, input.toAddress, input.body);
      return {
        ok: false as const,
        error: "El mensaje no tiene ni plantilla ni cuerpo.",
        retryable: false,
      };
    }

    case "IN_APP": {
      await db.notification.create({
        data: {
          orgId,
          kind: "SYSTEM",
          title: input.variables.titulo ?? "Aviso",
          body: input.body ?? "",
          severity: "INFO",
        },
      });
      return { ok: true as const };
    }

    case "EMAIL": {
      if (!input.body) {
        return {
          ok: false as const,
          error: "Un email necesita cuerpo: la regla no tiene texto propio.",
          retryable: false,
        };
      }
      return sendEmail(orgId, {
        to: input.toAddress,
        // Los envios que no salen de una regla (expensas) traen su propio asunto.
        subject:
          input.variables.asunto ??
          AUTOMATION_EVENT_LABELS[input.event as AutomationEvent] ??
          "Aviso",
        text: input.body,
        // El id del mensaje: si un reintento sale despues de un timeout en el
        // que Resend si lo habia recibido, lo descarta en vez de duplicarlo.
        idempotencyKey: input.id,
      });
    }

    case "SMS":
      // Pendiente: el proveedor de SMS todavia no esta elegido (ver deuda D16).
      return {
        ok: false as const,
        error: `El canal ${input.channel} todavia no esta implementado.`,
        retryable: false,
      };
  }
}

/**
 * Orden de las variables de una plantilla de Meta.
 *
 * Las plantillas de WhatsApp usan parametros POSICIONALES ({{1}}, {{2}}), no
 * nombrados. El orden se define al dar de alta la plantilla, asi que aca se fija
 * un orden canonico y las plantillas se redactan respetandolo. Es fragil por
 * diseno de Meta, no por eleccion nuestra; el comentario existe para que quien
 * cree una plantilla nueva sepa que el orden importa.
 */
const VARIABLE_ORDER = [
  "nombre",
  "propiedad",
  "periodo",
  "importe",
  "vencimiento",
  "contrato",
] as const;

export function templateVariableOrder(
  variables: Record<string, string>,
): string[] {
  return VARIABLE_ORDER.filter((key) => variables[key] !== undefined).map(
    (key) => variables[key]!,
  );
}

// --- Webhooks de estado ----------------------------------------------------

/**
 * Aplica una actualizacion de estado que llega por webhook.
 *
 * Los estados solo avanzan: si llega "sent" despues de "read" (los webhooks no
 * garantizan orden), se ignora. Sin esto, un mensaje leido podria figurar como
 * apenas enviado.
 */
const STATUS_RANK: Record<string, number> = {
  PENDING: 0,
  SENDING: 1,
  SENT: 2,
  DELIVERED: 3,
  READ: 4,
};

export async function applyStatusUpdate(update: {
  providerId: string;
  status: string;
  timestamp: Date;
  error?: string;
  /** Solo mensajes de estas organizaciones (las que firmaron el webhook). */
  orgIds?: string[];
}): Promise<boolean> {
  const message = await db.outboundMessage.findFirst({
    where: {
      providerId: update.providerId,
      ...(update.orgIds ? { orgId: { in: update.orgIds } } : {}),
    },
    select: { id: true, status: true },
  });
  if (!message) return false;

  const incoming = update.status.toUpperCase();

  if (incoming === "FAILED") {
    await db.outboundMessage.update({
      where: { id: message.id },
      data: { status: "FAILED", lastError: update.error ?? "Rechazado por Meta" },
    });
    return true;
  }

  const currentRank = STATUS_RANK[message.status] ?? 0;
  const incomingRank = STATUS_RANK[incoming] ?? 0;
  if (incomingRank <= currentRank) return false;

  await db.outboundMessage.update({
    where: { id: message.id },
    data: {
      status: incoming,
      ...(incoming === "DELIVERED" ? { deliveredAt: update.timestamp } : {}),
      ...(incoming === "READ" ? { readAt: update.timestamp } : {}),
    },
  });

  return true;
}

/** Resumen de la cola, para el tablero de automatizaciones. */
export async function getQueueStats(orgId: string) {
  const grouped = await db.outboundMessage.groupBy({
    by: ["status"],
    where: { orgId },
    _count: { _all: true },
  });

  const byStatus = Object.fromEntries(
    grouped.map((g) => [g.status, g._count._all]),
  ) as Record<string, number>;

  const recentFailures = await db.outboundMessage.findMany({
    where: { orgId, status: "FAILED" },
    orderBy: { updatedAt: "desc" },
    take: 5,
    select: {
      id: true,
      toAddress: true,
      templateName: true,
      lastError: true,
      updatedAt: true,
    },
  });

  return {
    pending: byStatus.PENDING ?? 0,
    sent: byStatus.SENT ?? 0,
    delivered: byStatus.DELIVERED ?? 0,
    read: byStatus.READ ?? 0,
    failed: byStatus.FAILED ?? 0,
    recentFailures,
  };
}
