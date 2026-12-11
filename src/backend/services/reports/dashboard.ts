import { db } from "@/backend/database/db";
import {
  type Period,
  addMonths,
  addPeriods,
  currentPeriod,
  formatPeriodShort,
  periodEnd,
  periodStart,
  today,
} from "@/shared/utils/dates";
import { type Cents, sumBy } from "@/shared/utils/money";

/**
 * Consultas del tablero.
 *
 * Todas filtran por orgId: es el limite del aislamiento multi-tenant y no hay
 * ninguna consulta que pueda omitirlo, porque el parametro es obligatorio.
 *
 * Se resuelven en paralelo desde `getDashboard`. Son lecturas independientes y
 * secuenciarlas solo sumaria latencia.
 */

export interface DashboardData {
  period: Period;
  cartera: {
    units: number;
    occupied: number;
    available: number;
    activeLeases: number;
    occupancyRate: number;
  };
  mes: {
    billedCents: Cents;
    collectedCents: Cents;
    collectionRate: number;
    invoiceCount: number;
  };
  morosidad: {
    overdueCents: Cents;
    overdueCount: number;
    tenantsInDebt: number;
    punitiveCents: Cents;
  };
  honorarios: {
    monthCents: Cents;
    pendingSettlementCents: Cents;
  };
  alertas: {
    pendingAdjustments: number;
    expiringLeases: number;
    openMaintenance: number;
    staleIndexDays: number | null;
  };
  serie: { period: Period; billedCents: Cents; collectedCents: Cents }[];
  proximosAjustes: {
    leaseId: string;
    leaseNumber: string;
    unitLabel: string;
    propertyName: string;
    indexKind: string;
    date: Date;
    currentRentCents: Cents;
  }[];
  mayoresDeudores: {
    leaseId: string;
    leaseNumber: string;
    tenantName: string;
    unitLabel: string;
    propertyName: string;
    debtCents: Cents;
    oldestDueDate: Date;
  }[];
}

export async function getDashboard(orgId: string): Promise<DashboardData> {
  const now = today();
  const period = currentPeriod();
  const from = periodStart(period);
  const to = periodEnd(period);

  const [
    unitStats,
    activeLeases,
    monthInvoices,
    overdueInvoices,
    pendingAdjustments,
    expiringLeases,
    openMaintenance,
    lastIndex,
    pendingSettlement,
  ] = await Promise.all([
    // La ocupacion es una metrica de alquiler: una unidad a la venta y sin
    // inquilino no es una vacante, no cuenta (deuda D25).
    db.unit.groupBy({
      by: ["status"],
      where: {
        orgId,
        NOT: {
          status: { not: "OCCUPIED" },
          listings: { some: { operation: "SALE", status: { not: "CLOSED" } } },
        },
      },
      _count: { _all: true },
    }),

    db.lease.count({ where: { orgId, status: { in: ["ACTIVE", "ENDING"] } } }),

    db.invoice.findMany({
      where: {
        orgId,
        periodYear: period.year,
        periodMonth: period.month,
        status: { not: "VOID" },
      },
      select: { totalCents: true, paidCents: true },
    }),

    db.invoice.findMany({
      where: {
        orgId,
        status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] },
        dueDate: { lt: now },
      },
      select: {
        id: true,
        leaseId: true,
        totalCents: true,
        paidCents: true,
        punitiveCents: true,
        dueDate: true,
        lease: {
          select: {
            number: true,
            unit: {
              select: { label: true, property: { select: { name: true } } },
            },
            parties: {
              where: { role: "TENANT" },
              select: { contact: { select: { displayName: true } } },
              take: 1,
            },
          },
        },
      },
    }),

    db.lease.findMany({
      where: {
        orgId,
        status: "ACTIVE",
        adjustmentIndex: { not: "NONE" },
        nextAdjustmentDate: { lte: addMonths(now, 1) },
      },
      select: {
        id: true,
        number: true,
        adjustmentIndex: true,
        nextAdjustmentDate: true,
        currentRentCents: true,
        unit: {
          select: { label: true, property: { select: { name: true } } },
        },
      },
      orderBy: { nextAdjustmentDate: "asc" },
      take: 8,
    }),

    db.lease.count({
      where: {
        orgId,
        status: { in: ["ACTIVE", "ENDING"] },
        endDate: { lte: addMonths(now, 3), gte: now },
      },
    }),

    db.maintenanceRequest.count({
      where: {
        orgId,
        status: { in: ["OPEN", "ASSIGNED", "IN_PROGRESS"] },
      },
    }),

    db.indexValue.findFirst({
      where: { countryCode: "AR", kind: "ICL" },
      orderBy: { date: "desc" },
      select: { date: true },
    }),

    db.paymentAllocation.aggregate({
      where: {
        payableTo: "OWNER",
        settledAt: null,
        payment: { orgId, status: { not: "VOID" } },
      },
      _sum: { amountCents: true },
    }),
  ]);

  // --- Cartera -------------------------------------------------------------
  const countBy = (status: string) =>
    unitStats.find((u) => u.status === status)?._count._all ?? 0;
  const units = sumBy(unitStats, (u) => u._count._all);
  const occupied = countBy("OCCUPIED");

  // --- Mes en curso --------------------------------------------------------
  const billedCents = sumBy(monthInvoices, (i) => Number(i.totalCents));
  const collectedCents = sumBy(monthInvoices, (i) => Number(i.paidCents));

  // --- Morosidad -----------------------------------------------------------
  const overdue = overdueInvoices
    .map((i) => ({
      ...i,
      debt: Math.max(Number(i.totalCents) - Number(i.paidCents), 0),
    }))
    .filter((i) => i.debt > 0);

  const byLease = new Map<
    string,
    DashboardData["mayoresDeudores"][number]
  >();

  for (const invoice of overdue) {
    const existing = byLease.get(invoice.leaseId);
    if (existing) {
      existing.debtCents += invoice.debt;
      if (invoice.dueDate < existing.oldestDueDate) {
        existing.oldestDueDate = invoice.dueDate;
      }
    } else {
      byLease.set(invoice.leaseId, {
        leaseId: invoice.leaseId,
        leaseNumber: invoice.lease.number,
        tenantName:
          invoice.lease.parties[0]?.contact.displayName ?? "Sin inquilino",
        unitLabel: invoice.lease.unit.label,
        propertyName: invoice.lease.unit.property.name,
        debtCents: invoice.debt,
        oldestDueDate: invoice.dueDate,
      });
    }
  }

  const mayoresDeudores = [...byLease.values()]
    .sort((a, b) => b.debtCents - a.debtCents)
    .slice(0, 6);

  // --- Serie de los ultimos 6 meses ----------------------------------------
  const serie = await getBillingSeries(orgId, 6);

  // --- Honorarios del mes --------------------------------------------------
  // En un condominio una imputacion puede estar rendida a medias: lo ya
  // liquidado a un condomino no esta "sin rendir".
  const partlySettled = await db.settledShare.aggregate({
    where: {
      allocation: {
        payableTo: "OWNER",
        settledAt: null,
        payment: { orgId, status: { not: "VOID" } },
      },
    },
    _sum: { amountCents: true },
  });

  const commissionAgg = await db.ownerSettlement.aggregate({
    where: {
      orgId,
      status: { not: "VOID" },
      issueDate: { gte: from, lte: to },
    },
    _sum: { commissionCents: true },
  });

  const lastIndexDate = lastIndex?.date ?? null;

  return {
    period,
    cartera: {
      units,
      occupied,
      available: countBy("AVAILABLE"),
      activeLeases,
      occupancyRate: units > 0 ? occupied / units : 0,
    },
    mes: {
      billedCents,
      collectedCents,
      collectionRate: billedCents > 0 ? collectedCents / billedCents : 0,
      invoiceCount: monthInvoices.length,
    },
    morosidad: {
      overdueCents: sumBy(overdue, (i) => i.debt),
      overdueCount: overdue.length,
      tenantsInDebt: byLease.size,
      punitiveCents: sumBy(overdue, (i) => Number(i.punitiveCents)),
    },
    honorarios: {
      monthCents: Number(commissionAgg._sum.commissionCents ?? BigInt(0)),
      pendingSettlementCents:
        Number(pendingSettlement._sum.amountCents ?? BigInt(0)) -
        Number(partlySettled._sum.amountCents ?? BigInt(0)),
    },
    alertas: {
      pendingAdjustments: pendingAdjustments.length,
      expiringLeases,
      openMaintenance,
      staleIndexDays: lastIndexDate
        ? Math.floor((now.getTime() - lastIndexDate.getTime()) / 86_400_000)
        : null,
    },
    serie,
    proximosAjustes: pendingAdjustments.map((l) => ({
      leaseId: l.id,
      leaseNumber: l.number,
      unitLabel: l.unit.label,
      propertyName: l.unit.property.name,
      indexKind: l.adjustmentIndex,
      date: l.nextAdjustmentDate!,
      currentRentCents: Number(l.currentRentCents),
    })),
    mayoresDeudores,
  };
}

/** Facturado contra cobrado de los ultimos N meses. */
export async function getBillingSeries(
  orgId: string,
  months: number,
): Promise<{ period: Period; billedCents: Cents; collectedCents: Cents }[]> {
  const current = currentPeriod();
  const periods = Array.from({ length: months }, (_, i) =>
    addPeriods(current, i - (months - 1)),
  );

  const first = periods[0]!;

  const invoices = await db.invoice.findMany({
    where: {
      orgId,
      status: { not: "VOID" },
      OR: periods.map((p) => ({
        periodYear: p.year,
        periodMonth: p.month,
      })),
    },
    select: {
      periodYear: true,
      periodMonth: true,
      totalCents: true,
      paidCents: true,
    },
  });

  void first;

  return periods.map((p) => {
    const rows = invoices.filter(
      (i) => i.periodYear === p.year && i.periodMonth === p.month,
    );
    return {
      period: p,
      billedCents: sumBy(rows, (r) => Number(r.totalCents)),
      collectedCents: sumBy(rows, (r) => Number(r.paidCents)),
    };
  });
}

/** Etiqueta corta de un periodo para los ejes de los graficos. */
export const seriesLabel = (p: Period) => formatPeriodShort(p);
