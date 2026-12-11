import { db } from "@/backend/database/db";
import {
  addMonths,
  addPeriods,
  currentPeriod,
  daysBetween,
  formatDate,
  fromDateInput,
  periodEnd,
  periodOf,
  periodStart,
  startOfDayUTC,
  today,
  type Period,
} from "@/shared/utils/dates";
import { type Cents, formatNumber, percentOf, sum, sumBy } from "@/shared/utils/money";
import { INDEX_KIND_LABELS, type IndexKind } from "@/shared/domain/enums";
import { getOpenItems } from "@/backend/services/finance/collections";

/**
 * REPORTES (ROADMAP 3.5) Y EXPORTACION CSV (ROADMAP 3.6).
 *
 * Cada reporte expone UNA funcion que hace la consulta y arma filas tipadas.
 * La pantalla y el CSV llaman a la misma funcion: si mostraran numeros
 * distintos, nadie podria confiar en ninguno de los dos.
 *
 * El saldo de un contrato sale siempre de `getOpenItems` (o de lo que se
 * calcula encima), igual que en cobranzas y en el tablero. Nunca se
 * recalcula distinto aca.
 */

const OPEN_INVOICE_STATUSES = ["ISSUED", "PARTIAL", "OVERDUE"] as const;
const ACTIVE_LEASE_STATUSES = ["ACTIVE", "ENDING"] as const;
const REPAIR_DONE_STATUSES = ["DONE", "INVOICED", "PAID"] as const;

/** Rango de fechas por defecto para los reportes que aceptan un periodo: el ultimo ano. */
export function defaultDateRange(): { from: Date; to: Date } {
  const to = today();
  return { from: addMonths(to, -12), to };
}

/** Interpreta `desde`/`hasta` de la URL (formato de <input type="date">), con el ultimo ano por defecto. */
export function parseDateRange(params: {
  desde?: string;
  hasta?: string;
}): { from: Date; to: Date } {
  const def = defaultDateRange();
  const from = params.desde ? (fromDateInput(params.desde) ?? def.from) : def.from;
  const to = params.hasta ? (fromDateInput(params.hasta) ?? def.to) : def.to;
  return { from, to };
}

// ---------------------------------------------------------------------------
//  1. RENT ROLL
// ---------------------------------------------------------------------------

export interface RentRollRow {
  leaseId: string;
  number: string;
  propertyName: string;
  unitLabel: string;
  tenantName: string;
  ownerNames: string;
  currentRentCents: Cents;
  currency: string;
  startDate: Date;
  endDate: Date;
  adjustmentIndex: string;
  nextAdjustmentDate: Date | null;
  balanceCents: Cents;
  oldestOverdueDays: number;
}

export interface RentRollReport {
  rows: RentRollRow[];
}

/** Contratos vigentes (ACTIVE/ENDING) con su situacion de cobranza. */
export async function getRentRoll(orgId: string): Promise<RentRollReport> {
  const now = today();

  const leases = await db.lease.findMany({
    where: { orgId, status: { in: [...ACTIVE_LEASE_STATUSES] } },
    select: {
      id: true,
      number: true,
      currentRentCents: true,
      currency: true,
      startDate: true,
      endDate: true,
      adjustmentIndex: true,
      nextAdjustmentDate: true,
      unit: {
        select: {
          label: true,
          property: { select: { name: true } },
          ownerships: {
            where: { OR: [{ endDate: null }, { endDate: { gte: now } }] },
            select: { share: true, owner: { select: { displayName: true } } },
          },
        },
      },
      parties: {
        where: { role: "TENANT" },
        orderBy: { isPrimary: "desc" },
        take: 1,
        select: { contact: { select: { displayName: true } } },
      },
    },
    orderBy: { number: "asc" },
  });

  // Una consulta por contrato: son los contratos vigentes de la cartera (no
  // los cientos de cuotas historicas), y el saldo tiene que salir de la misma
  // funcion que usa cobranzas.
  const rows = await Promise.all(
    leases.map(async (lease): Promise<RentRollRow> => {
      const items = await getOpenItems(lease.id);
      const balanceCents = sumBy(items, (i) => i.balanceCents);
      const oldest = items[0];
      const oldestOverdueDays = oldest
        ? Math.max(0, daysBetween(oldest.dueDate, now))
        : 0;

      const ownerNames =
        lease.unit.ownerships
          .map((o) => `${o.owner.displayName} (${Math.round(o.share * 100)}%)`)
          .join(", ") || "Sin propietario";

      return {
        leaseId: lease.id,
        number: lease.number,
        propertyName: lease.unit.property.name,
        unitLabel: lease.unit.label,
        tenantName: lease.parties[0]?.contact.displayName ?? "Sin inquilino",
        ownerNames,
        currentRentCents: Number(lease.currentRentCents),
        currency: lease.currency,
        startDate: lease.startDate,
        endDate: lease.endDate,
        adjustmentIndex: lease.adjustmentIndex,
        nextAdjustmentDate: lease.nextAdjustmentDate,
        balanceCents,
        oldestOverdueDays,
      };
    }),
  );

  return { rows };
}

export function rentRollToCsv(report: RentRollReport) {
  const headers = [
    "Contrato",
    "Inmueble",
    "Unidad",
    "Inquilino",
    "Propietario(s)",
    "Alquiler vigente",
    "Moneda",
    "Inicio",
    "Fin",
    "Indice",
    "Proximo ajuste",
    "Saldo deudor",
    "Dias de atraso (cuota mas vieja)",
  ];
  const rows = report.rows.map((r) => [
    r.number,
    r.propertyName,
    r.unitLabel,
    r.tenantName,
    r.ownerNames,
    formatNumber(r.currentRentCents),
    r.currency,
    formatDate(r.startDate),
    formatDate(r.endDate),
    INDEX_KIND_LABELS[r.adjustmentIndex as IndexKind] ?? r.adjustmentIndex,
    r.nextAdjustmentDate ? formatDate(r.nextAdjustmentDate) : "-",
    formatNumber(r.balanceCents),
    String(r.oldestOverdueDays),
  ]);
  return { headers, rows };
}

// ---------------------------------------------------------------------------
//  2. MOROSIDAD (deuda por antiguedad)
// ---------------------------------------------------------------------------

export interface AgingRow {
  leaseId: string;
  leaseNumber: string;
  tenantName: string;
  propertyName: string;
  unitLabel: string;
  d0to30Cents: Cents;
  d31to60Cents: Cents;
  d61to90Cents: Cents;
  dOver90Cents: Cents;
  totalCents: Cents;
  oldestDays: number;
}

export interface MorosidadTotals {
  d0to30Cents: Cents;
  d31to60Cents: Cents;
  d61to90Cents: Cents;
  dOver90Cents: Cents;
  totalCents: Cents;
}

export interface MorosidadReport {
  rows: AgingRow[];
  totals: MorosidadTotals;
}

/**
 * Deuda vencida por tramo de antiguedad, un renglon por contrato.
 *
 * "Vencido" usa el mismo corte que `getLeaseBalance.overdueCents`
 * (vencimiento estrictamente anterior a hoy), asi que la suma de esta
 * planilla y esa funcion siempre coinciden.
 */
export async function getMorosidad(orgId: string): Promise<MorosidadReport> {
  const now = today();

  const leases = await db.lease.findMany({
    where: {
      orgId,
      invoices: { some: { status: { in: [...OPEN_INVOICE_STATUSES] } } },
    },
    select: {
      id: true,
      number: true,
      unit: { select: { label: true, property: { select: { name: true } } } },
      parties: {
        where: { role: "TENANT" },
        orderBy: { isPrimary: "desc" },
        take: 1,
        select: { contact: { select: { displayName: true } } },
      },
    },
  });

  const rows: AgingRow[] = [];

  for (const lease of leases) {
    const items = await getOpenItems(lease.id);

    let d0to30Cents = 0;
    let d31to60Cents = 0;
    let d61to90Cents = 0;
    let dOver90Cents = 0;
    let oldestDays = 0;

    for (const item of items) {
      if (startOfDayUTC(item.dueDate) >= now) continue; // todavia no vence
      const days = daysBetween(item.dueDate, now);
      if (days > oldestDays) oldestDays = days;

      if (days <= 30) d0to30Cents += item.balanceCents;
      else if (days <= 60) d31to60Cents += item.balanceCents;
      else if (days <= 90) d61to90Cents += item.balanceCents;
      else dOver90Cents += item.balanceCents;
    }

    const totalCents = d0to30Cents + d31to60Cents + d61to90Cents + dOver90Cents;
    if (totalCents === 0) continue; // sin deuda vencida, no es un moroso

    rows.push({
      leaseId: lease.id,
      leaseNumber: lease.number,
      tenantName: lease.parties[0]?.contact.displayName ?? "Sin inquilino",
      propertyName: lease.unit.property.name,
      unitLabel: lease.unit.label,
      d0to30Cents,
      d31to60Cents,
      d61to90Cents,
      dOver90Cents,
      totalCents,
      oldestDays,
    });
  }

  rows.sort((a, b) => b.oldestDays - a.oldestDays);

  const totals: MorosidadTotals = {
    d0to30Cents: sumBy(rows, (r) => r.d0to30Cents),
    d31to60Cents: sumBy(rows, (r) => r.d31to60Cents),
    d61to90Cents: sumBy(rows, (r) => r.d61to90Cents),
    dOver90Cents: sumBy(rows, (r) => r.dOver90Cents),
    totalCents: sumBy(rows, (r) => r.totalCents),
  };

  return { rows, totals };
}

export function morosidadToCsv(report: MorosidadReport) {
  const headers = [
    "Contrato",
    "Inquilino",
    "Inmueble",
    "Unidad",
    "0-30 dias",
    "31-60 dias",
    "61-90 dias",
    "+90 dias",
    "Total",
    "Dias de la deuda mas vieja",
  ];
  const rows = report.rows.map((r) => [
    r.leaseNumber,
    r.tenantName,
    r.propertyName,
    r.unitLabel,
    formatNumber(r.d0to30Cents),
    formatNumber(r.d31to60Cents),
    formatNumber(r.d61to90Cents),
    formatNumber(r.dOver90Cents),
    formatNumber(r.totalCents),
    String(r.oldestDays),
  ]);
  rows.push([
    "TOTAL",
    "",
    "",
    "",
    formatNumber(report.totals.d0to30Cents),
    formatNumber(report.totals.d31to60Cents),
    formatNumber(report.totals.d61to90Cents),
    formatNumber(report.totals.dOver90Cents),
    formatNumber(report.totals.totalCents),
    "",
  ]);
  return { headers, rows };
}

// ---------------------------------------------------------------------------
//  3. FLUJO DE CAJA
// ---------------------------------------------------------------------------

export interface CashFlowRow {
  period: Period;
  billedCents: Cents;
  collectedCents: Cents;
  settledCents: Cents;
  commissionCents: Cents;
  collectionRate: number;
}

export interface CashFlowReport {
  months: number;
  rows: CashFlowRow[];
}

/** Facturado, cobrado, liquidado a propietarios y honorarios, mes a mes. */
export async function getFlujoDeCaja(
  orgId: string,
  months = 12,
): Promise<CashFlowReport> {
  const current = currentPeriod();
  const periods = Array.from({ length: months }, (_, i) =>
    addPeriods(current, i - (months - 1)),
  );
  const from = periodStart(periods[0]!);
  const to = periodEnd(current);

  const [invoices, payments, settlements] = await Promise.all([
    db.invoice.findMany({
      where: {
        orgId,
        status: { not: "VOID" },
        OR: periods.map((p) => ({ periodYear: p.year, periodMonth: p.month })),
      },
      select: { periodYear: true, periodMonth: true, totalCents: true },
    }),
    db.payment.findMany({
      where: { orgId, status: { not: "VOID" }, paymentDate: { gte: from, lte: to } },
      select: { paymentDate: true, amountCents: true },
    }),
    db.ownerSettlement.findMany({
      where: {
        orgId,
        status: { not: "VOID" },
        OR: periods.map((p) => ({ periodYear: p.year, periodMonth: p.month })),
      },
      select: {
        periodYear: true,
        periodMonth: true,
        netCents: true,
        commissionCents: true,
      },
    }),
  ]);

  const rows = periods.map((p): CashFlowRow => {
    const billedCents = sumBy(
      invoices.filter((i) => i.periodYear === p.year && i.periodMonth === p.month),
      (i) => Number(i.totalCents),
    );
    const collectedCents = sumBy(
      payments.filter((pay) => {
        const period = periodOf(pay.paymentDate);
        return period.year === p.year && period.month === p.month;
      }),
      (pay) => Number(pay.amountCents),
    );
    const periodSettlements = settlements.filter(
      (s) => s.periodYear === p.year && s.periodMonth === p.month,
    );
    const settledCents = sumBy(periodSettlements, (s) => Number(s.netCents));
    const commissionCents = sumBy(periodSettlements, (s) => Number(s.commissionCents));

    return {
      period: p,
      billedCents,
      collectedCents,
      settledCents,
      commissionCents,
      collectionRate: billedCents > 0 ? collectedCents / billedCents : 0,
    };
  });

  return { months, rows };
}

export function flujoDeCajaToCsv(report: CashFlowReport) {
  const headers = [
    "Periodo",
    "Facturado",
    "Cobrado",
    "Liquidado a propietarios",
    "Honorarios",
    "Cobrabilidad %",
  ];
  const rows = report.rows.map((r) => [
    `${String(r.period.month).padStart(2, "0")}/${r.period.year}`,
    formatNumber(r.billedCents),
    formatNumber(r.collectedCents),
    formatNumber(r.settledCents),
    formatNumber(r.commissionCents),
    (r.collectionRate * 100).toFixed(1).replace(".", ","),
  ]);
  return { headers, rows };
}

// ---------------------------------------------------------------------------
//  4. RENTABILIDAD POR UNIDAD
// ---------------------------------------------------------------------------

export interface UnitProfitRow {
  unitId: string;
  propertyName: string;
  unitLabel: string;
  collectedCents: Cents;
  commissionCents: Cents;
  repairsCents: Cents;
  netCents: Cents;
}

export interface UnitProfitReport {
  from: Date;
  to: Date;
  rows: UnitProfitRow[];
}

/**
 * Rentabilidad por unidad en un rango: lo cobrado y los honorarios salen de
 * las liquidaciones ya emitidas (`SettlementLine`), que son las que resuelven
 * condominio y modo de comision sin volver a calcularlos aca. Las
 * reparaciones se leen directo de `WorkOrder.actualCents`, no del descuento ya
 * rendido, para que el reporte muestre el costo real aunque todavia no se
 * haya liquidado.
 */
export async function getRentabilidadPorUnidad(
  orgId: string,
  from: Date,
  to: Date,
): Promise<UnitProfitReport> {
  interface Acc {
    propertyName: string;
    unitLabel: string;
    collectedCents: Cents;
    commissionCents: Cents;
    repairsCents: Cents;
  }
  const byUnit = new Map<string, Acc>();
  const ensure = (unitId: string, propertyName: string, unitLabel: string): Acc => {
    let row = byUnit.get(unitId);
    if (!row) {
      row = { propertyName, unitLabel, collectedCents: 0, commissionCents: 0, repairsCents: 0 };
      byUnit.set(unitId, row);
    }
    return row;
  };

  const [collected, commission, repairs] = await Promise.all([
    db.settlementLine.findMany({
      where: {
        kind: "COLLECTED",
        leaseId: { not: null },
        settlement: { orgId, status: { not: "VOID" }, issueDate: { gte: from, lte: to } },
      },
      select: {
        amountCents: true,
        lease: {
          select: { unitId: true, unit: { select: { label: true, property: { select: { name: true } } } } },
        },
      },
    }),
    db.settlementLine.findMany({
      where: {
        kind: "COMMISSION",
        leaseId: { not: null },
        settlement: { orgId, status: { not: "VOID" }, issueDate: { gte: from, lte: to } },
      },
      select: {
        amountCents: true,
        lease: {
          select: { unitId: true, unit: { select: { label: true, property: { select: { name: true } } } } },
        },
      },
    }),
    db.workOrder.findMany({
      where: {
        orgId,
        chargeToOwner: true,
        status: { in: [...REPAIR_DONE_STATUSES] },
        actualCents: { not: null },
        completedAt: { gte: from, lte: to },
      },
      select: {
        actualCents: true,
        request: {
          select: { unitId: true, unit: { select: { label: true, property: { select: { name: true } } } } },
        },
      },
    }),
  ]);

  for (const line of collected) {
    if (!line.lease) continue;
    const row = ensure(line.lease.unitId, line.lease.unit.property.name, line.lease.unit.label);
    row.collectedCents += Number(line.amountCents);
  }
  for (const line of commission) {
    if (!line.lease) continue;
    const row = ensure(line.lease.unitId, line.lease.unit.property.name, line.lease.unit.label);
    row.commissionCents += Math.abs(Number(line.amountCents));
  }
  for (const wo of repairs) {
    if (!wo.request.unitId || !wo.request.unit) continue;
    const row = ensure(wo.request.unitId, wo.request.unit.property.name, wo.request.unit.label);
    row.repairsCents += Number(wo.actualCents ?? BigInt(0));
  }

  const rows: UnitProfitRow[] = [...byUnit.entries()]
    .map(([unitId, r]) => ({
      unitId,
      propertyName: r.propertyName,
      unitLabel: r.unitLabel,
      collectedCents: r.collectedCents,
      commissionCents: r.commissionCents,
      repairsCents: r.repairsCents,
      netCents: r.collectedCents - r.commissionCents - r.repairsCents,
    }))
    .sort((a, b) => b.collectedCents - a.collectedCents);

  return { from, to, rows };
}

export function rentabilidadPorUnidadToCsv(report: UnitProfitReport) {
  const headers = [
    "Inmueble",
    "Unidad",
    "Cobrado",
    "Honorarios",
    "Reparaciones",
    "Neto para el propietario",
  ];
  const rows = report.rows.map((r) => [
    r.propertyName,
    r.unitLabel,
    formatNumber(r.collectedCents),
    formatNumber(r.commissionCents),
    formatNumber(r.repairsCents),
    formatNumber(r.netCents),
  ]);
  return { headers, rows };
}

// ---------------------------------------------------------------------------
//  5. COMERCIAL
// ---------------------------------------------------------------------------

export interface ComercialReport {
  from: Date;
  to: Date;
  listings: {
    activeByOperation: { operation: string; count: number }[];
    reservedCount: number;
    closedByOperation: { operation: string; count: number }[];
    avgDaysPublished: number | null;
  };
  leads: {
    byStage: { status: string; count: number }[];
    bySource: { source: string; total: number; won: number; conversionRate: number }[];
  };
  deals: {
    byStatus: { status: string; count: number }[];
    closedFeesByCurrency: { currency: string; feeCents: Cents }[];
  };
}

/**
 * Publicaciones, prospectos y operaciones comerciales en un rango.
 *
 * Puede devolver todo en cero: Listing/Lead/Deal son modelos nuevos y la
 * pantalla tiene que andar igual con la cartera comercial recien arrancada.
 */
export async function getComercial(
  orgId: string,
  from: Date,
  to: Date,
): Promise<ComercialReport> {
  const [activeByOperationRaw, reservedCount, closedListings, leadsGrouped, closedDeals, dealsByStatusRaw] =
    await Promise.all([
      db.listing.groupBy({ by: ["operation"], where: { orgId, status: "ACTIVE" }, _count: { _all: true } }),
      db.listing.count({ where: { orgId, status: "RESERVED" } }),
      db.listing.findMany({
        where: { orgId, status: "CLOSED", closedAt: { gte: from, lte: to } },
        select: { operation: true, publishedAt: true, closedAt: true },
      }),
      db.lead.groupBy({
        by: ["source", "status"],
        where: { orgId, createdAt: { gte: from, lte: to } },
        _count: { _all: true },
      }),
      db.deal.findMany({
        where: { orgId, status: "CLOSED", closingDate: { gte: from, lte: to } },
        select: { priceCents: true, currency: true, buyerCommissionPct: true, sellerCommissionPct: true },
      }),
      db.deal.groupBy({
        by: ["status"],
        where: { orgId, createdAt: { gte: from, lte: to } },
        _count: { _all: true },
      }),
    ]);

  const activeByOperation = activeByOperationRaw.map((r) => ({
    operation: r.operation,
    count: r._count._all,
  }));

  const closedByOperation = ["SALE", "RENT"]
    .map((op) => ({ operation: op, count: closedListings.filter((l) => l.operation === op).length }))
    .filter((x) => x.count > 0);

  const durations = closedListings
    .filter((l): l is typeof l & { publishedAt: Date; closedAt: Date } => l.publishedAt !== null && l.closedAt !== null)
    .map((l) => daysBetween(l.publishedAt, l.closedAt));
  const avgDaysPublished = durations.length > 0 ? Math.round(sum(durations) / durations.length) : null;

  const byStageMap = new Map<string, number>();
  const bySourceMap = new Map<string, { total: number; won: number }>();
  for (const row of leadsGrouped) {
    byStageMap.set(row.status, (byStageMap.get(row.status) ?? 0) + row._count._all);
    const s = bySourceMap.get(row.source) ?? { total: 0, won: 0 };
    s.total += row._count._all;
    if (row.status === "WON") s.won += row._count._all;
    bySourceMap.set(row.source, s);
  }
  const byStage = [...byStageMap.entries()].map(([status, count]) => ({ status, count }));
  const bySource = [...bySourceMap.entries()].map(([source, { total, won }]) => ({
    source,
    total,
    won,
    conversionRate: total > 0 ? won / total : 0,
  }));

  const feesByCurrency = new Map<string, Cents>();
  for (const d of closedDeals) {
    const pct = (d.buyerCommissionPct ?? 0) + (d.sellerCommissionPct ?? 0);
    if (pct <= 0) continue;
    const fee = percentOf(Number(d.priceCents), pct / 100);
    feesByCurrency.set(d.currency, (feesByCurrency.get(d.currency) ?? 0) + fee);
  }
  const closedFeesByCurrency = [...feesByCurrency.entries()].map(([currency, feeCents]) => ({
    currency,
    feeCents,
  }));

  const dealsByStatus = dealsByStatusRaw.map((r) => ({ status: r.status, count: r._count._all }));

  return {
    from,
    to,
    listings: { activeByOperation, reservedCount, closedByOperation, avgDaysPublished },
    leads: { byStage, bySource },
    deals: { byStatus: dealsByStatus, closedFeesByCurrency },
  };
}

export function comercialToCsv(report: ComercialReport) {
  const headers = ["Seccion", "Categoria", "Cantidad", "Detalle"];
  const rows: string[][] = [];

  for (const r of report.listings.activeByOperation) {
    rows.push(["Publicaciones activas", r.operation, String(r.count), ""]);
  }
  rows.push(["Publicaciones reservadas", "", String(report.listings.reservedCount), ""]);
  for (const r of report.listings.closedByOperation) {
    rows.push(["Publicaciones cerradas en el periodo", r.operation, String(r.count), ""]);
  }
  rows.push([
    "Dias promedio publicada (cerradas)",
    "",
    report.listings.avgDaysPublished === null ? "-" : String(report.listings.avgDaysPublished),
    "",
  ]);

  for (const r of report.leads.byStage) {
    rows.push(["Prospectos por etapa", r.status, String(r.count), ""]);
  }
  for (const r of report.leads.bySource) {
    rows.push([
      "Prospectos por fuente",
      r.source,
      String(r.total),
      `Ganados ${r.won} · conversion ${(r.conversionRate * 100).toFixed(1).replace(".", ",")}%`,
    ]);
  }

  for (const r of report.deals.byStatus) {
    rows.push(["Operaciones por estado", r.status, String(r.count), ""]);
  }
  for (const r of report.deals.closedFeesByCurrency) {
    rows.push([
      "Honorarios estimados de operaciones cerradas",
      r.currency,
      formatNumber(r.feeCents),
      "",
    ]);
  }

  return { headers, rows };
}

// ---------------------------------------------------------------------------
//  SERIALIZACION CSV
// ---------------------------------------------------------------------------

/**
 * Serializa a CSV para Excel en castellano (Argentina): separador `;`
 * (porque la coma la usa el decimal), y BOM UTF-8 al principio para que
 * Excel no rompa los acentos.
 *
 * Es el UNICO serializador del proyecto: todos los reportes lo comparten para
 * que el escape de comillas, `;` y saltos de linea se resuelva una sola vez.
 */
export function toCsv(headers: string[], rows: (string | number)[][]): string {
  const escape = (value: string | number): string => {
    let text = String(value);
    // Inyeccion de formulas: Excel ejecuta una celda que empieza con = + @ o
    // un tabulador. Los nombres de contactos los carga cualquiera (hasta desde
    // la importacion por CSV), asi que se neutralizan con un apostrofo. Un "-"
    // seguido de un digito es un importe negativo y se deja como esta.
    if (typeof value === "string" && /^([=+@\t\r]|-(?!\d))/.test(text)) {
      text = `'${text}`;
    }
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  const lines = [headers, ...rows].map((row) => row.map(escape).join(";"));
  return `﻿${lines.join("\r\n")}\r\n`;
}
