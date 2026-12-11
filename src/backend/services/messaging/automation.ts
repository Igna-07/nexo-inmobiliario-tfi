import { db } from "@/backend/database/db";
import {
  addDays,
  formatDate,
  formatPeriod,
  startOfDayUTC,
  today,
} from "@/shared/utils/dates";
import { formatMoney } from "@/shared/utils/money";
import { toE164Argentina } from "@/backend/integrations/whatsapp";
import type {
  Audience,
  AutomationEvent,
  Channel,
} from "@/shared/domain/automation-enums";

/**
 * MOTOR DE AUTOMATIZACION
 *
 * Traduce el estado de la cartera en mensajes a enviar. No envia nada: escribe
 * filas en `OutboundMessage` y un worker separado las despacha (patron outbox).
 *
 * Tres propiedades que lo hacen seguro de correr todos los dias:
 *
 *   1. IDEMPOTENTE. Cada mensaje lleva un `dedupeKey` que identifica el hecho
 *      concreto que lo motiva (contrato + evento + periodo + repeticion). La
 *      unicidad esta en la base, asi que dos corridas simultaneas no pueden
 *      generar dos avisos del mismo hecho.
 *
 *   2. RESPETA HORARIOS. Un aviso de deuda a las 3 de la manana enoja al
 *      inquilino y le hace perder calidad al numero de WhatsApp de la
 *      inmobiliaria, lo que a su vez encarece todos los envios.
 *
 *   3. NO INVENTA IMPORTES. Todas las variables de las plantillas salen de la
 *      base, ya formateadas por el mismo codigo que usa la pantalla.
 */

export interface PlannedMessage {
  event: AutomationEvent;
  ruleId: string;
  channel: Channel;
  toAddress: string;
  contactId: string | null;
  leaseId: string | null;
  templateName: string | null;
  variables: Record<string, string>;
  body: string | null;
  dedupeKey: string;
  scheduledFor: Date;
}

export interface RunResult {
  evaluated: number;
  queued: number;
  duplicates: number;
  skipped: { reason: string; count: number }[];
}

// --- Ventana horaria -------------------------------------------------------

/**
 * Corre la fecha de envio al proximo momento permitido por la regla.
 *
 * Si el mensaje se genera un sabado a las 22 y la regla solo permite dias
 * habiles de 9 a 20, lo agenda para el lunes a las 9. Devolver siempre una
 * fecha valida (y no descartar el mensaje) es importante: un aviso de
 * vencimiento que no sale porque se genero fuera de hora es un aviso perdido.
 */
const AR_OFFSET_MS = 3 * 60 * 60 * 1000;

export function nextAllowedSlot(
  from: Date,
  rule: { sendAfterHour: number; sendBeforeHour: number; sendOnWeekends: boolean },
): Date {
  // Las horas de la regla son de Argentina (UTC-3 fijo, sin horario de
  // verano). Se calcula sobre un reloj corrido tres horas y se vuelve a UTC al
  // final: comparar las horas UTC directo corria la franja a 6-17 de aca.
  const slot = new Date(from.getTime() - AR_OFFSET_MS);

  for (let guard = 0; guard < 14; guard++) {
    const day = slot.getUTCDay(); // 0 domingo, 6 sabado
    const isWeekend = day === 0 || day === 6;

    if (isWeekend && !rule.sendOnWeekends) {
      slot.setUTCDate(slot.getUTCDate() + 1);
      slot.setUTCHours(rule.sendAfterHour, 0, 0, 0);
      continue;
    }

    const hour = slot.getUTCHours();
    if (hour < rule.sendAfterHour) {
      slot.setUTCHours(rule.sendAfterHour, 0, 0, 0);
      return new Date(slot.getTime() + AR_OFFSET_MS);
    }
    if (hour >= rule.sendBeforeHour) {
      slot.setUTCDate(slot.getUTCDate() + 1);
      slot.setUTCHours(rule.sendAfterHour, 0, 0, 0);
      continue;
    }

    return new Date(slot.getTime() + AR_OFFSET_MS);
  }

  return new Date(slot.getTime() + AR_OFFSET_MS);
}

// --- Destinatarios ---------------------------------------------------------

interface Recipient {
  contactId: string;
  name: string;
  phone: string | null;
  email: string | null;
}

/** Direccion a la que se manda, segun el canal. Null si falta el dato. */
function addressFor(recipient: Recipient, channel: Channel): string | null {
  if (channel === "EMAIL") return recipient.email;
  if (channel === "WHATSAPP" || channel === "SMS") {
    return toE164Argentina(recipient.phone);
  }
  return recipient.contactId; // IN_APP
}

// --- Reglas ----------------------------------------------------------------

type Rule = {
  id: string;
  event: string;
  offsetDays: number;
  repeatEveryDays: number;
  maxRepeats: number;
  channel: string;
  audience: string;
  templateName: string | null;
  bodyTemplate: string | null;
  sendAfterHour: number;
  sendBeforeHour: number;
  sendOnWeekends: boolean;
};

/**
 * Reemplaza `{{variable}}` en el cuerpo de una regla.
 *
 * Una variable sin valor se deja tal cual en vez de convertirse en "undefined":
 * si un mensaje sale con "{{saldo}}" es un error evidente que alguien reporta,
 * mientras que "Tu saldo es undefined" parece un problema del inquilino.
 */
export function renderBody(
  template: string,
  variables: Record<string, string>,
): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key: string) =>
    variables[key] !== undefined ? variables[key] : match,
  );
}

// --- Evaluacion de eventos programados -------------------------------------

/**
 * Corre todas las reglas activas de una organizacion y encola lo que
 * corresponda.
 *
 * @param dryRun si es true, calcula todo pero no escribe nada. Es lo que usa la
 *   pantalla de vista previa para mostrar "hoy se enviarian 12 avisos" antes de
 *   que la inmobiliaria active una regla nueva.
 */
export async function runAutomation(params: {
  orgId: string;
  asOf?: Date;
  dryRun?: boolean;
}): Promise<RunResult & { planned: PlannedMessage[] }> {
  const asOf = startOfDayUTC(params.asOf ?? today());
  const { orgId, dryRun = false } = params;

  const rules = await db.automationRule.findMany({
    where: { orgId, isActive: true },
  });

  const planned: PlannedMessage[] = [];
  const skipped = new Map<string, number>();
  const skip = (reason: string) =>
    skipped.set(reason, (skipped.get(reason) ?? 0) + 1);

  let evaluated = 0;

  for (const rule of rules) {
    const event = rule.event as AutomationEvent;

    switch (event) {
      case "RENT_DUE_SOON":
      case "RENT_OVERDUE": {
        const result = await planInvoiceMessages(orgId, rule, asOf, event, skip);
        evaluated += result.evaluated;
        planned.push(...result.planned);
        break;
      }
      case "ADJUSTMENT_DUE": {
        const result = await planAdjustmentMessages(orgId, rule, asOf, skip);
        evaluated += result.evaluated;
        planned.push(...result.planned);
        break;
      }
      case "LEASE_EXPIRING": {
        const result = await planExpiringMessages(orgId, rule, asOf, skip);
        evaluated += result.evaluated;
        planned.push(...result.planned);
        break;
      }
      default:
        // Los demas eventos no se buscan: los emite el servicio que los produce
        // (ver `emitEvent`).
        break;
    }
  }

  if (dryRun) {
    return {
      evaluated,
      queued: 0,
      duplicates: 0,
      skipped: [...skipped].map(([reason, count]) => ({ reason, count })),
      planned,
    };
  }

  let queued = 0;
  let duplicates = 0;

  for (const message of planned) {
    const created = await enqueue(orgId, message);
    if (created) queued++;
    else duplicates++;
  }

  return {
    evaluated,
    queued,
    duplicates,
    skipped: [...skipped].map(([reason, count]) => ({ reason, count })),
    planned,
  };
}

/**
 * Trae las claves de deduplicacion ya usadas que empiezan con un prefijo.
 *
 * Se hace una sola consulta por regla y despues se cuenta en memoria. La
 * alternativa (una consulta por cuota) seria una consulta por cada morosa,
 * todos los dias: con 400 contratos son cientos de viajes a la base para
 * decidir un puñado de avisos.
 *
 * Se excluyen los CANCELLED a proposito: un aviso cancelado a mano no cuenta
 * como enviado y el siguiente ciclo lo vuelve a intentar.
 */
async function countSentByKeyPrefix(
  orgId: string,
  prefix: string,
): Promise<string[]> {
  const rows = await db.outboundMessage.findMany({
    where: {
      orgId,
      dedupeKey: { startsWith: prefix },
      status: { not: "CANCELLED" },
    },
    select: { dedupeKey: true },
  });
  return rows.map((r) => r.dedupeKey);
}

/** Cuantas de esas claves empiezan con un prefijo mas especifico. */
function countFor(keys: string[], prefix: string): number {
  let count = 0;
  for (const key of keys) if (key.startsWith(prefix)) count++;
  return count;
}

/**
 * Escribe el mensaje en la cola. Devuelve false si ya existia.
 *
 * La deduplicacion se apoya en la restriccion unica (orgId, dedupeKey) de la
 * base y no en una consulta previa: entre el "consultar si existe" y el "crear"
 * hay una ventana en la que otra corrida puede insertar la misma fila.
 */
async function enqueue(
  orgId: string,
  message: PlannedMessage,
): Promise<boolean> {
  // Consulta previa contra el indice unico. No reemplaza al try/catch de abajo
  // (entre la consulta y el insert hay una ventana en la que otra corrida puede
  // insertar la misma fila) pero evita que el caso normal genere una violacion
  // de restriccion, que Prisma registra como error aunque la atrapemos.
  const existing = await db.outboundMessage.findUnique({
    where: { orgId_dedupeKey: { orgId, dedupeKey: message.dedupeKey } },
    select: { id: true },
  });
  if (existing) return false;

  try {
    await db.outboundMessage.create({
      data: {
        orgId,
        ruleId: message.ruleId,
        channel: message.channel,
        toAddress: message.toAddress,
        contactId: message.contactId,
        leaseId: message.leaseId,
        templateName: message.templateName,
        variables: JSON.stringify(message.variables),
        body: message.body,
        dedupeKey: message.dedupeKey,
        status: "PENDING",
        scheduledFor: message.scheduledFor,
      },
    });
    return true;
  } catch {
    // Violacion de la restriccion unica: el aviso ya estaba encolado.
    return false;
  }
}

// --- Planificadores por evento ---------------------------------------------

/** Avisos de cuota por vencer y de cuota vencida. */
async function planInvoiceMessages(
  orgId: string,
  rule: Rule,
  asOf: Date,
  event: "RENT_DUE_SOON" | "RENT_OVERDUE",
  skip: (reason: string) => void,
) {
  // RENT_DUE_SOON con offsetDays -5 busca las cuotas que vencen dentro de 5 dias.
  // RENT_OVERDUE con offsetDays 3 busca las que vencieron hace 3 dias.
  const targetDate = addDays(asOf, -rule.offsetDays);

  const invoices = await db.invoice.findMany({
    where: {
      orgId,
      status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] },
      ...(event === "RENT_DUE_SOON"
        ? { dueDate: targetDate }
        : { dueDate: { lte: targetDate } }),
    },
    select: {
      id: true,
      number: true,
      periodYear: true,
      periodMonth: true,
      dueDate: true,
      totalCents: true,
      paidCents: true,
      lease: {
        select: {
          id: true,
          number: true,
          unit: {
            select: { label: true, property: { select: { name: true } } },
          },
          parties: {
            select: {
              role: true,
              isPrimary: true,
              contact: {
                select: {
                  id: true,
                  displayName: true,
                  phone: true,
                  email: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const planned: PlannedMessage[] = [];
  const channel = rule.channel as Channel;

  // Cuantos avisos de esta regla ya salieron, por cuota y destinatario.
  // Se traen todos de una y se cuentan en memoria: una consulta por cuota
  // seria una consulta por cada morosa, todos los dias.
  const alreadySent = await countSentByKeyPrefix(orgId, `${event}:${rule.id}:`);

  for (const invoice of invoices) {
    const balance = Number(invoice.totalCents) - Number(invoice.paidCents);
    if (balance <= 0) continue; // ya se cobro entre medio

    /**
     * Cuantos recordatorios corresponden a esta altura, y cuantos se mandaron.
     *
     * La version anterior preguntaba "hoy cae justo en el ciclo de 7 dias?",
     * y eso tiene un defecto grave: si el proceso no corre el dia exacto
     * (servidor caido, fin de semana, feriado), el aviso se pierde PARA
     * SIEMPRE, porque al dia siguiente el modulo ya no da cero. Una cuota
     * vencida hace 77 dias quedaba sin ningun recordatorio.
     *
     * Ahora se compara lo que corresponde contra lo que efectivamente salio,
     * asi que el proceso se recupera solo despues de cualquier interrupcion.
     */
    let target = 1;
    if (event === "RENT_OVERDUE") {
      const daysLate = Math.floor(
        (asOf.getTime() - startOfDayUTC(invoice.dueDate).getTime()) / 86_400_000,
      );
      const elapsed = daysLate - rule.offsetDays;
      if (elapsed < 0) continue; // todavia no corresponde avisar

      const due =
        rule.repeatEveryDays > 0
          ? Math.floor(elapsed / rule.repeatEveryDays) + 1
          : 1;
      target = Math.min(due, Math.max(rule.maxRepeats, 1));
    }

    const recipients = pickRecipients(invoice.lease.parties, rule.audience as Audience);
    if (recipients.length === 0) {
      skip("contrato sin destinatario para ese rol");
      continue;
    }

    for (const recipient of recipients) {
      const toAddress = addressFor(recipient, channel);
      if (!toAddress) {
        skip(`destinatario sin ${channel === "EMAIL" ? "email" : "telefono"}`);
        continue;
      }

      /**
       * Cuantos avisos ya recibio ESTE destinatario por ESTA cuota.
       *
       * Se encola UNO SOLO por corrida aunque esten pendientes varios. Si una
       * cuota lleva 77 dias de mora y corresponden tres recordatorios, mandarle
       * los tres juntos seria peor que no mandar ninguno. El proceso se pone al
       * dia de a uno por dia hasta alcanzar el tope de la regla.
       */
      const sent = countFor(
        alreadySent,
        `${event}:${rule.id}:${invoice.id}:${recipient.contactId}:`,
      );
      if (sent >= target) continue; // al dia con los avisos
      const repeatIndex = sent;

      const variables: Record<string, string> = {
        nombre: firstName(recipient.name),
        nombreCompleto: recipient.name,
        propiedad: `${invoice.lease.unit.property.name} ${invoice.lease.unit.label}`,
        periodo: formatPeriod({
          year: invoice.periodYear,
          month: invoice.periodMonth,
        }),
        importe: formatMoney(balance),
        vencimiento: formatDate(invoice.dueDate),
        contrato: invoice.lease.number,
        cuota: invoice.number,
      };

      planned.push({
        event,
        ruleId: rule.id,
        channel,
        toAddress,
        contactId: recipient.contactId,
        leaseId: invoice.lease.id,
        templateName: rule.templateName,
        variables,
        body: rule.bodyTemplate ? renderBody(rule.bodyTemplate, variables) : null,
        dedupeKey: `${event}:${rule.id}:${invoice.id}:${recipient.contactId}:${repeatIndex}`,
        scheduledFor: nextAllowedSlot(new Date(), rule),
      });
    }
  }

  return { evaluated: invoices.length, planned };
}

/** Aviso interno de que corresponde ajustar un alquiler. */
async function planAdjustmentMessages(
  orgId: string,
  rule: Rule,
  asOf: Date,
  skip: (reason: string) => void,
) {
  const targetDate = addDays(asOf, -rule.offsetDays);

  const leases = await db.lease.findMany({
    where: {
      orgId,
      status: "ACTIVE",
      adjustmentIndex: { not: "NONE" },
      nextAdjustmentDate: { lte: targetDate },
    },
    select: {
      id: true,
      number: true,
      currentRentCents: true,
      adjustmentIndex: true,
      nextAdjustmentDate: true,
      unit: { select: { label: true, property: { select: { name: true } } } },
      parties: {
        select: {
          role: true,
          isPrimary: true,
          contact: {
            select: { id: true, displayName: true, phone: true, email: true },
          },
        },
      },
    },
  });

  const planned: PlannedMessage[] = [];
  const channel = rule.channel as Channel;

  for (const lease of leases) {
    const recipients =
      rule.audience === "STAFF"
        ? await staffRecipients(orgId)
        : pickRecipients(lease.parties, rule.audience as Audience);

    if (recipients.length === 0) {
      skip("sin destinatario para el aviso de ajuste");
      continue;
    }

    for (const recipient of recipients) {
      const toAddress = addressFor(recipient, channel);
      if (!toAddress) {
        skip("destinatario sin direccion de contacto");
        continue;
      }

      const variables: Record<string, string> = {
        nombre: firstName(recipient.name),
        contrato: lease.number,
        propiedad: `${lease.unit.property.name} ${lease.unit.label}`,
        indice: lease.adjustmentIndex,
        alquilerActual: formatMoney(Number(lease.currentRentCents)),
        fecha: formatDate(lease.nextAdjustmentDate),
      };

      planned.push({
        event: "ADJUSTMENT_DUE",
        ruleId: rule.id,
        channel,
        toAddress,
        contactId: recipient.contactId,
        leaseId: lease.id,
        templateName: rule.templateName,
        variables,
        body: rule.bodyTemplate ? renderBody(rule.bodyTemplate, variables) : null,
        dedupeKey: `ADJUSTMENT_DUE:${rule.id}:${lease.id}:${lease.nextAdjustmentDate?.toISOString().slice(0, 10)}:${recipient.contactId}`,
        scheduledFor: nextAllowedSlot(new Date(), rule),
      });
    }
  }

  return { evaluated: leases.length, planned };
}

/** Aviso de contrato proximo a vencer, para arrancar la renovacion a tiempo. */
async function planExpiringMessages(
  orgId: string,
  rule: Rule,
  asOf: Date,
  skip: (reason: string) => void,
) {
  const targetDate = addDays(asOf, -rule.offsetDays);

  const leases = await db.lease.findMany({
    where: {
      orgId,
      status: { in: ["ACTIVE", "ENDING"] },
      endDate: targetDate,
    },
    select: {
      id: true,
      number: true,
      endDate: true,
      currentRentCents: true,
      unit: { select: { label: true, property: { select: { name: true } } } },
      parties: {
        select: {
          role: true,
          isPrimary: true,
          contact: {
            select: { id: true, displayName: true, phone: true, email: true },
          },
        },
      },
    },
  });

  const planned: PlannedMessage[] = [];
  const channel = rule.channel as Channel;

  for (const lease of leases) {
    const recipients =
      rule.audience === "STAFF"
        ? await staffRecipients(orgId)
        : pickRecipients(lease.parties, rule.audience as Audience);

    if (recipients.length === 0) {
      skip("sin destinatario para el aviso de vencimiento");
      continue;
    }

    for (const recipient of recipients) {
      const toAddress = addressFor(recipient, channel);
      if (!toAddress) {
        skip("destinatario sin direccion de contacto");
        continue;
      }

      const variables: Record<string, string> = {
        nombre: firstName(recipient.name),
        contrato: lease.number,
        propiedad: `${lease.unit.property.name} ${lease.unit.label}`,
        vencimiento: formatDate(lease.endDate),
        alquilerActual: formatMoney(Number(lease.currentRentCents)),
      };

      planned.push({
        event: "LEASE_EXPIRING",
        ruleId: rule.id,
        channel,
        toAddress,
        contactId: recipient.contactId,
        leaseId: lease.id,
        templateName: rule.templateName,
        variables,
        body: rule.bodyTemplate ? renderBody(rule.bodyTemplate, variables) : null,
        dedupeKey: `LEASE_EXPIRING:${rule.id}:${lease.id}:${recipient.contactId}`,
        scheduledFor: nextAllowedSlot(new Date(), rule),
      });
    }
  }

  return { evaluated: leases.length, planned };
}

// --- Utilidades ------------------------------------------------------------

type PartyRow = {
  role: string;
  isPrimary: boolean;
  contact: {
    id: string;
    displayName: string;
    phone: string | null;
    email: string | null;
  };
};

/**
 * Elige a quien avisarle segun el rol pedido.
 *
 * Para los inquilinos se avisa SOLO al principal cuando hay varios: mandarle el
 * mismo aviso de deuda a los cuatro co-inquilinos cuadruplica el costo y hace
 * que cada uno asuma que el otro se ocupa.
 */
function pickRecipients(parties: PartyRow[], audience: Audience): Recipient[] {
  if (audience === "TENANT") {
    const tenants = parties.filter((p) => p.role === "TENANT");
    const primary = tenants.find((p) => p.isPrimary) ?? tenants[0];
    return primary ? [toRecipient(primary)] : [];
  }

  if (audience === "GUARANTOR") {
    return parties
      .filter((p) => p.role === "GUARANTOR" || p.role === "COSIGNER")
      .map(toRecipient);
  }

  return [];
}

function toRecipient(party: PartyRow): Recipient {
  return {
    contactId: party.contact.id,
    name: party.contact.displayName,
    phone: party.contact.phone,
    email: party.contact.email,
  };
}

/** Usuarios internos que reciben los avisos operativos. */
async function staffRecipients(orgId: string): Promise<Recipient[]> {
  const users = await db.user.findMany({
    where: { orgId, isActive: true, role: { in: ["ADMIN", "MANAGER"] } },
    select: { id: true, fullName: true, phone: true, email: true },
  });

  return users.map((u) => ({
    contactId: u.id,
    name: u.fullName,
    phone: u.phone,
    email: u.email,
  }));
}

/**
 * Primer nombre para el saludo.
 *
 * Los contactos se guardan como "Ferreyra, Roberto". Un WhatsApp que empieza
 * con "Hola Ferreyra, Roberto" se lee como generado por una maquina; "Hola
 * Roberto" no.
 */
export function firstName(displayName: string): string {
  if (displayName.includes(",")) {
    const given = displayName.split(",")[1]?.trim();
    if (given) return given.split(" ")[0]!;
  }
  return displayName.split(" ")[0] ?? displayName;
}

// --- Eventos inmediatos ----------------------------------------------------

/**
 * Emite un evento que acaba de ocurrir (un cobro, una liquidacion).
 *
 * A diferencia de los eventos programados, estos no se buscan: los llama el
 * servicio que produjo el hecho. Nunca lanza: que falle un aviso no puede
 * hacer que se pierda un cobro ya registrado.
 */
export async function emitEvent(params: {
  orgId: string;
  event: AutomationEvent;
  contactId: string;
  leaseId?: string | null;
  variables: Record<string, string>;
  /** Parte de la clave que identifica el hecho concreto. */
  dedupeSuffix: string;
}): Promise<number> {
  try {
    const rules = await db.automationRule.findMany({
      where: { orgId: params.orgId, event: params.event, isActive: true },
    });
    if (rules.length === 0) return 0;

    const contact = await db.contact.findFirst({
      where: { id: params.contactId, orgId: params.orgId },
      select: { id: true, displayName: true, phone: true, email: true },
    });
    if (!contact) return 0;

    const recipient: Recipient = {
      contactId: contact.id,
      name: contact.displayName,
      phone: contact.phone,
      email: contact.email,
    };

    let queued = 0;

    for (const rule of rules) {
      const channel = rule.channel as Channel;
      const toAddress = addressFor(recipient, channel);
      if (!toAddress) continue;

      const variables = {
        nombre: firstName(recipient.name),
        nombreCompleto: recipient.name,
        ...params.variables,
      };

      const created = await enqueue(params.orgId, {
        event: params.event,
        ruleId: rule.id,
        channel,
        toAddress,
        contactId: recipient.contactId,
        leaseId: params.leaseId ?? null,
        templateName: rule.templateName,
        variables,
        body: rule.bodyTemplate ? renderBody(rule.bodyTemplate, variables) : null,
        dedupeKey: `${params.event}:${rule.id}:${params.dedupeSuffix}:${recipient.contactId}`,
        scheduledFor: nextAllowedSlot(new Date(), rule),
      });

      if (created) queued++;
    }

    return queued;
  } catch (error) {
    console.error("[automation] fallo al emitir evento:", error);
    return 0;
  }
}
