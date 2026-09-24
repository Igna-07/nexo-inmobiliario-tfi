import { db } from "@/lib/db";
import { addMonths, startOfDayUTC, today } from "@/lib/dates";
import { type Cents, sumBy } from "@/lib/money";
import type { IndexKind } from "@/lib/domain/enums";

/**
 * Consultas de contratos para la interfaz.
 *
 * Viven separadas de `index-engine` y `billing`, que contienen las reglas de
 * negocio: aca solo se lee y se arma lo que la pantalla necesita mostrar. Esa
 * separacion evita que una consulta de listado termine disparando un calculo
 * con efectos.
 */

export interface LeaseListItem {
  id: string;
  number: string;
  status: string;
  startDate: Date;
  endDate: Date;
  currentRentCents: Cents;
  baseRentCents: Cents;
  adjustmentIndex: IndexKind;
  adjustmentMonths: number;
  nextAdjustmentDate: Date | null;
  unitLabel: string;
  propertyName: string;
  propertyId: string;
  tenantName: string;
  tenantId: string | null;
  /** Deuda vencida acumulada. */
  overdueCents: Cents;
  /** Saldo total impago, vencido o no. */
  balanceCents: Cents;
}

export interface LeaseFilters {
  status?: string;
  /** "ajuste" = con ajuste pendiente; "vence" = vence en 90 dias; "deuda" = con mora. */
  focus?: string;
  search?: string;
}

/**
 * Listado de contratos con su situacion de cobranza.
 *
 * La deuda se calcula con una sola agregacion sobre las cuotas y despues se
 * cruza en memoria, en vez de una consulta por contrato. Con 400 contratos la
 * diferencia entre las dos formas es de dos consultas contra cuatrocientas.
 */
export async function listLeases(
  orgId: string,
  filters: LeaseFilters = {},
): Promise<LeaseListItem[]> {
  const now = today();

  const where: Record<string, unknown> = { orgId };

  if (filters.status && filters.status !== "TODOS") {
    where.status = filters.status;
  } else {
    where.status = { not: "DRAFT" };
  }

  if (filters.focus === "ajuste") {
    where.adjustmentIndex = { not: "NONE" };
    where.nextAdjustmentDate = { lte: addMonths(now, 1) };
  } else if (filters.focus === "vence") {
    where.endDate = { lte: addMonths(now, 3), gte: now };
  }

  if (filters.search) {
    const q = filters.search.trim();
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { unit: { label: { contains: q, mode: "insensitive" } } },
      { unit: { property: { name: { contains: q, mode: "insensitive" } } } },
      {
        parties: {
          some: { contact: { displayName: { contains: q, mode: "insensitive" } } },
        },
      },
    ];
  }

  const leases = await db.lease.findMany({
    where,
    select: {
      id: true,
      number: true,
      status: true,
      startDate: true,
      endDate: true,
      currentRentCents: true,
      baseRentCents: true,
      adjustmentIndex: true,
      adjustmentMonths: true,
      nextAdjustmentDate: true,
      unit: {
        select: {
          label: true,
          property: { select: { id: true, name: true } },
        },
      },
      parties: {
        where: { role: "TENANT" },
        orderBy: { isPrimary: "desc" },
        take: 1,
        select: { contact: { select: { id: true, displayName: true } } },
      },
      invoices: {
        where: { status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] } },
        select: { totalCents: true, paidCents: true, dueDate: true },
      },
    },
    orderBy: [{ status: "asc" }, { number: "asc" }],
  });

  const items = leases.map((l): LeaseListItem => {
    const debts = l.invoices.map((i) => ({
      debt: Math.max(Number(i.totalCents) - Number(i.paidCents), 0),
      overdue: startOfDayUTC(i.dueDate) < now,
    }));

    return {
      id: l.id,
      number: l.number,
      status: l.status,
      startDate: l.startDate,
      endDate: l.endDate,
      currentRentCents: Number(l.currentRentCents),
      baseRentCents: Number(l.baseRentCents),
      adjustmentIndex: l.adjustmentIndex as IndexKind,
      adjustmentMonths: l.adjustmentMonths,
      nextAdjustmentDate: l.nextAdjustmentDate,
      unitLabel: l.unit.label,
      propertyName: l.unit.property.name,
      propertyId: l.unit.property.id,
      tenantName: l.parties[0]?.contact.displayName ?? "Sin inquilino",
      tenantId: l.parties[0]?.contact.id ?? null,
      balanceCents: sumBy(debts, (d) => d.debt),
      overdueCents: sumBy(debts, (d) => (d.overdue ? d.debt : 0)),
    };
  });

  return filters.focus === "deuda"
    ? items.filter((i) => i.overdueCents > 0)
    : items;
}

/** Ficha completa de un contrato. */
export async function getLease(orgId: string, leaseId: string) {
  return db.lease.findFirst({
    where: { id: leaseId, orgId },
    include: {
      unit: {
        include: {
          property: true,
          ownerships: {
            where: { OR: [{ endDate: null }, { endDate: { gt: today() } }] },
            include: { owner: true },
          },
        },
      },
      parties: {
        include: {
          contact: {
            include: {
              // Para dar o revisar el acceso al portal desde el contrato.
              user: { select: { id: true, email: true, role: true, isActive: true, lastLoginAt: true } },
            },
          },
        },
      },
      recurringCharges: { where: { isActive: true } },
      adjustments: { orderBy: { effectiveDate: "desc" } },
      invoices: {
        orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
        include: { items: { orderBy: { priority: "asc" } } },
      },
      // Incluye los anulados: la ficha tiene que poder mostrarlos como
      // anulados en vez de esconderlos, que es lo que permite auditar quien
      // anulo que y por que.
      payments: {
        orderBy: { paymentDate: "desc" },
        take: 20,
      },
      org: { select: { countryCode: true } },
    },
  });
}

/** Totales de la cartera, para las tarjetas del listado. */
export async function getLeaseTotals(orgId: string) {
  const items = await listLeases(orgId, { status: "TODOS" });
  const active = items.filter((i) => i.status === "ACTIVE" || i.status === "ENDING");
  const now = today();

  return {
    total: items.length,
    active: active.length,
    monthlyRentCents: sumBy(active, (i) => i.currentRentCents),
    overdueCents: sumBy(items, (i) => i.overdueCents),
    withDebt: items.filter((i) => i.overdueCents > 0).length,
    pendingAdjustments: active.filter(
      (i) => i.nextAdjustmentDate !== null && i.nextAdjustmentDate <= addMonths(now, 1),
    ).length,
    expiringSoon: active.filter(
      (i) => i.endDate <= addMonths(now, 3) && i.endDate >= now,
    ).length,
  };
}
