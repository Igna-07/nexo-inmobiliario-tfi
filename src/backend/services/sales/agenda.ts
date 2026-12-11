import { db } from "@/backend/database/db";
import { addDays, today } from "@/shared/utils/dates";
import type { ActivityKind } from "@/shared/domain/enums";

/**
 * AGENDA: actividades con `dueAt` (visitas, llamadas, tareas, reuniones) del
 * equipo completo, agrupadas por urgencia.
 *
 * Reutiliza `Activity`, el mismo modelo que usa la bitacora de un prospecto:
 * una agenda separada del CRM terminaria siendo un segundo lugar donde anotar
 * lo mismo, que es justo lo que este sistema reemplaza.
 */

/**
 * Argentina es UTC-3 todo el año (no tiene horario de verano). El offset vive
 * en esta UNICA constante: es lo unico que cambiaria si algun dia se necesita
 * otro huso horario.
 */
const ARG_UTC_OFFSET_HOURS = -3;

/**
 * Convierte un <input type="datetime-local"> (interpretado como hora de
 * Argentina, que es como lo escribe quien carga el dato) a un instante UTC.
 */
export function fromArgDateTimeLocal(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  // Se arman los digitos tal cual como si fueran UTC y despues se corrige el
  // offset: las 14:00 en Argentina son las 17:00 UTC (UTC = local - offset,
  // con offset = -3).
  const asIfUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  return new Date(asIfUtc - ARG_UTC_OFFSET_HOURS * 3_600_000);
}

/** El instante UTC de vuelta a la hora de pared de Argentina, para mostrar. */
export function toArgWallClock(date: Date): Date {
  return new Date(date.getTime() + ARG_UTC_OFFSET_HOURS * 3_600_000);
}

/**
 * El valor para un <input type="datetime-local"> ya cargado: "2026-03-10T14:30"
 * en hora de Argentina. Es la vuelta exacta de `fromArgDateTimeLocal`, y se
 * calcula en el servidor porque el navegador del operador puede estar en otro
 * huso (el formulario de edicion recibe el string, no la fecha).
 */
export function toArgDateTimeLocal(date: Date): string {
  const d = toArgWallClock(date);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/**
 * Por que una actividad hecha no se borra.
 *
 * Mismo criterio que `deleteContactAction`: se borra lo que no significa nada
 * como historia. Una actividad pendiente es un plan (una visita que se cae, un
 * asunto cargado por error) y borrarla no pierde informacion. Una actividad ya
 * hecha es el registro de algo que paso: queda en la bitacora del prospecto o
 * del contacto, y el camino para corregirla es Deshacer y despues editarla o
 * eliminarla.
 *
 * Devuelve el motivo del rechazo, o null si se puede borrar.
 */
export function activityDeleteBlock(activity: { doneAt: Date | null }): string | null {
  if (!activity.doneAt) return null;
  return (
    "Esta actividad ya figura como hecha y es parte de la historia del prospecto. " +
    "Si la marcaste por error, usa Deshacer y recien ahi eliminala."
  );
}

/** "10/03 14:30", en hora de Argentina. */
export function formatArgDateTime(date: Date): string {
  const d = toArgWallClock(date);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return `${dd}/${mm} ${hh}:${min}`;
}

export interface AgendaItem {
  id: string;
  kind: ActivityKind;
  subject: string;
  body: string | null;
  dueAt: Date;
  userId: string | null;
  userName: string | null;
  leadId: string | null;
  leadName: string | null;
  contactId: string | null;
  contactName: string | null;
  listingId: string | null;
  listingLabel: string | null;
}

export interface AgendaFilters {
  kind?: string;
  userId?: string;
}

export interface AgendaBuckets {
  overdue: AgendaItem[];
  today: AgendaItem[];
  next7: AgendaItem[];
  later: AgendaItem[];
}

const AGENDA_SELECT = {
  id: true,
  kind: true,
  subject: true,
  body: true,
  dueAt: true,
  userId: true,
  user: { select: { fullName: true } },
  leadId: true,
  lead: { select: { fullName: true } },
  contactId: true,
  contact: { select: { displayName: true } },
  listingId: true,
  listing: { select: { code: true, title: true } },
} as const;

type RawActivity = {
  id: string;
  kind: string;
  subject: string;
  body: string | null;
  dueAt: Date | null;
  userId: string | null;
  user: { fullName: string } | null;
  leadId: string | null;
  lead: { fullName: string } | null;
  contactId: string | null;
  contact: { displayName: string } | null;
  listingId: string | null;
  listing: { code: string; title: string } | null;
};

function toItem(a: RawActivity): AgendaItem {
  return {
    id: a.id,
    kind: a.kind as ActivityKind,
    subject: a.subject,
    body: a.body,
    dueAt: a.dueAt!, // se filtra por dueAt no nulo antes de llegar aca
    userId: a.userId,
    userName: a.user?.fullName ?? null,
    leadId: a.leadId,
    leadName: a.lead?.fullName ?? null,
    contactId: a.contactId,
    contactName: a.contact?.displayName ?? null,
    listingId: a.listingId,
    listingLabel: a.listing ? `${a.listing.code} · ${a.listing.title}` : null,
  };
}

/**
 * Agenda del equipo, agrupada en vencidas / hoy / proximos 7 dias / mas
 * adelante.
 *
 * ponytail: los baldes se calculan contra el "hoy" civil UTC del proyecto
 * (ver `today()` en dates.ts), la misma convencion que usa el resto del
 * sistema para fechas de negocio (decision 10 de docs/PROGRESS.md), y no contra el
 * dia civil de Argentina. Cerca de la medianoche puede haber un desfasaje de
 * hasta 3 horas entre "hoy" para el servidor y "hoy" para quien esta en
 * Buenos Aires. El offset de Argentina SI se aplica donde importa de verdad:
 * al interpretar la hora que carga el usuario (`fromArgDateTimeLocal`).
 */
export async function listAgenda(
  orgId: string,
  filters: AgendaFilters = {},
): Promise<AgendaBuckets> {
  const where: Record<string, unknown> = {
    orgId,
    dueAt: { not: null },
    doneAt: null,
  };
  if (filters.kind && filters.kind !== "todos") where.kind = filters.kind;
  if (filters.userId && filters.userId !== "todos") where.userId = filters.userId;

  const activities = await db.activity.findMany({
    where,
    select: AGENDA_SELECT,
    orderBy: { dueAt: "asc" },
  });

  const now = today();
  const tomorrow = addDays(now, 1);
  const in8Days = addDays(now, 8);

  const buckets: AgendaBuckets = { overdue: [], today: [], next7: [], later: [] };

  for (const raw of activities) {
    const item = toItem(raw);
    if (item.dueAt < now) buckets.overdue.push(item);
    else if (item.dueAt < tomorrow) buckets.today.push(item);
    else if (item.dueAt < in8Days) buckets.next7.push(item);
    else buckets.later.push(item);
  }

  return buckets;
}

/**
 * Las ultimas actividades marcadas como hechas, para poder deshacer o corregir
 * una que se cerro por error. Sin baldes: ya no hay urgencia que ordenar.
 */
export async function listDoneAgenda(
  orgId: string,
  filters: AgendaFilters = {},
): Promise<AgendaItem[]> {
  const where: Record<string, unknown> = {
    orgId,
    dueAt: { not: null },
    doneAt: { not: null },
  };
  if (filters.kind && filters.kind !== "todos") where.kind = filters.kind;
  if (filters.userId && filters.userId !== "todos") where.userId = filters.userId;

  const activities = await db.activity.findMany({
    where,
    select: AGENDA_SELECT,
    orderBy: { doneAt: "desc" },
    take: 100,
  });

  return activities.map(toItem);
}

/** Responsables entre los que elegir: el equipo interno de la organizacion. */
export async function listStaffUsers(orgId: string) {
  return db.user.findMany({
    where: { orgId, isActive: true },
    select: { id: true, fullName: true },
    orderBy: { fullName: "asc" },
  });
}

/** Prospectos abiertos, para vincular una actividad nueva. */
export async function listOpenLeadsForAgenda(orgId: string) {
  return db.lead.findMany({
    where: { orgId, status: { notIn: ["WON", "LOST"] } },
    select: { id: true, fullName: true },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
}

/** Publicaciones activas o reservadas, para vincular una actividad nueva. */
export async function listOpenListingsForAgenda(orgId: string) {
  return db.listing.findMany({
    where: { orgId, status: { in: ["ACTIVE", "RESERVED"] } },
    select: { id: true, code: true, title: true },
    orderBy: { code: "asc" },
    take: 200,
  });
}
