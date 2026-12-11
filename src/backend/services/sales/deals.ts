import { db } from "@/backend/database/db";
import { type Cents, percentOf, toCents } from "@/shared/utils/money";
import { addDays, currentPeriod, periodEnd, periodStart } from "@/shared/utils/dates";
import type { DealStatus, ListingOperation } from "@/shared/domain/enums";

/**
 * OPERACIONES COMERCIALES (ventas y alquileres cerrados por la inmobiliaria).
 *
 * Un Deal nace RESERVED cuando alguien pone una sena sobre una publicacion, y
 * avanza a SIGNED (boleto/contrato firmado) y despues CLOSED (escriturado o
 * entregado), o se cae en cualquier punto antes de CLOSED. La publicacion
 * viaja con el: se reserva al crear la operacion y se libera si cae.
 *
 * ponytail: NO se generan asientos contables desde este modulo. Las
 * operaciones suelen pactarse en USD y el libro diario (accounting.ts) es
 * solo en ARS; mezclar monedas en un asiento es la clase de error que se
 * arrastra silencioso hasta el cierre del ejercicio. El multi-moneda contable
 * es la fase 8.6 del roadmap: hasta entonces, la comision de una operacion es
 * un dato de gestion (se ve en esta pantalla), no un movimiento contable.
 */

// --- Honorarios, puros ------------------------------------------------------

export interface DealFees {
  buyerFeeCents: Cents;
  sellerFeeCents: Cents;
  totalFeeCents: Cents;
}

/**
 * Honorarios de una operacion por punta, redondeados al centavo.
 *
 * `buyerCommissionPct`/`sellerCommissionPct` se guardan como fraccion (0.03 =
 * 3%), igual que `Listing.commissionPct`: es la misma convencion en todo el
 * modulo comercial.
 */
export function dealFees(
  priceCents: Cents,
  buyerCommissionPct: number | null,
  sellerCommissionPct: number | null,
): DealFees {
  const buyerFeeCents = buyerCommissionPct ? percentOf(priceCents, buyerCommissionPct) : 0;
  const sellerFeeCents = sellerCommissionPct ? percentOf(priceCents, sellerCommissionPct) : 0;
  return {
    buyerFeeCents,
    sellerFeeCents,
    totalFeeCents: buyerFeeCents + sellerFeeCents,
  };
}

/**
 * Suma honorarios agrupados por moneda. NUNCA se devuelve un solo numero: una
 * operacion en USD y otra en ARS no se pueden sumar sin inventar un tipo de
 * cambio, y ese numero inventado es peor que no mostrar nada.
 */
export function sumFeesByCurrency(
  items: readonly { currency: string; feeCents: Cents }[],
): Record<string, Cents> {
  const out: Record<string, Cents> = {};
  for (const it of items) out[it.currency] = (out[it.currency] ?? 0) + it.feeCents;
  return out;
}

// --- Maquina de estados, pura ------------------------------------------------

/** Transiciones validas. CLOSED y FALLEN son terminales. */
const DEAL_TRANSITIONS: Record<DealStatus, readonly DealStatus[]> = {
  RESERVED: ["SIGNED", "FALLEN"],
  SIGNED: ["CLOSED", "FALLEN"],
  CLOSED: [],
  FALLEN: [],
};

export function isValidDealTransition(from: DealStatus, to: DealStatus): boolean {
  return DEAL_TRANSITIONS[from].includes(to);
}

// --- Listado y stats ---------------------------------------------------------

export interface DealListItem {
  id: string;
  number: string;
  operation: ListingOperation;
  status: DealStatus;
  priceCents: Cents;
  currency: string;
  feeCents: Cents;
  buyerName: string;
  listingCode: string;
  listingTitle: string;
  unitLabel: string;
  propertyName: string;
  agentName: string | null;
  createdAt: Date;
  signingDate: Date | null;
  closingDate: Date | null;
}

export interface DealFilters {
  status?: string;
  operation?: string;
  search?: string;
}

const DEAL_LIST_INCLUDE = {
  listing: { include: { unit: { include: { property: true } } } },
  buyer: { select: { displayName: true } },
  agent: { select: { fullName: true } },
} as const;

export async function listDeals(
  orgId: string,
  filters: DealFilters = {},
): Promise<DealListItem[]> {
  const where: Record<string, unknown> = { orgId };

  if (filters.status === "abiertas") {
    where.status = { in: ["RESERVED", "SIGNED"] };
  } else if (filters.status && filters.status !== "todas") {
    where.status = filters.status;
  }

  if (filters.operation && filters.operation !== "todas") {
    where.operation = filters.operation;
  }

  if (filters.search?.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { buyer: { displayName: { contains: q, mode: "insensitive" } } },
      { listing: { code: { contains: q, mode: "insensitive" } } },
      { listing: { title: { contains: q, mode: "insensitive" } } },
    ];
  }

  const deals = await db.deal.findMany({
    where,
    include: DEAL_LIST_INCLUDE,
    orderBy: { createdAt: "desc" },
  });

  return deals.map(toListItem);
}

function toListItem(d: {
  id: string;
  number: string;
  operation: string;
  status: string;
  priceCents: bigint;
  currency: string;
  buyerCommissionPct: number | null;
  sellerCommissionPct: number | null;
  createdAt: Date;
  signingDate: Date | null;
  closingDate: Date | null;
  listing: {
    code: string;
    title: string;
    unit: { label: string; property: { name: string } };
  };
  buyer: { displayName: string };
  agent: { fullName: string } | null;
}): DealListItem {
  const priceCents = toCents(d.priceCents);
  return {
    id: d.id,
    number: d.number,
    operation: d.operation as ListingOperation,
    status: d.status as DealStatus,
    priceCents,
    currency: d.currency,
    feeCents: dealFees(priceCents, d.buyerCommissionPct, d.sellerCommissionPct).totalFeeCents,
    buyerName: d.buyer.displayName,
    listingCode: d.listing.code,
    listingTitle: d.listing.title,
    unitLabel: d.listing.unit.label,
    propertyName: d.listing.unit.property.name,
    agentName: d.agent?.fullName ?? null,
    createdAt: d.createdAt,
    signingDate: d.signingDate,
    closingDate: d.closingDate,
  };
}

export interface DealStats {
  activeReserved: number;
  signedCount: number;
  closedThisMonth: number;
  fallenThisMonth: number;
  /** Honorarios de lo RESERVED + SIGNED, por moneda: son ingresos "en camino". */
  feesInProgressByCurrency: Record<string, Cents>;
  /** Honorarios de lo CLOSED este mes, por moneda: son ingresos ya confirmados. */
  feesClosedThisMonthByCurrency: Record<string, Cents>;
}

export async function getDealStats(orgId: string): Promise<DealStats> {
  const period = currentPeriod();
  const monthStart = periodStart(period);
  const monthEnd = addDays(periodEnd(period), 1); // exclusivo

  const [inProgress, closedThisMonth, fallenThisMonth] = await Promise.all([
    db.deal.findMany({
      where: { orgId, status: { in: ["RESERVED", "SIGNED"] } },
      select: {
        priceCents: true,
        currency: true,
        buyerCommissionPct: true,
        sellerCommissionPct: true,
        status: true,
      },
    }),
    db.deal.findMany({
      where: {
        orgId,
        status: "CLOSED",
        closingDate: { gte: monthStart, lt: monthEnd },
      },
      select: {
        priceCents: true,
        currency: true,
        buyerCommissionPct: true,
        sellerCommissionPct: true,
      },
    }),
    // FALLEN no tiene fecha propia; se usa updatedAt (el momento en que se
    // marco la caida) como aproximacion, la unica que el modelo permite.
    db.deal.count({
      where: {
        orgId,
        status: "FALLEN",
        updatedAt: { gte: monthStart, lt: monthEnd },
      },
    }),
  ]);

  const feesInProgress = inProgress.map((d) => ({
    currency: d.currency,
    feeCents: dealFees(toCents(d.priceCents), d.buyerCommissionPct, d.sellerCommissionPct)
      .totalFeeCents,
  }));
  const feesClosed = closedThisMonth.map((d) => ({
    currency: d.currency,
    feeCents: dealFees(toCents(d.priceCents), d.buyerCommissionPct, d.sellerCommissionPct)
      .totalFeeCents,
  }));

  return {
    activeReserved: inProgress.filter((d) => d.status === "RESERVED").length,
    signedCount: inProgress.filter((d) => d.status === "SIGNED").length,
    closedThisMonth: closedThisMonth.length,
    fallenThisMonth,
    feesInProgressByCurrency: sumFeesByCurrency(feesInProgress),
    feesClosedThisMonthByCurrency: sumFeesByCurrency(feesClosed),
  };
}

/** Ficha completa de una operacion. */
export async function getDeal(orgId: string, id: string) {
  return db.deal.findFirst({
    where: { id, orgId },
    include: {
      listing: { include: { unit: { include: { property: true } } } },
      buyer: true,
      lead: { select: { id: true, fullName: true } },
      agent: { select: { id: true, fullName: true } },
      captor: { select: { id: true, fullName: true } },
    },
  });
}

// --- Datos para el alta -------------------------------------------------------

export interface ListingOption {
  id: string;
  code: string;
  title: string;
  operation: ListingOperation;
  priceCents: Cents;
  currency: string;
  commissionPct: number | null;
  unitLabel: string;
  propertyName: string;
  /** Agente de la publicacion: es el captador por defecto de la operacion. */
  agentId: string | null;
}

/**
 * Publicaciones elegibles para una operacion nueva: ACTIVE, o RESERVED que por
 * algun motivo quedo sin una operacion viva (defensivo: la regla de negocio
 * evita que eso pase, pero si pasara no hay que dejar la publicacion huerfana).
 */
export async function listListingsForDeal(orgId: string): Promise<ListingOption[]> {
  const listings = await db.listing.findMany({
    where: { orgId, status: { in: ["ACTIVE", "RESERVED"] } },
    include: {
      unit: { include: { property: true } },
      deals: { where: { status: { in: ["RESERVED", "SIGNED"] } }, select: { id: true } },
    },
    orderBy: [{ unit: { property: { name: "asc" } } }, { code: "asc" }],
  });

  return listings
    .filter((l) => l.status === "ACTIVE" || l.deals.length === 0)
    .map((l) => ({
      id: l.id,
      code: l.code,
      title: l.title,
      operation: l.operation as ListingOperation,
      priceCents: toCents(l.priceCents),
      currency: l.currency,
      commissionPct: l.commissionPct,
      unitLabel: l.unit.label,
      propertyName: l.unit.property.name,
      agentId: l.agentId,
    }));
}

export interface ContactOption {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
}

/** Contactos para elegir como comprador/inquilino. Sin filtro de rol: cualquiera puede comprar. */
export async function listContactsForDeal(orgId: string): Promise<ContactOption[]> {
  return db.contact.findMany({
    where: { orgId },
    select: { id: true, displayName: true, email: true, phone: true },
    orderBy: { displayName: "asc" },
  });
}

/** El prospecto de origen, para precargar el alta desde `?leadId=`. */
export async function getLeadForDealPrefill(orgId: string, leadId: string) {
  return db.lead.findFirst({
    where: { id: leadId, orgId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      contactId: true,
      listingId: true,
      assignedToId: true,
      closerId: true,
    },
  });
}
