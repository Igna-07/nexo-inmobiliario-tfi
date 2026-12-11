"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { sendText } from "@/backend/integrations/whatsapp";
import { returnToBot } from "@/backend/services/messaging/bot";
import {
  WHATSAPP_WINDOW_HOURS,
  canUseChats,
  canWriteChat,
} from "@/shared/domain/automation-enums";
import { syncLeadAssignee } from "@/backend/services/messaging/inbox";
import type { SessionPayload } from "@/backend/auth/auth";

export interface ChatState {
  ok?: boolean;
  error?: string;
  message?: string;
}

/**
 * Responde a mano desde la bandeja.
 *
 * Solo funciona DENTRO de la ventana de 24 horas de WhatsApp. Fuera de ella
 * Meta exige una plantilla aprobada y rechaza el texto libre, asi que se avisa
 * antes de intentar en vez de dejar que falle en silencio.
 */
export async function replyAction(
  _prev: ChatState,
  formData: FormData,
): Promise<ChatState> {
  const session = await requireStaff();

  const conversationId = String(formData.get("conversationId") ?? "");
  const text = String(formData.get("text") ?? "").trim();

  if (!conversationId) return { error: "Falta la conversacion." };
  if (!text) return { error: "Escribi algo antes de enviar." };

  const conversation = await db.conversation.findFirst({
    where: { id: conversationId, orgId: session.orgId },
    select: {
      id: true,
      address: true,
      windowExpiresAt: true,
      leadId: true,
      assignedToId: true,
      assignedTo: { select: { fullName: true } },
    },
  });
  if (!conversation) return { error: "No existe la conversacion." };
  if (!canWriteChat(session, conversation.assignedToId)) {
    return {
      error: conversation.assignedTo
        ? `La atiende ${conversation.assignedTo.fullName}. Pedile que te la pase o habla con un gerente.`
        : "No tenes permiso para responder.",
    };
  }

  if (
    !conversation.windowExpiresAt ||
    conversation.windowExpiresAt < new Date()
  ) {
    return {
      error:
        `Pasaron mas de ${WHATSAPP_WINDOW_HOURS} horas desde el ultimo mensaje del cliente. ` +
        "WhatsApp no permite escribir texto libre fuera de esa ventana: hay que usar una plantilla aprobada.",
    };
  }

  const result = await sendText(session.orgId, conversation.address, text);

  if (!result.ok) {
    return { error: result.error ?? "No se pudo enviar." };
  }

  await db.chatMessage.create({
    data: {
      conversationId,
      // AGENT y no ASSISTANT: en el historial tiene que quedar claro que
      // respondio una persona y no el bot.
      role: "AGENT",
      body: text,
      providerId: result.providerId ?? null,
      userId: session.userId,
    },
  });

  // Quien responde una conversacion sin dueño se la queda, y el bot deja de
  // contestar: ahora la atiende una persona.
  const assignee = conversation.assignedToId ?? session.userId;
  await db.conversation.update({
    where: { id: conversationId },
    data: {
      lastMessageAt: new Date(),
      awaitingSince: null,
      handledBy: "HUMAN",
      assignedToId: assignee,
    },
  });

  if (conversation.leadId) {
    await syncLeadAssignee(conversation.leadId, assignee);
    await db.lead.updateMany({
      where: { id: conversation.leadId, status: "NEW" },
      data: { status: "CONTACTED" },
    });
  }

  revalidatePath("/conversaciones", "layout");

  return { ok: true, message: "Enviado." };
}

/** Lee la conversacion de la organizacion y verifica que el usuario pueda tocarla. */
async function writableConversation(session: SessionPayload, conversationId: string) {
  const conversation = await db.conversation.findFirst({
    where: { id: conversationId, orgId: session.orgId },
    select: { id: true, leadId: true, assignedToId: true, handledBy: true },
  });
  if (!conversation) return { error: "No existe la conversacion." } as const;
  if (!canWriteChat(session, conversation.assignedToId)) {
    return { error: "Esta conversacion la atiende otra persona del equipo." } as const;
  }
  return { conversation } as const;
}

/** "Tomar": la conversacion pasa a ser mia y la atiende una persona. */
export async function takeAction(_prev: ChatState, formData: FormData): Promise<ChatState> {
  const session = await requireStaff();
  if (!canUseChats(session.role)) return { error: "No tenes permiso para atender conversaciones." };

  const found = await writableConversation(session, String(formData.get("conversationId") ?? ""));
  if ("error" in found) return { error: found.error };

  await db.conversation.update({
    where: { id: found.conversation.id },
    data: {
      assignedToId: session.userId,
      handledBy: "HUMAN",
      // Si la atendia el bot, desde ahora el cliente espera a una persona.
      ...(found.conversation.handledBy === "BOT" ? { awaitingSince: null } : {}),
    },
  });
  await syncLeadAssignee(found.conversation.leadId, session.userId);

  revalidatePath("/conversaciones", "layout");
  return { ok: true, message: "Es tuya." };
}

/**
 * Asigna o pasa la conversacion a otra persona del equipo. Un gerente puede
 * mover cualquiera; un vendedor solo las suyas o las que no tienen dueño.
 * Vacio = vuelve a la cola sin asignar.
 */
export async function assignAction(_prev: ChatState, formData: FormData): Promise<ChatState> {
  const session = await requireStaff();
  if (!canUseChats(session.role)) return { error: "No tenes permiso para asignar conversaciones." };

  const found = await writableConversation(session, String(formData.get("conversationId") ?? ""));
  if ("error" in found) return { error: found.error };

  const userId = String(formData.get("userId") ?? "");
  let target: { id: string; fullName: string } | null = null;
  if (userId) {
    target = await db.user.findFirst({
      where: { id: userId, orgId: session.orgId, isActive: true, role: { in: ["ADMIN", "MANAGER", "AGENT"] } },
      select: { id: true, fullName: true },
    });
    if (!target) return { error: "Esa persona no es del equipo comercial." };
  }

  await db.conversation.update({
    where: { id: found.conversation.id },
    data: { assignedToId: target?.id ?? null, ...(target ? { handledBy: "HUMAN" } : {}) },
  });
  await syncLeadAssignee(found.conversation.leadId, target?.id ?? null);

  revalidatePath("/conversaciones", "layout");
  return { ok: true, message: target ? `Asignada a ${target.fullName}.` : "Volvio a la cola sin asignar." };
}

/** Cierra la conversacion. Si el cliente vuelve a escribir, se reabre sola. */
export async function closeAction(_prev: ChatState, formData: FormData): Promise<ChatState> {
  const session = await requireStaff();
  if (!canUseChats(session.role)) return { error: "No tenes permiso para cerrar conversaciones." };

  const found = await writableConversation(session, String(formData.get("conversationId") ?? ""));
  if ("error" in found) return { error: found.error };

  await db.conversation.update({
    where: { id: found.conversation.id },
    data: { handledBy: "CLOSED", awaitingSince: null },
  });

  revalidatePath("/conversaciones", "layout");
  return { ok: true, message: "Conversacion cerrada." };
}

/** Devuelve la conversacion al bot. */
export async function returnToBotAction(
  _prev: ChatState,
  formData: FormData,
): Promise<ChatState> {
  const session = await requireStaff();

  if (!canUseChats(session.role)) return { error: "No tenes permiso." };
  const found = await writableConversation(session, String(formData.get("conversationId") ?? ""));
  if ("error" in found) return { error: found.error };

  await returnToBot(session.orgId, found.conversation.id);

  revalidatePath("/conversaciones", "layout");

  return { ok: true, message: "El bot vuelve a atender esta conversacion." };
}

/** Vincula un numero desconocido a una ficha de contacto. */
export async function linkContactAction(
  _prev: ChatState,
  formData: FormData,
): Promise<ChatState> {
  const session = await requireStaff();
  if (!canUseChats(session.role)) return { error: "No tenes permiso." };

  const conversationId = String(formData.get("conversationId") ?? "");
  const contactId = String(formData.get("contactId") ?? "");

  if (!conversationId || !contactId) return { error: "Faltan datos." };

  const contact = await db.contact.findFirst({
    where: { id: contactId, orgId: session.orgId },
    select: { id: true, displayName: true, phone: true },
  });
  if (!contact) return { error: "No existe el contacto." };

  const conversation = await db.conversation.findFirst({
    where: { id: conversationId, orgId: session.orgId },
    select: { address: true },
  });
  if (!conversation) return { error: "No existe la conversacion." };

  await db.$transaction(async (tx) => {
    await tx.conversation.update({
      where: { id: conversationId },
      data: { contactId },
    });

    // Si el contacto no tenia telefono, se le carga el de la conversacion: es
    // el dato que faltaba para que el bot lo reconozca la proxima vez.
    if (!contact.phone) {
      await tx.contact.update({
        where: { id: contactId },
        data: { phone: `+${conversation.address}` },
      });
    }
  });

  revalidatePath("/conversaciones", "layout");

  return {
    ok: true,
    message: `Vinculado a ${contact.displayName}. El bot ya lo va a reconocer.`,
  };
}
