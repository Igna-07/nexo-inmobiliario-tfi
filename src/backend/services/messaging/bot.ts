import { db } from "@/backend/database/db";
import { chatCompletion, type ChatMessageInput } from "@/backend/integrations/llm";
import { sendText, toE164Argentina } from "@/backend/integrations/whatsapp";
import {
  TOOL_DEFINITIONS,
  executeTool,
  type BotContext,
} from "@/backend/services/messaging/bot-tools";
import { WHATSAPP_WINDOW_HOURS } from "@/shared/domain/automation-enums";
import { firstName } from "@/backend/services/messaging/automation";
import { CLOSED_LEAD_STATUSES } from "@/shared/domain/enums";

/**
 * BOT DE ATENCION POR WHATSAPP
 *
 * Recibe un mensaje, identifica quien escribe, deja que el modelo consulte la
 * base con function calling y responde. Nunca inventa un dato.
 *
 * LIMITES DELIBERADOS:
 *
 *   - Maximo 3 vueltas de herramientas por mensaje. Un modelo que entra en
 *     bucle consumiendo tokens es un costo sin techo; si a la tercera no
 *     resolvio, deriva a una persona.
 *
 *   - Solo responde dentro de la ventana de 24 horas de WhatsApp. Fuera de
 *     ella Meta exige plantilla aprobada y el texto libre se rechaza.
 *
 *   - Si la conversacion esta en HUMAN, el bot se calla. Nada peor que un bot
 *     interrumpiendo mientras una persona atiende.
 *
 *   - Un telefono que no corresponde a ningun contacto es un posible cliente:
 *     queda como prospecto, recibe un saludo y pasa al equipo comercial. El
 *     bot no da informacion de cuentas a un desconocido.
 */

const MAX_TOOL_ROUNDS = 3;
/** Turnos recientes que se mandan completos al modelo. El resto va resumido. */
const RECENT_TURNS = 10;

const SYSTEM_PROMPT = `Sos el asistente de atencion de una inmobiliaria argentina. Atendes a inquilinos por WhatsApp.

COMO RESPONDES:
- En castellano rioplatense, de vos. Cordial y directo, sin formalismos.
- Mensajes cortos: es WhatsApp, no un email. Dos o tres oraciones salvo que te pidan un detalle.
- Sin emojis salvo que el inquilino los use primero.
- No saludes de nuevo si ya venias conversando.

REGLA MAS IMPORTANTE:
Nunca digas un importe, una fecha de vencimiento ni un dato del contrato sin haberlo consultado antes con una funcion. Si no llamaste a la funcion, no tenes el dato. No lo estimes, no lo deduzcas de la conversacion, no lo recuerdes de antes: los saldos cambian todos los dias.

QUE PODES HACER:
- Informar saldo, vencimientos, expensas, datos del contrato y ultimos pagos.
- Registrar un reclamo de mantenimiento.
- Derivar a una persona del equipo.

QUE NO PODES HACER:
- Registrar pagos, dar de baja deudas, modificar el contrato o acordar planes de pago.
- Prometer plazos de resolucion o descuentos.
- Opinar sobre si un aumento es justo o si conviene renovar.
Si te piden algo de esto, derivalo con derivar_a_persona.

SI ALGO NO CIERRA:
Si el inquilino dice que pago algo que no figura, o discute un importe, deriva. Es preferible derivar de mas que responder mal sobre la plata de alguien.`;

export interface BotReply {
  /** Texto que se le envio al inquilino. Null si no se respondio. */
  sent: string | null;
  escalated: boolean;
  escalationReason?: string;
  toolsUsed: string[];
  tokensIn: number;
  tokensOut: number;
  skippedReason?: string;
}

/**
 * Procesa un mensaje entrante y responde.
 *
 * Devuelve siempre un resultado, nunca lanza: lo llama un webhook de Meta, y si
 * el webhook devuelve error Meta lo reintenta y termina desactivandolo.
 */
export async function handleInboundMessage(params: {
  orgId: string;
  from: string;
  text: string;
  profileName?: string;
  providerId: string;
}): Promise<BotReply> {
  const empty: BotReply = {
    sent: null,
    escalated: false,
    toolsUsed: [],
    tokensIn: 0,
    tokensOut: 0,
  };

  try {
    const phone = toE164Argentina(params.from) ?? params.from;
    // Meta reintenta los webhooks: el mismo mensaje no se procesa dos veces.
    const seen = await db.chatMessage.findFirst({
      where: { providerId: params.providerId, role: "USER", conversation: { orgId: params.orgId } },
      select: { id: true },
    });
    if (seen) return { ...empty, skippedReason: "Mensaje repetido" };

    let conversation = await getOrCreateConversation(params.orgId, phone, params.profileName);

    // Alguien que no esta en la cartera es un posible cliente: queda como
    // prospecto, con el vendedor que ya lo venia siguiendo si lo habia.
    if (!conversation.contactId && !conversation.leadId) {
      conversation = await attachLead(params.orgId, conversation.id, phone, params.profileName, params.text);
    }

    // Una conversacion cerrada que vuelve a escribir se reabre con el mismo
    // responsable: no puede quedar escondida en "Cerradas".
    if (conversation.handledBy === "CLOSED") {
      conversation = await db.conversation.update({
        where: { id: conversation.id },
        data: { handledBy: "HUMAN" },
      });
      await db.notification.create({
        data: {
          orgId: params.orgId,
          userId: conversation.assignedToId,
          kind: "SYSTEM",
          title: "Volvio a escribir un chat cerrado",
          body: params.text.slice(0, 200),
          link: "/conversaciones/" + conversation.id,
          severity: "WARN",
        },
      });
    }

    // Todo mensaje entrante reabre la ventana de servicio de 24 horas.
    await db.conversation.update({
      where: { id: conversation.id },
      data: {
        windowExpiresAt: new Date(Date.now() + WHATSAPP_WINDOW_HOURS * 3_600_000),
        lastMessageAt: new Date(),
      },
    });

    try {
      await db.chatMessage.create({
        data: {
          conversationId: conversation.id,
          role: "USER",
          body: params.text,
          providerId: params.providerId,
        },
      });
    } catch (error) {
      // providerId es unico: otra entrega del mismo webhook gano la carrera.
      if ((error as { code?: string }).code === "P2002") {
        return { ...empty, skippedReason: "Mensaje repetido" };
      }
      throw error;
    }

    // Una persona esta atendiendo: el bot no interrumpe, y el reloj de espera
    // arranca si no estaba corriendo.
    if (conversation.handledBy !== "BOT") {
      await db.conversation.updateMany({
        where: { id: conversation.id, awaitingSince: null },
        data: { awaitingSince: new Date() },
      });
      return { ...empty, skippedReason: "La conversacion la atiende una persona" };
    }

    // Posible cliente: el bot saluda y lo pasa al equipo comercial. No da
    // informacion de cuentas a un numero que no esta en la cartera.
    if (!conversation.contactId) {
      // Con dos mensajes a la vez, saluda uno solo: el que pasa la
      // conversacion de BOT a HUMAN.
      const claimed = await db.conversation.updateMany({
        where: { id: conversation.id, handledBy: "BOT" },
        data: { handledBy: "HUMAN" },
      });
      if (claimed.count === 0) {
        return { ...empty, skippedReason: "La conversacion la atiende una persona" };
      }
      const org = await db.organization.findUnique({
        where: { id: params.orgId },
        select: { name: true },
      });
      const name = params.profileName ? ` ${firstName(params.profileName)}` : "";
      const reply =
        `¡Hola${name}! Gracias por escribir a ${org?.name ?? "la inmobiliaria"}. ` +
        "En un momento te responde alguien del equipo.";

      await escalate(conversation.id, "Consulta nueva por WhatsApp");
      await respond(params.orgId, conversation.id, phone, reply);

      return {
        ...empty,
        sent: reply,
        escalated: true,
        escalationReason: "Consulta nueva",
      };
    }

    const ctx: BotContext = {
      orgId: params.orgId,
      contactId: conversation.contactId,
      phone,
      conversationId: conversation.id,
    };

    return await runConversationTurn(ctx, conversation.summary);
  } catch (error) {
    console.error("[bot] error procesando mensaje entrante:", error);
    return { ...empty, skippedReason: "Error interno" };
  }
}

/** Bucle de razonamiento y herramientas para un turno. */
async function runConversationTurn(
  ctx: BotContext,
  summary: string | null,
): Promise<BotReply> {
  const history = await db.chatMessage.findMany({
    where: { conversationId: ctx.conversationId },
    orderBy: { createdAt: "desc" },
    take: RECENT_TURNS,
    select: { role: true, body: true },
  });

  const messages: ChatMessageInput[] = [
    { role: "system", content: SYSTEM_PROMPT },
    ...(summary
      ? [
          {
            role: "system" as const,
            content: `Resumen de lo que se hablo antes: ${summary}`,
          },
        ]
      : []),
    ...history
      .reverse()
      .filter((m) => m.role === "USER" || m.role === "ASSISTANT")
      .map((m) => ({
        role: m.role === "USER" ? ("user" as const) : ("assistant" as const),
        content: m.body,
      })),
  ];

  const toolsUsed: string[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  let escalated = false;
  let escalationReason: string | undefined;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const isLastRound = round === MAX_TOOL_ROUNDS - 1;

    const result = await chatCompletion({
      orgId: ctx.orgId,
      messages,
      tools: TOOL_DEFINITIONS,
      // En la ultima vuelta se le exige texto: ya no puede pedir mas datos.
      forceText: isLastRound,
    });

    tokensIn += result.tokensIn;
    tokensOut += result.tokensOut;

    if (!result.ok) {
      // El modelo no esta disponible. Se deriva en vez de dejar al inquilino
      // sin respuesta: el silencio es peor que un "te contactamos".
      const fallback =
        "Perdon, ahora mismo no puedo consultar el sistema. " +
        "Le paso tu consulta al equipo y te contactan a la brevedad.";
      await escalate(ctx.conversationId, `Modelo no disponible: ${result.error}`);
      await respond(ctx.orgId, ctx.conversationId, ctx.phone, fallback);
      return {
        sent: fallback,
        escalated: true,
        escalationReason: result.error,
        toolsUsed,
        tokensIn,
        tokensOut,
      };
    }

    // El modelo respondio directamente: fin del turno.
    if (result.toolCalls.length === 0) {
      const text = (result.content ?? "").trim();
      if (!text) {
        const fallback = "Perdon, no te entendi. Me lo repetis de otra forma?";
        await respond(ctx.orgId, ctx.conversationId, ctx.phone, fallback);
        return { sent: fallback, escalated, escalationReason, toolsUsed, tokensIn, tokensOut };
      }

      await respond(ctx.orgId, ctx.conversationId, ctx.phone, text, tokensIn, tokensOut);
      return { sent: text, escalated, escalationReason, toolsUsed, tokensIn, tokensOut };
    }

    // Se ejecutan las herramientas pedidas.
    messages.push({
      role: "assistant",
      content: result.content,
      tool_calls: result.toolCalls,
    });

    for (const call of result.toolCalls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function.arguments || "{}");
      } catch {
        // El modelo produjo JSON invalido: se sigue con argumentos vacios y la
        // herramienta usa sus valores por defecto.
      }

      const outcome = await executeTool(ctx, call.function.name, args);
      toolsUsed.push(call.function.name);

      await db.chatMessage.create({
        data: {
          conversationId: ctx.conversationId,
          role: "TOOL",
          body: outcome.text.slice(0, 4000),
          toolName: call.function.name,
          toolArgs: JSON.stringify(args),
          toolResult: outcome.ok ? "OK" : "ERROR",
        },
      });

      if (outcome.escalate) {
        escalated = true;
        escalationReason = outcome.escalationReason;
        await escalate(ctx.conversationId, outcome.escalationReason ?? "Derivado por el bot");
      }

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: outcome.text,
      });
    }
  }

  // Se agotaron las vueltas sin una respuesta de texto.
  const fallback =
    "Estoy teniendo problemas para resolver tu consulta. Ya la derive al equipo.";
  await escalate(ctx.conversationId, "El bot agoto las vueltas sin resolver");
  await respond(ctx.orgId, ctx.conversationId, ctx.phone, fallback);

  return {
    sent: fallback,
    escalated: true,
    escalationReason: "Limite de iteraciones",
    toolsUsed,
    tokensIn,
    tokensOut,
  };
}

// --- Persistencia ----------------------------------------------------------

/**
 * Busca la conversacion o la crea, e intenta reconocer al contacto por telefono.
 *
 * La identificacion se hace comparando el telefono NORMALIZADO contra todos los
 * contactos de la organizacion. Es una busqueda en memoria y no una consulta
 * indexada porque los telefonos estan guardados en el formato en que los tipeo
 * cada operador ("11 5555-1234", "+54 9 11 5555 1234"), y ninguno de esos
 * coincide literalmente con lo que manda Meta.
 *
 * Con carteras grandes esto hay que resolverlo guardando el telefono
 * normalizado en una columna indexada (ver deuda D17).
 */
async function getOrCreateConversation(
  orgId: string,
  phone: string,
  profileName?: string,
) {
  const existing = await db.conversation.findFirst({
    where: { orgId, channel: "WHATSAPP", address: phone },
  });

  if (existing?.contactId) return existing;

  const contactId = await identifyContact(orgId, phone);

  if (existing) {
    if (contactId && !existing.contactId) {
      return db.conversation.update({
        where: { id: existing.id },
        data: { contactId },
      });
    }
    return existing;
  }

  // upsert y no create: dos mensajes seguidos de un numero nuevo no chocan
  // contra el indice unico (orgId, canal, telefono).
  return db.conversation.upsert({
    where: { orgId_channel_address: { orgId, channel: "WHATSAPP", address: phone } },
    update: {},
    create: {
      orgId,
      channel: "WHATSAPP",
      address: phone,
      contactId,
      handledBy: "BOT",
      summary: profileName ? `El perfil de WhatsApp se llama ${profileName}.` : null,
    },
  });
}

/**
 * Vincula la conversacion a un prospecto: uno abierto con el mismo telefono
 * (por ejemplo, el que consulto antes desde el sitio) o uno nuevo. Si ese
 * prospecto ya tenia vendedor, la conversacion va directo a el.
 */
async function attachLead(
  orgId: string,
  conversationId: string,
  phone: string,
  profileName: string | undefined,
  text: string,
) {
  const open = await db.lead.findMany({
    where: { orgId, phone: { not: null }, status: { notIn: [...CLOSED_LEAD_STATUSES] } },
    orderBy: { createdAt: "desc" },
    select: { id: true, phone: true, assignedToId: true },
  });
  const existing = open.find((l) => toE164Argentina(l.phone) === phone);
  const lead =
    existing ??
    (await db.lead.create({
      data: {
        orgId,
        fullName: profileName?.trim() || `+${phone}`,
        phone: `+${phone}`,
        source: "WHATSAPP",
        status: "NEW",
        message: text.slice(0, 1000),
      },
      select: { id: true, phone: true, assignedToId: true },
    }));

  // Solo si nadie la vinculo mientras tanto: con dos mensajes a la vez, el
  // segundo prospecto se descarta en vez de quedar duplicado.
  const linked = await db.conversation.updateMany({
    where: { id: conversationId, leadId: null },
    data: { leadId: lead.id, ...(lead.assignedToId ? { assignedToId: lead.assignedToId } : {}) },
  });
  if (linked.count === 0 && !existing) await db.lead.delete({ where: { id: lead.id } });
  return db.conversation.findUniqueOrThrow({ where: { id: conversationId } });
}

async function identifyContact(
  orgId: string,
  phone: string,
): Promise<string | null> {
  const candidates = await db.contact.findMany({
    where: { orgId, isTenant: true, phone: { not: null } },
    select: { id: true, phone: true, altPhone: true },
  });

  for (const candidate of candidates) {
    if (
      toE164Argentina(candidate.phone) === phone ||
      toE164Argentina(candidate.altPhone) === phone
    ) {
      return candidate.id;
    }
  }

  return null;
}

/** Envia la respuesta y la deja registrada. */
async function respond(
  orgId: string,
  conversationId: string,
  phone: string,
  text: string,
  tokensIn = 0,
  tokensOut = 0,
): Promise<void> {
  const result = await sendText(orgId, phone, text);

  await db.chatMessage.create({
    data: {
      conversationId,
      role: "ASSISTANT",
      body: text,
      providerId: result.providerId ?? null,
      tokensIn,
      tokensOut,
    },
  });

  await db.conversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: new Date() },
  });
}

/** Pasa la conversacion a una persona y avisa al equipo. */
async function escalate(conversationId: string, reason: string): Promise<void> {
  const conversation = await db.conversation.update({
    where: { id: conversationId },
    data: {
      handledBy: "HUMAN",
      escalatedAt: new Date(),
      escalationReason: reason.slice(0, 500),
      awaitingSince: new Date(),
    },
    select: {
      id: true,
      orgId: true,
      address: true,
      contact: { select: { displayName: true } },
    },
  });

  const who = conversation.contact?.displayName ?? conversation.address;

  await db.notification.create({
    data: {
      orgId: conversation.orgId,
      kind: "SYSTEM",
      title: `WhatsApp derivado: ${firstName(who)}`,
      body: reason,
      link: "/conversaciones/" + conversation.id,
      severity: "WARN",
    },
  });
}

/** Devuelve una conversacion al bot, cuando el equipo termino de atender. */
export async function returnToBot(
  orgId: string,
  conversationId: string,
): Promise<void> {
  await db.conversation.updateMany({
    where: { id: conversationId, orgId },
    data: { handledBy: "BOT", escalatedAt: null, escalationReason: null, awaitingSince: null },
  });
}
