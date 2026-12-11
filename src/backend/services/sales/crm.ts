import { db } from "@/backend/database/db";
import { type Cents, sumBy } from "@/shared/utils/money";
import type { LeadSource, LeadStatus } from "@/shared/domain/enums";

/**
 * CRM COMERCIAL
 *
 * Un prospecto (`Lead`) es alguien que pregunto por una unidad. El embudo va de
 * NEW a WON o LOST, y lo que importa medir no es cuantos entran sino DONDE se
 * caen: si el 80% muere en CONTACTED, el problema es la respuesta; si mueren
 * despues de VISITED, el problema es el precio o la unidad.
 *
 * Un prospecto ganado se convierte en contacto y despues en contrato. Esa
 * conversion es lo que conecta el CRM con el resto del sistema: sin ella el
 * modulo seria una agenda separada, que es exactamente lo que las inmobiliarias
 * ya tienen en un cuaderno.
 */

// Viven en enums.ts para que el tablero (componente de cliente) los use sin
// arrastrar este modulo, que habla con la base, al navegador.
import { LEAD_FUNNEL as FUNNEL, CLOSED_LEAD_STATUSES as CLOSED_STATUSES } from "@/shared/domain/enums";
export { FUNNEL, CLOSED_STATUSES };

export interface LeadListItem {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  source: LeadSource;
  status: LeadStatus;
  interest: string;
  budgetCents: Cents | null;
  message: string | null;
  createdAt: Date;
  updatedAt: Date;
  unitLabel: string | null;
  propertyName: string | null;
  unitId: string | null;
  contactId: string | null;
  activityCount: number;
  /** Dias desde el ultimo movimiento. Es la metrica de abandono. */
  staleDays: number;
  assignedToId: string | null;
  assignedToName: string | null;
  /** Closer al que el setter se lo paso, si esta en cierre. */
  closerName: string | null;
  /** CSV de tipos de unidad buscados (ver UNIT_KINDS). */
  searchKinds: string | null;
  /** CSV de barrios o ciudades buscados. */
  searchZones: string | null;
}

export interface LeadFilters {
  status?: string;
  source?: string;
  search?: string;
  /** Solo los prospectos asignados a este usuario. */
  assignedToId?: string;
  /** Solo los que le pasaron a este closer. */
  closerId?: string;
}

export async function listLeads(
  orgId: string,
  filters: LeadFilters = {},
): Promise<LeadListItem[]> {
  const where: Record<string, unknown> = { orgId };

  if (filters.status === "abiertos") {
    where.status = { notIn: [...CLOSED_STATUSES] };
  } else if (filters.status && filters.status !== "todos") {
    where.status = filters.status;
  }

  if (filters.source && filters.source !== "todos") {
    where.source = filters.source;
  }

  if (filters.assignedToId) {
    where.assignedToId = filters.assignedToId;
  }
  if (filters.closerId) {
    where.closerId = filters.closerId;
  }

  if (filters.search?.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { fullName: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { phone: { contains: q, mode: "insensitive" } },
      { message: { contains: q, mode: "insensitive" } },
    ];
  }

  const leads = await db.lead.findMany({
    where,
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      source: true,
      status: true,
      interest: true,
      budgetCents: true,
      message: true,
      createdAt: true,
      updatedAt: true,
      contactId: true,
      unitId: true,
      searchKinds: true,
      searchZones: true,
      assignedToId: true,
      assignedTo: { select: { fullName: true } },
      closer: { select: { fullName: true } },
      unit: {
        select: { label: true, property: { select: { name: true } } },
      },
      _count: { select: { activities: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  const nowMs = Date.now();

  return leads.map((l) => ({
    id: l.id,
    fullName: l.fullName,
    email: l.email,
    phone: l.phone,
    source: l.source as LeadSource,
    status: l.status as LeadStatus,
    interest: l.interest,
    budgetCents: l.budgetCents !== null ? Number(l.budgetCents) : null,
    message: l.message,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
    unitLabel: l.unit?.label ?? null,
    propertyName: l.unit?.property.name ?? null,
    unitId: l.unitId,
    contactId: l.contactId,
    activityCount: l._count.activities,
    staleDays: Math.max(
      0,
      Math.floor((nowMs - l.updatedAt.getTime()) / 86_400_000),
    ),
    assignedToId: l.assignedToId,
    assignedToName: l.assignedTo?.fullName ?? null,
    closerName: l.closer?.fullName ?? null,
    searchKinds: l.searchKinds,
    searchZones: l.searchZones,
  }));
}

/** Ficha de un prospecto con su bitacora. */
export async function getLead(orgId: string, leadId: string) {
  return db.lead.findFirst({
    where: { id: leadId, orgId },
    include: {
      unit: { include: { property: true } },
      contact: { select: { id: true, displayName: true } },
      activities: {
        orderBy: { createdAt: "desc" },
        include: { user: { select: { fullName: true } } },
      },
    },
  });
}

export interface FunnelStage {
  status: LeadStatus;
  count: number;
  /** Cuantos siguen en ese estado y llevan mas de 7 dias sin movimiento. */
  stale: number;
}

/**
 * Estado del embudo.
 *
 * Se cuenta tambien cuantos estan estancados en cada etapa: un prospecto que
 * lleva dos semanas en CONTACTED no es un prospecto, es un prospecto perdido
 * que nadie cerro.
 */
export async function getFunnel(orgId: string): Promise<{
  stages: FunnelStage[];
  total: number;
  won: number;
  lost: number;
  conversionRate: number;
  potentialCents: Cents;
}> {
  const leads = await db.lead.findMany({
    where: { orgId },
    select: { status: true, updatedAt: true, budgetCents: true },
  });

  const nowMs = Date.now();
  const STALE_DAYS = 7;

  const stages = FUNNEL.map((status) => {
    const inStage = leads.filter((l) => l.status === status);
    return {
      status,
      count: inStage.length,
      stale: inStage.filter(
        (l) => (nowMs - l.updatedAt.getTime()) / 86_400_000 > STALE_DAYS,
      ).length,
    };
  });

  const won = leads.filter((l) => l.status === "WON").length;
  const lost = leads.filter((l) => l.status === "LOST").length;
  const closed = won + lost;

  return {
    stages,
    total: leads.length,
    won,
    lost,
    // Sobre los CERRADOS, no sobre el total: incluir los que siguen abiertos
    // hundiria artificialmente la tasa de una inmobiliaria que capta mucho.
    conversionRate: closed > 0 ? won / closed : 0,
    potentialCents: sumBy(
      leads.filter((l) => !CLOSED_STATUSES.includes(l.status as LeadStatus)),
      (l) => (l.budgetCents !== null ? Number(l.budgetCents) : 0),
    ),
  };
}

/**
 * Unidades disponibles para ofrecer.
 *
 * Solo las que no tienen contrato vigente: ofrecerle a un prospecto una unidad
 * ya alquilada es la forma mas rapida de perderlo.
 */
export async function listAvailableUnits(orgId: string) {
  return db.unit.findMany({
    where: {
      orgId,
      status: { in: ["AVAILABLE", "RESERVED"] },
    },
    select: {
      id: true,
      label: true,
      status: true,
      rooms: true,
      areaTotalM2: true,
      listPriceCents: true,
      property: { select: { name: true, neighborhood: true } },
    },
    orderBy: [{ property: { name: "asc" } }, { label: "asc" }],
  });
}

/**
 * Prospectos abiertos y cuantos entraron en la ultima semana. La segunda cifra
 * es la que dice si los avisos estan trayendo gente.
 */
export async function countOpenLeads(
  orgId: string,
  since: Date,
): Promise<{ open: number; newThisWeek: number; unattended: number }> {
  const open = { orgId, status: { notIn: [...CLOSED_STATUSES] } };
  const [total, fresh, unattended] = await Promise.all([
    db.lead.count({ where: open }),
    db.lead.count({ where: { ...open, createdAt: { gte: since } } }),
    // Nuevos que nadie contacto: la consulta que se enfria.
    db.lead.count({ where: { orgId, status: "NEW" } }),
  ]);
  return { open: total, newThisWeek: fresh, unattended };
}
