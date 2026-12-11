import { db } from "@/backend/database/db";
import {
  type Period,
  comparePeriods,
  daysBetween,
  daysInMonth,
  dueDateFor,
  formatPeriod,
  periodEnd,
  periodOf,
  periodStart,
  startOfDayUTC,
  today,
} from "@/shared/utils/dates";
import { type Cents, roundCents, sumBy } from "@/shared/utils/money";
import {
  CHARGE_PRIORITY,
  type ChargeKind,
  DEFAULT_PAYABLE_TO,
  type PayableTo,
} from "@/shared/domain/enums";
import { nextNumber } from "@/backend/services/organization/numbering";
import { postInvoice } from "@/backend/services/finance/accounting";

/**
 * MOTOR DE DEVENGO
 *
 * Emite la cuota mensual de cada contrato vigente. Una cuota (Invoice) es
 * siempre un periodo de un contrato: la unicidad (leaseId, anio, mes) esta
 * garantizada por la base, de modo que correr el devengo dos veces por error no
 * puede duplicarle la deuda a un inquilino.
 *
 * Cada renglon guarda a quien pertenece el importe (`payableTo`). Ese dato es
 * lo que despues permite liquidarle al propietario exactamente lo que es suyo,
 * sin tener que reconstruirlo a mano. Es la decision de diseno mas importante
 * del modulo de cobranzas.
 */

// --- Prorrateo -------------------------------------------------------------

/**
 * Fraccion del mes que el contrato estuvo vigente dentro de un periodo.
 *
 * Un contrato que arranca el 20 de marzo no debe pagar marzo completo. Se
 * prorratea por dias sobre los dias reales del mes (no sobre 30 fijos): es el
 * criterio que un inquilino puede verificar contando en el calendario.
 *
 * @returns un valor entre 0 y 1.
 */
export function coverageRatio(
  period: Period,
  leaseStart: Date,
  leaseEnd: Date,
): number {
  const monthStart = periodStart(period);
  const monthEnd = periodEnd(period);
  const total = daysInMonth(period.year, period.month);

  const from = startOfDayUTC(leaseStart) > monthStart ? startOfDayUTC(leaseStart) : monthStart;
  const to = startOfDayUTC(leaseEnd) < monthEnd ? startOfDayUTC(leaseEnd) : monthEnd;

  if (to < from) return 0;

  const covered = daysBetween(from, to) + 1; // ambos extremos inclusive
  return Math.min(covered / total, 1);
}

// --- Armado de renglones ---------------------------------------------------

export interface DraftItem {
  kind: ChargeKind;
  label: string;
  amountCents: Cents;
  payableTo: PayableTo;
  priority: number;
}

export interface DraftInvoice {
  leaseId: string;
  period: Period;
  dueDate: Date;
  items: DraftItem[];
  subtotalCents: Cents;
  /** Fraccion del mes facturada. 1 = mes completo. */
  ratio: number;
}

type LeaseForBilling = {
  id: string;
  orgId: string;
  unitId: string;
  currency: string;
  startDate: Date;
  endDate: Date;
  moveOutDate: Date | null;
  dueDay: number;
  currentRentCents: bigint;
  rentIncludesExpensas: boolean;
  /** Ajustes aplicados: definen que alquiler regia en cada periodo. */
  adjustments: { effectiveDate: Date; previousRentCents: bigint; newRentCents: bigint }[];
  recurringCharges: {
    kind: string;
    label: string;
    amountMode: string;
    amountCents: bigint;
    payableTo: string;
    isActive: boolean;
  }[];
};

/**
 * Alquiler vigente al empezar un periodo.
 *
 * NO es `currentRentCents`: ese es el de hoy. Facturar un mes atrasado (una
 * cuota que se emite tarde, o la carga de un contrato que ya venia corriendo)
 * con el alquiler de hoy le cobraria al inquilino ajustes que todavia no
 * regian. Se toma el ultimo ajuste que ya estaba vigente al inicio del mes; si
 * el periodo es anterior a todos los ajustes, el alquiler de antes del primero.
 */
export function rentForPeriod(
  lease: Pick<LeaseForBilling, "currentRentCents" | "adjustments">,
  period: Period,
): Cents {
  const start = periodStart(period).getTime();
  const sorted = [...lease.adjustments].sort(
    (a, b) => a.effectiveDate.getTime() - b.effectiveDate.getTime(),
  );
  const inForce = sorted.filter((a) => a.effectiveDate.getTime() <= start).pop();
  if (inForce) return Number(inForce.newRentCents);
  if (sorted.length > 0) return Number(sorted[0]!.previousRentCents);
  return Number(lease.currentRentCents);
}

/**
 * Arma la cuota de un periodo sin persistirla. Es la vista previa que ve el
 * operador antes de confirmar la corrida mensual.
 */
export function draftInvoice(
  lease: LeaseForBilling,
  period: Period,
): DraftInvoice {
  // La baja anticipada manda sobre la fecha de fin pactada.
  const effectiveEnd = lease.moveOutDate ?? lease.endDate;
  const ratio = coverageRatio(period, lease.startDate, effectiveEnd);

  const items: DraftItem[] = [];

  const rent = roundCents(rentForPeriod(lease, period) * ratio);
  if (rent !== 0) {
    items.push({
      kind: "RENT",
      label:
        ratio < 1
          ? `Alquiler ${formatPeriod(period)} (proporcional)`
          : `Alquiler ${formatPeriod(period)}`,
      amountCents: rent,
      payableTo: "OWNER",
      priority: CHARGE_PRIORITY.RENT,
    });
  }

  for (const charge of lease.recurringCharges) {
    if (!charge.isActive) continue;
    // Los conceptos VARIABLE (expensas reales) se cargan a mano cada mes;
    // no se devengan solos con un importe que todavia no se conoce.
    if (charge.amountMode !== "FIXED") continue;
    if (charge.kind === "EXPENSAS" && lease.rentIncludesExpensas) continue;

    const base = Number(charge.amountCents);
    if (base === 0) continue;

    const kind = charge.kind as ChargeKind;
    const amount = roundCents(base * ratio);
    if (amount === 0) continue;

    items.push({
      kind,
      label: charge.label,
      amountCents: amount,
      payableTo: (charge.payableTo as PayableTo) ?? DEFAULT_PAYABLE_TO[kind],
      priority: CHARGE_PRIORITY[kind] ?? 60,
    });
  }

  return {
    leaseId: lease.id,
    period,
    dueDate: dueDateFor(period, lease.dueDay),
    items,
    subtotalCents: sumBy(items, (i) => i.amountCents),
    ratio,
  };
}

// --- Emision ---------------------------------------------------------------

const LEASE_BILLING_SELECT = {
  id: true,
  orgId: true,
  unitId: true,
  currency: true,
  startDate: true,
  endDate: true,
  moveOutDate: true,
  dueDay: true,
  currentRentCents: true,
  rentIncludesExpensas: true,
  adjustments: {
    where: { status: "APPLIED" },
    select: { effectiveDate: true, previousRentCents: true, newRentCents: true },
  },
  recurringCharges: {
    where: { isActive: true },
    select: {
      kind: true,
      label: true,
      amountMode: true,
      amountCents: true,
      payableTo: true,
      isActive: true,
    },
  },
} as const;

export interface IssueResult {
  invoiceId: string;
  number: string;
  totalCents: Cents;
  itemCount: number;
}

/**
 * Emite la cuota de un contrato para un periodo.
 *
 * Idempotente: si ya existe la cuota de ese periodo la devuelve en vez de
 * duplicarla. Correr el devengo dos veces es un error operativo comun y el
 * sistema tiene que absorberlo sin danar la cuenta corriente del inquilino.
 */
export async function issueInvoice(params: {
  leaseId: string;
  period: Period;
  issueDate?: Date;
}): Promise<IssueResult> {
  const { leaseId, period } = params;

  const lease = await db.lease.findUnique({
    where: { id: leaseId },
    select: LEASE_BILLING_SELECT,
  });
  if (!lease) throw new Error(`No existe el contrato ${leaseId}.`);

  const existing = await db.invoice.findUnique({
    where: {
      leaseId_periodYear_periodMonth: {
        leaseId,
        periodYear: period.year,
        periodMonth: period.month,
      },
    },
    select: { id: true, number: true, totalCents: true, _count: { select: { items: true } } },
  });

  if (existing) {
    return {
      invoiceId: existing.id,
      number: existing.number,
      totalCents: Number(existing.totalCents),
      itemCount: existing._count.items,
    };
  }

  const draft = draftInvoice(lease, period);
  if (draft.items.length === 0) {
    throw new Error(
      `El contrato no tiene conceptos que facturar en ${formatPeriod(period)}.`,
    );
  }

  const issueDate = startOfDayUTC(params.issueDate ?? periodStart(period));

  const invoice = await db.$transaction(async (tx) => {
    const number = await nextNumber(tx, lease.orgId, "INVOICE");

    const created = await tx.invoice.create({
      data: {
        orgId: lease.orgId,
        leaseId: lease.id,
        number,
        periodYear: period.year,
        periodMonth: period.month,
        issueDate,
        dueDate: draft.dueDate,
        currency: lease.currency,
        subtotalCents: BigInt(draft.subtotalCents),
        punitiveCents: BigInt(0),
        totalCents: BigInt(draft.subtotalCents),
        paidCents: BigInt(0),
        status: "ISSUED",
        items: {
          create: draft.items.map((item) => ({
            kind: item.kind,
            label: item.label,
            quantity: 1,
            amountCents: BigInt(item.amountCents),
            payableTo: item.payableTo,
            priority: item.priority,
          })),
        },
      },
      select: { id: true, number: true, totalCents: true },
    });

    // El asiento va en la MISMA transaccion que la cuota: si se guarda una sin
    // el otro, el libro queda mudo sobre un movimiento que si ocurrio.
    await postInvoice(tx, {
      orgId: lease.orgId,
      invoiceId: created.id,
      leaseId: lease.id,
      unitId: lease.unitId,
      number: created.number,
      issueDate,
      items: draft.items,
    });

    return created;
  });

  return {
    invoiceId: invoice.id,
    number: invoice.number,
    totalCents: Number(invoice.totalCents),
    itemCount: draft.items.length,
  };
}

export interface MonthlyRunResult {
  period: Period;
  issued: IssueResult[];
  skipped: { leaseId: string; leaseNumber: string; reason: string }[];
  totalCents: Cents;
}

/**
 * Corrida mensual: emite la cuota de todos los contratos vigentes de la
 * organizacion en un periodo.
 *
 * Un contrato que falla no aborta la corrida: se lo aparta con el motivo y el
 * resto se emite igual. Frenar todo por un contrato mal cargado dejaria a la
 * inmobiliaria sin facturar el mes.
 */
export async function runMonthlyBilling(params: {
  orgId: string;
  period: Period;
}): Promise<MonthlyRunResult> {
  const { orgId, period } = params;

  const monthEnd = periodEnd(period);
  const monthStart = periodStart(period);

  const leases = await db.lease.findMany({
    where: {
      orgId,
      status: { in: ["ACTIVE", "ENDING"] },
      startDate: { lte: monthEnd },
      endDate: { gte: monthStart },
    },
    select: { ...LEASE_BILLING_SELECT, number: true },
    orderBy: { number: "asc" },
  });

  const issued: IssueResult[] = [];
  const skipped: MonthlyRunResult["skipped"] = [];

  for (const lease of leases) {
    try {
      issued.push(await issueInvoice({ leaseId: lease.id, period }));
    } catch (error) {
      skipped.push({
        leaseId: lease.id,
        leaseNumber: lease.number,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return {
    period,
    issued,
    skipped,
    totalCents: sumBy(issued, (i) => i.totalCents),
  };
}

// --- Punitorios ------------------------------------------------------------

export interface PunitiveResult {
  /** Dias de mora efectivos, ya descontada la gracia. */
  daysLate: number;
  /** Saldo impago sobre el que corre el interes. */
  baseCents: Cents;
  punitiveCents: Cents;
}

/**
 * Interes punitorio por mora sobre el saldo impago de una cuota.
 *
 *   punitorio = saldo_impago * tasa_diaria * dias_de_mora
 *
 * Se usa interes simple, no compuesto: es lo que se pacta habitualmente en los
 * contratos locales y lo que un juez convalida sin discusion. Los dias de
 * gracia se descuentan enteros, y el interes corre sobre el SALDO, no sobre el
 * total: si el inquilino pago la mitad, solo debe intereses por la mitad.
 */
export function computePunitive(params: {
  totalCents: Cents;
  paidCents: Cents;
  dueDate: Date;
  graceDays: number;
  dailyRate: number;
  asOf?: Date;
}): PunitiveResult {
  const { totalCents, paidCents, dueDate, graceDays, dailyRate } = params;
  const asOf = startOfDayUTC(params.asOf ?? today());

  const baseCents = Math.max(totalCents - paidCents, 0);
  if (baseCents === 0 || dailyRate <= 0) {
    return { daysLate: 0, baseCents, punitiveCents: 0 };
  }

  const graceEnd = startOfDayUTC(dueDate);
  const elapsed = daysBetween(graceEnd, asOf) - graceDays;
  const daysLate = Math.max(elapsed, 0);

  if (daysLate === 0) return { daysLate: 0, baseCents, punitiveCents: 0 };

  return {
    daysLate,
    baseCents,
    punitiveCents: roundCents(baseCents * dailyRate * daysLate),
  };
}

/**
 * Recalcula el estado y los punitorios de las cuotas de una organizacion.
 *
 * Pensada para correr a diario. Actualiza el campo `punitiveCents` y marca como
 * OVERDUE lo que paso su vencimiento, para que los listados y el tablero no
 * tengan que calcularlo en cada consulta.
 */
export async function refreshOverdueInvoices(params: {
  orgId: string;
  asOf?: Date;
}): Promise<{ updated: number; totalPunitiveCents: Cents }> {
  const asOf = startOfDayUTC(params.asOf ?? today());

  const invoices = await db.invoice.findMany({
    where: {
      orgId: params.orgId,
      status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] },
      dueDate: { lt: asOf },
    },
    select: {
      id: true,
      subtotalCents: true,
      punitiveCents: true,
      paidCents: true,
      dueDate: true,
      status: true,
      lease: { select: { graceDays: true, punitiveRate: true } },
    },
  });

  let updated = 0;
  let totalPunitiveCents = 0;

  for (const invoice of invoices) {
    const result = computePunitive({
      totalCents: Number(invoice.subtotalCents),
      paidCents: Number(invoice.paidCents),
      dueDate: invoice.dueDate,
      graceDays: invoice.lease.graceDays,
      dailyRate: invoice.lease.punitiveRate,
      asOf,
    });

    totalPunitiveCents += result.punitiveCents;

    const newTotal = Number(invoice.subtotalCents) + result.punitiveCents;
    const paid = Number(invoice.paidCents);
    const newStatus =
      paid >= newTotal ? "PAID" : result.daysLate > 0 ? "OVERDUE" : invoice.status;

    if (
      Number(invoice.punitiveCents) !== result.punitiveCents ||
      invoice.status !== newStatus
    ) {
      await db.invoice.update({
        where: { id: invoice.id },
        data: {
          punitiveCents: BigInt(result.punitiveCents),
          totalCents: BigInt(newTotal),
          status: newStatus,
        },
      });
      updated++;
    }
  }

  return { updated, totalPunitiveCents };
}

// --- Consultas -------------------------------------------------------------

/** Saldo pendiente de una cuota. */
export function invoiceBalance(invoice: {
  totalCents: bigint | number;
  paidCents: bigint | number;
}): Cents {
  return Math.max(Number(invoice.totalCents) - Number(invoice.paidCents), 0);
}

/**
 * Periodos que un contrato deberia tener facturados y no tiene.
 * Detecta agujeros en la cuenta corriente antes de que los detecte el inquilino.
 */
export async function findMissingPeriods(leaseId: string): Promise<Period[]> {
  const lease = await db.lease.findUnique({
    where: { id: leaseId },
    select: {
      startDate: true,
      endDate: true,
      moveOutDate: true,
      invoices: { select: { periodYear: true, periodMonth: true } },
    },
  });
  if (!lease) return [];

  const from = periodOf(lease.startDate);
  const lastDate = lease.moveOutDate ?? lease.endDate;
  const rawTo = periodOf(lastDate < today() ? lastDate : today());
  const to = comparePeriods(rawTo, from) < 0 ? from : rawTo;

  const existing = new Set(
    lease.invoices.map((i) => `${i.periodYear}-${i.periodMonth}`),
  );

  const missing: Period[] = [];
  for (let y = from.year; y <= to.year; y++) {
    const startMonth = y === from.year ? from.month : 1;
    const endMonth = y === to.year ? to.month : 12;
    for (let m = startMonth; m <= endMonth; m++) {
      if (!existing.has(`${y}-${m}`)) missing.push({ year: y, month: m });
    }
  }

  return missing;
}
