"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  AUDIENCES,
  EVENT_VARIABLES,
  WIRED_EVENTS,
  type AutomationEvent,
} from "@/shared/domain/automation-enums";
import { requireStaff, requireRole } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { runAutomation } from "@/backend/services/messaging/automation";
import { dispatchPending } from "@/backend/services/messaging/dispatcher";

export interface AutomationState {
  ok?: boolean;
  error?: string;
  message?: string;
  /** Vista previa: que se enviaria hoy si se corriera el motor. */
  preview?: { event: string; to: string; body: string }[];
}

/**
 * Vista previa de la corrida.
 *
 * Antes de activar una regla nueva, el operador necesita saber a cuanta gente
 * le va a escribir. Una regla mal configurada puede mandarle un aviso de deuda
 * a toda la cartera, y eso no se deshace.
 */
export async function previewRunAction(): Promise<AutomationState> {
  const session = await requireStaff();

  try {
    const result = await runAutomation({ orgId: session.orgId, dryRun: true });

    return {
      ok: true,
      message:
        `Se evaluaron ${result.evaluated} registros. ` +
        `Hoy se enviarian ${result.planned.length} avisos.` +
        (result.skipped.length > 0
          ? ` Omitidos: ${result.skipped.map((s) => `${s.count} ${s.reason}`).join(", ")}.`
          : ""),
      preview: result.planned.slice(0, 20).map((p) => ({
        event: p.event,
        to: p.toAddress,
        body: p.body ?? `(plantilla ${p.templateName})`,
      })),
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "No se pudo simular.",
    };
  }
}

/** Corre el motor de verdad: evalua las reglas y encola lo que corresponda. */
export async function runNowAction(): Promise<AutomationState> {
  const session = await requireStaff();

  try {
    const result = await runAutomation({ orgId: session.orgId });
    revalidatePath("/automatizaciones");

    return {
      ok: true,
      message:
        `${result.queued} avisos encolados` +
        (result.duplicates > 0 ? `, ${result.duplicates} ya estaban` : "") +
        ". Se envian con el proximo despacho.",
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Fallo la corrida.",
    };
  }
}

/** Despacha la cola pendiente. */
export async function dispatchNowAction(): Promise<AutomationState> {
  const session = await requireStaff();

  try {
    const result = await dispatchPending({ orgId: session.orgId, limit: 100 });
    revalidatePath("/automatizaciones");

    if (result.processed === 0) {
      return { ok: true, message: "No habia mensajes pendientes." };
    }

    return {
      ok: result.failed === 0,
      message: `${result.sent} enviados, ${result.retrying} en reintento, ${result.failed} fallidos.`,
      ...(result.failed > 0
        ? { error: result.errors[0]?.error }
        : {}),
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Fallo el despacho.",
    };
  }
}

/** Activa o desactiva una regla. */
export async function toggleRuleAction(
  _prev: AutomationState,
  formData: FormData,
): Promise<AutomationState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const ruleId = String(formData.get("ruleId") ?? "");
  const activate = formData.get("activate") === "true";
  if (!ruleId) return { error: "Falta la regla." };

  const updated = await db.automationRule.updateMany({
    where: { id: ruleId, orgId: session.orgId },
    data: { isActive: activate },
  });

  if (updated.count === 0) return { error: "No existe la regla." };

  revalidatePath("/automatizaciones");
  return {
    ok: true,
    message: activate ? "Regla activada." : "Regla desactivada.",
  };
}

/** Canales que se pueden elegir para una regla. SMS no: no tiene proveedor (D16). */
const RULE_CHANNELS = ["WHATSAPP", "EMAIL", "IN_APP"];

/**
 * Cambia el canal de una regla. Los avisos ya enviados no se repiten: la clave
 * de deduplicacion es por regla y destinatario, no por canal.
 */
export async function setRuleChannelAction(
  _prev: AutomationState,
  formData: FormData,
): Promise<AutomationState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const ruleId = String(formData.get("ruleId") ?? "");
  const channel = String(formData.get("channel") ?? "");
  if (!RULE_CHANNELS.includes(channel)) return { error: "Canal invalido." };

  const rule = await db.automationRule.findFirst({
    where: { id: ruleId, orgId: session.orgId },
    select: { id: true, bodyTemplate: true, audience: true },
  });
  if (!rule) return { error: "No existe la regla." };
  // El aviso en el sistema le llega al equipo, no a un inquilino.
  if (channel === "IN_APP" && rule.audience !== "STAFF") {
    return { error: "El aviso en el sistema es solo para reglas del equipo interno." };
  }
  // Un email no tiene plantilla de Meta: sale con el texto propio de la regla.
  if (channel === "EMAIL" && !rule.bodyTemplate?.trim()) {
    return { error: "La regla no tiene texto propio, y un email lo necesita." };
  }

  await db.automationRule.update({ where: { id: rule.id }, data: { channel } });
  revalidatePath("/automatizaciones");
  return { ok: true, message: "Canal actualizado." };
}

/**
 * Cancela un mensaje que todavia no salio.
 *
 * Se marca CANCELLED y no se borra: el motor cuenta los avisos ya enviados para
 * decidir si corresponde el siguiente, y un CANCELLED se excluye de ese conteo
 * a proposito, de modo que el proximo ciclo lo vuelva a intentar.
 */
export async function cancelMessageAction(
  _prev: AutomationState,
  formData: FormData,
): Promise<AutomationState> {
  const session = await requireStaff();

  const messageId = String(formData.get("messageId") ?? "");
  if (!messageId) return { error: "Falta el mensaje." };

  const updated = await db.outboundMessage.updateMany({
    where: {
      id: messageId,
      orgId: session.orgId,
      status: { in: ["PENDING", "FAILED"] },
    },
    data: { status: "CANCELLED" },
  });

  if (updated.count === 0) {
    return { error: "Ese mensaje ya no se puede cancelar." };
  }

  revalidatePath("/automatizaciones");
  return { ok: true, message: "Mensaje cancelado." };
}

/** Vuelve a poner en cola un mensaje fallido. */
export async function retryMessageAction(
  _prev: AutomationState,
  formData: FormData,
): Promise<AutomationState> {
  const session = await requireStaff();

  const messageId = String(formData.get("messageId") ?? "");
  if (!messageId) return { error: "Falta el mensaje." };

  const updated = await db.outboundMessage.updateMany({
    where: { id: messageId, orgId: session.orgId, status: "FAILED" },
    data: {
      status: "PENDING",
      attempts: 0,
      scheduledFor: new Date(),
      lastError: null,
    },
  });

  if (updated.count === 0) return { error: "Ese mensaje no esta fallido." };

  revalidatePath("/automatizaciones");
  return { ok: true, message: "Mensaje reencolado." };
}

/**
 * Alta o edicion de una regla (ROADMAP 6.2).
 *
 * La inmobiliaria decide cuantos dias antes avisa, cada cuanto repite y que
 * dice el mensaje, sin tocar codigo. Lo que no se deja elegir es lo que
 * romperia algo: eventos sin emisor, horarios imposibles, repeticiones sin tope.
 */
export async function saveRuleAction(
  _prev: AutomationState,
  formData: FormData,
): Promise<AutomationState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const ruleId = String(formData.get("ruleId") ?? "");
  const text = (k: string) => String(formData.get(k) ?? "").trim();
  const int = (k: string) => Number(text(k));

  const name = text("name");
  const event = text("event");
  const audience = text("audience");
  const channel = text("channel");
  const bodyTemplate = text("bodyTemplate");
  const templateName = text("templateName");
  const offsetDays = int("offsetDays");
  const repeatEveryDays = int("repeatEveryDays");
  // Sin repeticion el tope no aplica (el campo llega deshabilitado).
  const maxRepeats = repeatEveryDays === 0 ? 1 : int("maxRepeats");
  const sendAfterHour = int("sendAfterHour");
  const sendBeforeHour = int("sendBeforeHour");

  if (name.length < 3) return { error: "Poné un nombre a la regla." };
  if (!(WIRED_EVENTS as readonly string[]).includes(event)) return { error: "Evento invalido." };
  if (!(AUDIENCES as readonly string[]).includes(audience)) return { error: "Destinatario invalido." };
  if (!RULE_CHANNELS.includes(channel)) return { error: "Canal invalido." };
  if (channel === "IN_APP" && audience !== "STAFF") {
    return { error: "El aviso en el sistema es solo para reglas del equipo interno." };
  }
  if (!Number.isInteger(offsetDays) || offsetDays < -120 || offsetDays > 120) {
    return { error: "Los dias tienen que estar entre -120 y 120." };
  }
  if (!Number.isInteger(repeatEveryDays) || repeatEveryDays < 0 || repeatEveryDays > 60) {
    return { error: "La repeticion va de 0 (una sola vez) a 60 dias." };
  }
  if (!Number.isInteger(maxRepeats) || maxRepeats < 1 || maxRepeats > 10) {
    return { error: "El tope de avisos va de 1 a 10: nadie quiere recibir mas." };
  }
  if (
    !Number.isInteger(sendAfterHour) ||
    !Number.isInteger(sendBeforeHour) ||
    sendAfterHour < 0 ||
    sendBeforeHour > 24 ||
    sendAfterHour >= sendBeforeHour
  ) {
    return { error: "La franja horaria no es valida (desde tiene que ser menor que hasta)." };
  }
  if (!bodyTemplate) return { error: "Escribí el texto del mensaje." };
  if (bodyTemplate.length > 1000) return { error: "El texto es demasiado largo (maximo 1000 caracteres)." };
  const unknown = [...bodyTemplate.matchAll(/\{\{\s*(\w+)\s*\}\}/g)]
    .map((m) => m[1]!)
    .filter((v) => !EVENT_VARIABLES[event as AutomationEvent].includes(v));
  if (unknown.length > 0) {
    return { error: `Estas variables no existen para este evento: ${[...new Set(unknown)].join(", ")}.` };
  }

  const data = {
    name,
    event,
    audience,
    channel,
    bodyTemplate,
    templateName: templateName || null,
    offsetDays,
    repeatEveryDays,
    maxRepeats,
    sendAfterHour,
    sendBeforeHour,
    sendOnWeekends: formData.get("sendOnWeekends") === "on",
  };

  if (ruleId) {
    const updated = await db.automationRule.updateMany({
      where: { id: ruleId, orgId: session.orgId },
      data,
    });
    if (updated.count === 0) return { error: "No existe la regla." };
  } else {
    await db.automationRule.create({ data: { orgId: session.orgId, isActive: false, ...data } });
  }

  revalidatePath("/automatizaciones");
  redirect("/automatizaciones");
}
