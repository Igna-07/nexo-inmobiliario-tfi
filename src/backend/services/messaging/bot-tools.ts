import { db } from "@/backend/database/db";
import { formatMoney } from "@/shared/utils/money";
import { formatDate, formatPeriod, startOfDayUTC, today } from "@/shared/utils/dates";
import { getOpenItems } from "@/backend/services/finance/collections";
import { CHARGE_KIND_LABELS, type ChargeKind } from "@/shared/domain/enums";
import { openTenantRequest } from "@/backend/services/properties/maintenance";

/**
 * HERRAMIENTAS DEL BOT
 *
 * El modelo de lenguaje NUNCA inventa un dato: cuando un inquilino pregunta
 * cuanto debe, el modelo llama a `consultar_saldo` y esta funcion lee la base.
 * Esa separacion es la decision de seguridad central del bot.
 *
 * Un modelo que responde de memoria puede decirle a alguien que debe $300.000
 * cuando debe $450.000, y esa conversacion queda por escrito en su WhatsApp.
 *
 * TRES REGLAS que cumplen todas las herramientas:
 *
 *   1. Reciben SIEMPRE el contexto de identidad (orgId + contactId) desde el
 *      servidor, nunca desde los argumentos que produce el modelo. El modelo no
 *      puede pedir el saldo de otra persona porque no tiene como nombrarla.
 *
 *   2. Solo leen, salvo dos excepciones acotadas y de bajo riesgo: abrir un
 *      reclamo de mantenimiento y derivar a una persona. Nada toca plata.
 *
 *   3. Devuelven texto ya formateado. Si devolvieran numeros crudos, el modelo
 *      tendria que formatearlos y ahi es donde aparecen los errores.
 */

/** Identidad verificada del interlocutor. La arma el servidor, no el modelo. */
export interface BotContext {
  orgId: string;
  contactId: string | null;
  /** Telefono desde el que escribe, ya normalizado. */
  phone: string;
  conversationId: string;
}

export interface ToolResult {
  ok: boolean;
  /** Texto que se le devuelve al modelo. */
  text: string;
  /** Si el turno debe derivarse a una persona. */
  escalate?: boolean;
  escalationReason?: string;
}

// --- Definiciones para el modelo -------------------------------------------

/**
 * Esquema de las herramientas, en el formato de function calling de OpenAI.
 *
 * Las descripciones estan en castellano y son deliberadamente explicitas sobre
 * CUANDO usar cada una: es lo que mas influye en que el modelo elija bien.
 */
export const TOOL_DEFINITIONS = [
  {
    type: "function" as const,
    function: {
      name: "consultar_saldo",
      description:
        "Devuelve cuanto debe el inquilino hoy, con el detalle de cada concepto " +
        "(alquiler, expensas, punitorios) y las fechas de vencimiento. Usala " +
        "SIEMPRE que pregunten cuanto deben, si estan al dia, o por que les " +
        "figura una deuda. Nunca respondas un importe sin llamar a esta funcion.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "consultar_proximo_vencimiento",
      description:
        "Devuelve cuando vence la proxima cuota y de cuanto es. Usala cuando " +
        "pregunten cuando tienen que pagar o cuanto les toca este mes.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "consultar_contrato",
      description:
        "Devuelve los datos del contrato: direccion, fecha de inicio y fin, " +
        "alquiler vigente, indice de ajuste y cuando corresponde el proximo " +
        "aumento. Usala cuando pregunten por el contrato, hasta cuando alquilan " +
        "o cuanto les va a aumentar.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "consultar_expensas",
      description:
        "Devuelve los conceptos mensuales ademas del alquiler (expensas, ABL, " +
        "cochera) con su importe y a quien corresponden. Usala cuando pregunten " +
        "especificamente por expensas o por que pagan un concepto.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "consultar_ultimos_pagos",
      description:
        "Devuelve los ultimos cobros registrados con fecha, importe y numero de " +
        "recibo. Usala cuando digan que ya pagaron, o pregunten si se registro " +
        "un pago.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "abrir_reclamo",
      description:
        "Registra un reclamo de mantenimiento para la unidad del inquilino. " +
        "Usala cuando reporten algo roto, una perdida, una falla. Antes de " +
        "llamarla, preguntá que pasa exactamente si el mensaje es vago.",
      parameters: {
        type: "object",
        properties: {
          titulo: {
            type: "string",
            description: "Resumen breve del problema. Ej: 'Perdida de agua en la cocina'.",
          },
          descripcion: {
            type: "string",
            description: "Detalle de lo que reporto el inquilino, en sus palabras.",
          },
          urgencia: {
            type: "string",
            enum: ["LOW", "MEDIUM", "HIGH", "EMERGENCY"],
            description:
              "EMERGENCY solo si hay riesgo (escape de gas, incendio, inundacion, " +
              "sin luz o sin agua en toda la unidad).",
          },
        },
        required: ["titulo", "descripcion", "urgencia"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "derivar_a_persona",
      description:
        "Deriva la conversacion a alguien del equipo. Usala cuando: te pidan " +
        "hablar con una persona, quieran negociar un plan de pago, discutan un " +
        "importe, pidan rescindir o renovar el contrato, o cuando no tengas la " +
        "informacion para responder. Es preferible derivar que arriesgar una " +
        "respuesta incorrecta.",
      parameters: {
        type: "object",
        properties: {
          motivo: {
            type: "string",
            description: "Por que se deriva, para que el equipo llegue en contexto.",
          },
        },
        required: ["motivo"],
      },
    },
  },
];

// --- Implementaciones ------------------------------------------------------

/** Contrato vigente del contacto. Es la base de casi todas las herramientas. */
async function activeLease(ctx: BotContext) {
  if (!ctx.contactId) return null;

  return db.lease.findFirst({
    where: {
      orgId: ctx.orgId,
      status: { in: ["ACTIVE", "ENDING"] },
      parties: { some: { contactId: ctx.contactId, role: "TENANT" } },
    },
    include: {
      unit: { include: { property: true } },
      recurringCharges: { where: { isActive: true } },
    },
    orderBy: { startDate: "desc" },
  });
}

const NO_LEASE =
  "No encuentro un contrato vigente asociado a este numero. " +
  "Puede que el telefono este cargado con otro formato.";

export async function consultarSaldo(ctx: BotContext): Promise<ToolResult> {
  const lease = await activeLease(ctx);
  if (!lease) return { ok: false, text: NO_LEASE, escalate: true, escalationReason: "No se pudo identificar el contrato" };

  const items = await getOpenItems(lease.id);
  const now = today();

  if (items.length === 0) {
    return {
      ok: true,
      text: `El inquilino esta AL DIA. No tiene saldo pendiente en el contrato ${lease.number} (${lease.unit.property.name} ${lease.unit.label}).`,
    };
  }

  const total = items.reduce((acc, i) => acc + i.balanceCents, 0);
  const overdue = items
    .filter((i) => startOfDayUTC(i.dueDate) < now)
    .reduce((acc, i) => acc + i.balanceCents, 0);

  const detail = items
    .map(
      (i) =>
        `- ${i.label}: ${formatMoney(i.balanceCents)} (vencia el ${formatDate(i.dueDate)})`,
    )
    .join("\n");

  return {
    ok: true,
    text:
      `Saldo total pendiente: ${formatMoney(total)}.\n` +
      (overdue > 0 ? `De ese total, ${formatMoney(overdue)} ya estan vencidos.\n` : "") +
      `Detalle:\n${detail}\n\n` +
      "IMPORTANTE: informa estos importes exactamente como figuran, sin redondear.",
  };
}

export async function consultarProximoVencimiento(
  ctx: BotContext,
): Promise<ToolResult> {
  const lease = await activeLease(ctx);
  if (!lease) return { ok: false, text: NO_LEASE, escalate: true, escalationReason: "No se pudo identificar el contrato" };

  const invoice = await db.invoice.findFirst({
    where: {
      leaseId: lease.id,
      status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] },
    },
    orderBy: { dueDate: "asc" },
    select: {
      number: true,
      periodYear: true,
      periodMonth: true,
      dueDate: true,
      totalCents: true,
      paidCents: true,
    },
  });

  if (!invoice) {
    return {
      ok: true,
      text:
        "No hay ninguna cuota pendiente emitida. " +
        `La proxima se emite para el periodo siguiente y vence el dia ${lease.dueDay} del mes.`,
    };
  }

  const balance = Number(invoice.totalCents) - Number(invoice.paidCents);
  const due = startOfDayUTC(invoice.dueDate);
  const now = today();
  const days = Math.round((due.getTime() - now.getTime()) / 86_400_000);

  const when =
    days > 0
      ? `vence en ${days} dias`
      : days === 0
        ? "vence HOY"
        : `vencio hace ${Math.abs(days)} dias`;

  return {
    ok: true,
    text:
      `Cuota ${invoice.number} del periodo ${formatPeriod({ year: invoice.periodYear, month: invoice.periodMonth })}: ` +
      `${formatMoney(balance)}, vencimiento ${formatDate(invoice.dueDate)} (${when}).` +
      (Number(invoice.paidCents) > 0
        ? ` Ya tiene ${formatMoney(Number(invoice.paidCents))} pagos a cuenta de esta cuota.`
        : ""),
  };
}

export async function consultarContrato(ctx: BotContext): Promise<ToolResult> {
  const lease = await activeLease(ctx);
  if (!lease) return { ok: false, text: NO_LEASE, escalate: true, escalationReason: "No se pudo identificar el contrato" };

  const parts = [
    `Contrato ${lease.number}`,
    `Propiedad: ${lease.unit.property.name} ${lease.unit.label}, ${lease.unit.property.addressLine} ${lease.unit.property.addressNumber ?? ""}`,
    `Vigencia: del ${formatDate(lease.startDate)} al ${formatDate(lease.endDate)}`,
    `Alquiler vigente: ${formatMoney(Number(lease.currentRentCents))}`,
    `Vence el dia ${lease.dueDay} de cada mes, con ${lease.graceDays} dias de gracia`,
  ];

  if (lease.adjustmentIndex !== "NONE") {
    parts.push(
      `Ajuste: por ${lease.adjustmentIndex}, cada ${lease.adjustmentMonths} meses`,
    );
    if (lease.nextAdjustmentDate) {
      parts.push(
        `Proximo ajuste: ${formatDate(lease.nextAdjustmentDate)}. ` +
          "El importe todavia no esta definido porque depende del indice publicado a esa fecha; " +
          "NO estimes ni adelantes un numero.",
      );
    }
  } else {
    parts.push("El contrato no tiene ajuste pactado.");
  }

  return { ok: true, text: parts.join("\n") };
}

export async function consultarExpensas(ctx: BotContext): Promise<ToolResult> {
  const lease = await activeLease(ctx);
  if (!lease) return { ok: false, text: NO_LEASE, escalate: true, escalationReason: "No se pudo identificar el contrato" };

  if (lease.rentIncludesExpensas) {
    return {
      ok: true,
      text:
        "En este contrato el alquiler YA INCLUYE las expensas: no se facturan aparte. " +
        `El importe mensual total es ${formatMoney(Number(lease.currentRentCents))}.`,
    };
  }

  if (lease.recurringCharges.length === 0) {
    return {
      ok: true,
      text:
        "Este contrato no tiene conceptos mensuales ademas del alquiler. " +
        "Si le llego un cobro de expensas, no salio de la inmobiliaria.",
    };
  }

  const detail = lease.recurringCharges
    .map((c) => {
      const owner =
        c.payableTo === "THIRD_PARTY"
          ? "se gira al consorcio o al organismo"
          : c.payableTo === "OWNER"
            ? "corresponde al propietario"
            : "corresponde a la inmobiliaria";
      return `- ${c.label} (${CHARGE_KIND_LABELS[c.kind as ChargeKind] ?? c.kind}): ${formatMoney(Number(c.amountCents))}, ${owner}`;
    })
    .join("\n");

  const total =
    Number(lease.currentRentCents) +
    lease.recurringCharges.reduce((acc, c) => acc + Number(c.amountCents), 0);

  return {
    ok: true,
    text:
      `Alquiler: ${formatMoney(Number(lease.currentRentCents))}\n${detail}\n` +
      `Total mensual: ${formatMoney(total)}`,
  };
}

export async function consultarUltimosPagos(
  ctx: BotContext,
): Promise<ToolResult> {
  const lease = await activeLease(ctx);
  if (!lease) return { ok: false, text: NO_LEASE, escalate: true, escalationReason: "No se pudo identificar el contrato" };

  const payments = await db.payment.findMany({
    where: { leaseId: lease.id, status: { not: "VOID" } },
    orderBy: { paymentDate: "desc" },
    take: 5,
    select: {
      receiptNumber: true,
      paymentDate: true,
      amountCents: true,
      method: true,
    },
  });

  if (payments.length === 0) {
    return { ok: true, text: "No hay cobros registrados en este contrato." };
  }

  const detail = payments
    .map(
      (p) =>
        `- ${formatDate(p.paymentDate)}: ${formatMoney(Number(p.amountCents))}, recibo ${p.receiptNumber}`,
    )
    .join("\n");

  return {
    ok: true,
    text:
      `Ultimos cobros registrados:\n${detail}\n\n` +
      "Si el inquilino dice que pago algo que no figura aca, deriva a una persona: " +
      "puede ser una transferencia todavia no conciliada.",
  };
}

export async function abrirReclamo(
  ctx: BotContext,
  args: { titulo: string; descripcion: string; urgencia: string },
): Promise<ToolResult> {
  const lease = await activeLease(ctx);
  if (!lease) return { ok: false, text: NO_LEASE, escalate: true, escalationReason: "No se pudo identificar el contrato" };

  const request = await openTenantRequest({
    orgId: ctx.orgId,
    lease: { unitId: lease.unitId, propertyId: lease.unit.propertyId },
    contactId: ctx.contactId,
    title: args.titulo,
    description: args.descripcion,
    priority: args.urgencia,
    channelNote: `Reportado por WhatsApp desde ${ctx.phone}`,
  });
  const { priority } = request;

  // Una emergencia no espera a que alguien mire el sistema.
  if (priority === "EMERGENCY") {
    return {
      ok: true,
      text:
        `Reclamo ${request.number} registrado como EMERGENCIA. ` +
        "Confirmale al inquilino el numero de reclamo y avisale que alguien lo va a contactar enseguida.",
      escalate: true,
      escalationReason: `Emergencia de mantenimiento: ${args.titulo}`,
    };
  }

  return {
    ok: true,
    text:
      `Reclamo ${request.number} registrado con prioridad ${priority}. ` +
      "Confirmale el numero al inquilino y decile que va a recibir novedades.",
  };
}

export async function derivarAPersona(
  _ctx: BotContext,
  args: { motivo: string },
): Promise<ToolResult> {
  return {
    ok: true,
    text:
      "Conversacion derivada al equipo. " +
      "Decile al inquilino que en breve lo contacta alguien de la inmobiliaria, sin prometer un horario exacto.",
    escalate: true,
    escalationReason: args.motivo,
  };
}

// --- Despacho --------------------------------------------------------------

/**
 * Ejecuta la herramienta que pidio el modelo.
 *
 * Un nombre desconocido no rompe nada: se le devuelve al modelo un texto que le
 * explica que esa funcion no existe, y sigue la conversacion. Los modelos a
 * veces alucinan nombres de funciones y eso no puede tumbar el webhook.
 */
export async function executeTool(
  ctx: BotContext,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  try {
    switch (name) {
      case "consultar_saldo":
        return await consultarSaldo(ctx);
      case "consultar_proximo_vencimiento":
        return await consultarProximoVencimiento(ctx);
      case "consultar_contrato":
        return await consultarContrato(ctx);
      case "consultar_expensas":
        return await consultarExpensas(ctx);
      case "consultar_ultimos_pagos":
        return await consultarUltimosPagos(ctx);
      case "abrir_reclamo":
        return await abrirReclamo(ctx, {
          titulo: String(args.titulo ?? "Reclamo sin titulo"),
          descripcion: String(args.descripcion ?? ""),
          urgencia: String(args.urgencia ?? "MEDIUM"),
        });
      case "derivar_a_persona":
        return await derivarAPersona(ctx, {
          motivo: String(args.motivo ?? "El inquilino pidio hablar con una persona"),
        });
      default:
        return {
          ok: false,
          text: `No existe una funcion llamada "${name}". Usa solo las disponibles.`,
        };
    }
  } catch (error) {
    console.error(`[bot] fallo la herramienta ${name}:`, error);
    return {
      ok: false,
      text: "Hubo un problema al consultar el sistema. Deriva la conversacion a una persona.",
      escalate: true,
      escalationReason: `Error tecnico en ${name}`,
    };
  }
}
