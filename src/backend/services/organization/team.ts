import { db } from "@/backend/database/db";
import { percentOf, toCents, type Cents } from "@/shared/utils/money";
import { dealFees } from "@/backend/services/sales/deals";

/**
 * EQUIPO COMERCIAL: comisiones internas y desempeno de cada vendedor.
 *
 * En una operacion participan dos personas del equipo: el CAPTADOR (trajo la
 * propiedad) y el CLOSER (cerro con el comprador). Cada uno cobra una parte
 * de los honorarios que factura la agencia; lo que queda es de la agencia. Si
 * es la misma persona, cobra las dos partes. La comision se gana cuando la
 * operacion se cierra (escritura o entrega): antes puede caerse.
 *
 * Los importes se agrupan por moneda: una venta en USD y un alquiler en ARS
 * no se suman.
 */

export interface TeamSplit {
  captorCents: Cents;
  closerCents: Cents;
  agencyCents: Cents;
}

export function teamCommission(totalFeeCents: Cents, captorPct: number, closerPct: number): TeamSplit {
  // Nunca se reparte mas de lo cobrado: la agencia no puede quedar en negativo.
  const captorCents = Math.min(totalFeeCents, percentOf(totalFeeCents, Math.max(0, captorPct)));
  const closerCents = Math.min(totalFeeCents - captorCents, percentOf(totalFeeCents, Math.max(0, closerPct)));
  return { captorCents, closerCents, agencyCents: totalFeeCents - captorCents - closerCents };
}

/** Captador y closer juntos no pueden llevarse mas que los honorarios. */
export const sharesExceedFee = (captorPct: number, closerPct: number): boolean =>
  captorPct + closerPct > 1 + 1e-9;

/** Porcentajes efectivos de una operacion: los propios o los de la inmobiliaria. */
export function dealShares(
  deal: { captorSharePct: number | null; closerSharePct: number | null },
  org: { defaultCaptorSharePct: number; defaultCloserSharePct: number },
) {
  return {
    captorPct: deal.captorSharePct ?? org.defaultCaptorSharePct,
    closerPct: deal.closerSharePct ?? org.defaultCloserSharePct,
  };
}

type ByCurrency = Record<string, Cents>;
const add = (bag: ByCurrency, currency: string, cents: Cents) => {
  if (cents) bag[currency] = (bag[currency] ?? 0) + cents;
};

export interface MemberPerformance {
  userId: string;
  fullName: string;
  role: string;
  leadsAssigned: number;
  leadsWon: number;
  visitsDone: number;
  /** Prospectos que este setter le paso a un closer en el periodo. */
  handoffs: number;
  dealsOpened: number;
  dealsClosed: number;
  captures: number;
  feesClosedByCurrency: ByCurrency;
  commissionEarnedByCurrency: ByCurrency;
  commissionPendingByCurrency: ByCurrency;
}

/**
 * Desempeno de cada miembro del equipo en un rango de fechas.
 *
 * - Prospectos asignados y ganados: los creados en el rango.
 * - Visitas: actividades de visita marcadas como hechas en el rango.
 * - Operaciones abiertas (como closer) en el rango, y cerradas en el rango.
 * - Honorarios cerrados: los de las operaciones que cerro.
 * - Comision ganada: su parte (captador y/o closer) de lo cerrado en el rango.
 * - Comision pendiente: todo lo cerrado alguna vez que todavia no se le pago.
 */
export async function getTeamPerformance(orgId: string, from: Date, to: Date): Promise<MemberPerformance[]> {
  const [org, users, leads, visits, handoffs, dealsOpened, closedDeals] = await Promise.all([
    db.organization.findUniqueOrThrow({
      where: { id: orgId },
      select: { defaultCaptorSharePct: true, defaultCloserSharePct: true },
    }),
    db.user.findMany({
      where: { orgId, role: { in: ["ADMIN", "MANAGER", "AGENT"] } },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, role: true, isActive: true },
    }),
    db.lead.findMany({
      where: { orgId, createdAt: { gte: from, lt: to }, assignedToId: { not: null } },
      select: { assignedToId: true, status: true },
    }),
    db.activity.groupBy({
      by: ["userId"],
      where: { orgId, kind: "VISIT", doneAt: { gte: from, lt: to }, userId: { not: null } },
      _count: { _all: true },
    }),
    db.lead.groupBy({
      by: ["assignedToId"],
      where: { orgId, handedOffAt: { gte: from, lt: to }, assignedToId: { not: null } },
      _count: { _all: true },
    }),
    db.deal.groupBy({
      by: ["agentId"],
      where: { orgId, createdAt: { gte: from, lt: to }, agentId: { not: null } },
      _count: { _all: true },
    }),
    db.deal.findMany({
      where: { orgId, status: "CLOSED" },
      select: {
        agentId: true,
        captorId: true,
        currency: true,
        priceCents: true,
        buyerCommissionPct: true,
        sellerCommissionPct: true,
        captorSharePct: true,
        closerSharePct: true,
        captorPaidAt: true,
        closerPaidAt: true,
        closingDate: true,
      },
    }),
  ]);

  const members = new Map<string, MemberPerformance>(
    users.map((u) => [
      u.id,
      {
        userId: u.id,
        fullName: u.fullName,
        role: u.role,
        leadsAssigned: 0,
        leadsWon: 0,
        visitsDone: 0,
        handoffs: 0,
        dealsOpened: 0,
        dealsClosed: 0,
        captures: 0,
        feesClosedByCurrency: {},
        commissionEarnedByCurrency: {},
        commissionPendingByCurrency: {},
      },
    ]),
  );

  for (const l of leads) {
    const m = members.get(l.assignedToId!);
    if (!m) continue;
    m.leadsAssigned++;
    if (l.status === "WON") m.leadsWon++;
  }
  for (const v of visits) {
    const m = v.userId ? members.get(v.userId) : undefined;
    if (m) m.visitsDone = v._count._all;
  }
  for (const h of handoffs) {
    const m = h.assignedToId ? members.get(h.assignedToId) : undefined;
    if (m) m.handoffs = h._count._all;
  }
  for (const d of dealsOpened) {
    const m = d.agentId ? members.get(d.agentId) : undefined;
    if (m) m.dealsOpened = d._count._all;
  }

  for (const d of closedDeals) {
    const fees = dealFees(toCents(d.priceCents), d.buyerCommissionPct, d.sellerCommissionPct);
    const { captorPct, closerPct } = dealShares(d, org);
    const split = teamCommission(fees.totalFeeCents, captorPct, closerPct);
    const inRange = !!d.closingDate && d.closingDate >= from && d.closingDate < to;

    const closer = d.agentId ? members.get(d.agentId) : undefined;
    if (closer) {
      if (inRange) {
        closer.dealsClosed++;
        add(closer.feesClosedByCurrency, d.currency, fees.totalFeeCents);
        add(closer.commissionEarnedByCurrency, d.currency, split.closerCents);
      }
      if (!d.closerPaidAt) add(closer.commissionPendingByCurrency, d.currency, split.closerCents);
    }
    const captor = d.captorId ? members.get(d.captorId) : undefined;
    if (captor) {
      if (inRange) {
        captor.captures++;
        add(captor.commissionEarnedByCurrency, d.currency, split.captorCents);
      }
      if (!d.captorPaidAt) add(captor.commissionPendingByCurrency, d.currency, split.captorCents);
    }
  }

  // Los inactivos solo aparecen si tuvieron movimiento o comision pendiente.
  return [...members.values()].filter((m) => {
    const active = users.find((u) => u.id === m.userId)?.isActive;
    return (
      active ||
      m.leadsAssigned + m.visitsDone + m.handoffs + m.dealsOpened + m.dealsClosed + m.captures > 0 ||
      Object.keys(m.commissionPendingByCurrency).length > 0
    );
  });
}
