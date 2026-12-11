import { db } from "@/backend/database/db";
import { nextNumber } from "@/backend/services/organization/numbering";
import { addPeriods, dueDateFor, formatDate, formatPeriod, today, type Period } from "@/shared/utils/dates";
import {
  atLeastZero,
  distribute,
  formatMoney,
  percentOf,
  sumBy,
  toBigInt,
  toCents,
  type Cents,
} from "@/shared/utils/money";

/**
 * CONSORCIOS: liquidacion mensual de expensas.
 *
 * Una liquidacion hace tres cosas a la vez, y las tres quedan congeladas al
 * emitirla porque es el documento que se entrega a los propietarios:
 *
 *   1. REPARTE los gastos abiertos entre las unidades por coeficiente
 *      (ordinarias, extraordinarias y el aporte al fondo de reserva).
 *   2. COBRA intereses por mora sobre la deuda vencida de cada unidad.
 *   3. RINDE LA CAJA: saldo anterior + cobranzas - gastos = saldo final.
 *
 * Cada gasto y cada cobro entra en UNA sola liquidacion: al emitir se sellan
 * con su `liquidationId`, y anular la liquidacion los libera para la proxima.
 */

// --- Calculo puro ------------------------------------------------------------

export interface LiquidationUnitInput {
  id: string;
  coefficientPct: number;
  /** Saldo de la unidad antes de liquidar (deuda positiva, a favor negativa). */
  previousBalanceCents: Cents;
  /** Parte del saldo que ya vencio: solo esa genera interes. */
  overdueCents: Cents;
  /** Intereses cobrados y todavia impagos: no generan interes (sin anatocismo). */
  unpaidInterestCents: Cents;
}

export interface LiquidationExpenseInput {
  kind: string;
  amountCents: Cents;
  paidFromReserve: boolean;
}

export interface ComputedCharge {
  unitId: string;
  previousBalanceCents: Cents;
  interestCents: Cents;
  ordinaryCents: Cents;
  extraordinaryCents: Cents;
  reserveCents: Cents;
  chargeCents: Cents;
}

export interface ComputedLiquidation {
  ordinaryCents: Cents;
  extraordinaryCents: Cents;
  reserveCents: Cents;
  reserveUsedCents: Cents;
  interestCents: Cents;
  charges: ComputedCharge[];
}

/**
 * Calcula el reparto. No toca la base: es la parte que se prueba a mano.
 *
 * El coeficiente se pasa a enteros (diezmilesimos de punto) antes de repartir
 * para que 3,45% sea exactamente 34500 y no 3,4499999. `distribute` garantiza
 * que la suma de las partes sea exactamente el total: ningun centavo huerfano.
 *
 * Los gastos pagados con el fondo de reserva no se reparten: ya estaban
 * cobrados (en aportes anteriores al fondo), solo bajan su saldo.
 */
export function computeLiquidation(input: {
  units: readonly LiquidationUnitInput[];
  expenses: readonly LiquidationExpenseInput[];
  reserveRate: number;
  lateInterestRate: number;
}): ComputedLiquidation {
  const prorated = input.expenses.filter((e) => !e.paidFromReserve);
  const ordinaryCents = sumBy(prorated.filter((e) => e.kind === "ORDINARY"), (e) => e.amountCents);
  const extraordinaryCents = sumBy(
    prorated.filter((e) => e.kind === "EXTRAORDINARY"),
    (e) => e.amountCents,
  );
  const reserveUsedCents = sumBy(
    input.expenses.filter((e) => e.paidFromReserve),
    (e) => e.amountCents,
  );
  const reserveCents = percentOf(ordinaryCents, input.reserveRate);

  const weights = input.units.map((u) => Math.round(u.coefficientPct * 10_000));
  const ordinary = distribute(ordinaryCents, weights);
  const extraordinary = distribute(extraordinaryCents, weights);
  const reserve = distribute(reserveCents, weights);

  const charges = input.units.map((u, i) => {
    // Interes simple sobre el capital vencido: la deuda vencida menos los
    // intereses que todavia debe. Cobrar interes sobre interes (anatocismo) no
    // se admite sin pacto expreso (art. 770 del Codigo Civil y Comercial).
    const base = atLeastZero(u.overdueCents - atLeastZero(u.unpaidInterestCents));
    const interestCents = percentOf(base, input.lateInterestRate);
    const chargeCents = interestCents + ordinary[i]! + extraordinary[i]! + reserve[i]!;
    return {
      unitId: u.id,
      previousBalanceCents: u.previousBalanceCents,
      interestCents,
      ordinaryCents: ordinary[i]!,
      extraordinaryCents: extraordinary[i]!,
      reserveCents: reserve[i]!,
      chargeCents,
    };
  });

  return {
    ordinaryCents,
    extraordinaryCents,
    reserveCents,
    reserveUsedCents,
    interestCents: sumBy(charges, (c) => c.interestCents),
    charges,
  };
}

/** Los coeficientes de un consorcio tienen que sumar 100 (con tolerancia de redondeo). */
export function coefficientsAreComplete(coefficients: readonly number[]): boolean {
  const total = coefficients.reduce((a, c) => a + Math.round(c * 10_000), 0);
  return Math.abs(total - 100 * 10_000) <= 100; // 0,01 punto
}

/**
 * Estado de cuenta de una unidad a partir de sus movimientos.
 *
 * Los cobros se imputan primero a intereses y despues a capital (art. 903 del
 * Codigo Civil y Comercial). Con esa regla, los intereses impagos son
 * simplemente lo cobrado en intereses menos lo pagado, sin tabla de
 * imputaciones.
 */
export function unitStatement(input: {
  openingBalanceCents: Cents;
  charges: readonly { chargeCents: Cents; interestCents: Cents; dueDate: Date }[];
  paidCents: Cents;
  asOf: Date;
}) {
  const charged = sumBy(input.charges, (c) => c.chargeCents);
  const balanceCents = input.openingBalanceCents + charged - input.paidCents;
  const notYetDue = sumBy(
    input.charges.filter((c) => c.dueDate.getTime() >= input.asOf.getTime()),
    (c) => c.chargeCents,
  );
  const interestCharged = sumBy(input.charges, (c) => c.interestCents);
  return {
    balanceCents,
    overdueCents: atLeastZero(balanceCents - notYetDue),
    unpaidInterestCents: atLeastZero(interestCharged - input.paidCents),
  };
}

// --- Lecturas ----------------------------------------------------------------

/** Unidades del consorcio con su estado de cuenta a una fecha. */
export async function getUnitBalances(consortiumId: string, asOf: Date = today()) {
  const units = await db.consortiumUnit.findMany({
    where: { consortiumId },
    orderBy: { label: "asc" },
    select: {
      id: true,
      label: true,
      coefficientPct: true,
      openingBalanceCents: true,
      owner: { select: { id: true, displayName: true, email: true, phone: true } },
      charges: {
        where: { liquidation: { status: "ISSUED" } },
        select: {
          chargeCents: true,
          interestCents: true,
          liquidation: { select: { dueDate: true } },
        },
      },
      payments: { where: { voidedAt: null }, select: { amountCents: true } },
    },
  });

  return units.map((u) => {
    const paidCents = sumBy(u.payments, (p) => toCents(p.amountCents));
    const statement = unitStatement({
      openingBalanceCents: toCents(u.openingBalanceCents),
      charges: u.charges.map((c) => ({
        chargeCents: toCents(c.chargeCents),
        interestCents: toCents(c.interestCents),
        dueDate: c.liquidation.dueDate,
      })),
      paidCents,
      asOf,
    });
    return {
      id: u.id,
      label: u.label,
      coefficientPct: u.coefficientPct,
      owner: u.owner,
      paidCents,
      ...statement,
    };
  });
}

/**
 * La ultima liquidacion emitida (la que da los saldos de arranque de la
 * siguiente). Exportada: la usan tambien el listado y la ficha de consorcio
 * para mostrar la caja y el fondo de reserva actuales sin repetir la consulta.
 */
export async function lastIssued(consortiumId: string) {
  return db.consortiumLiquidation.findFirst({
    where: { consortiumId, status: "ISSUED" },
    orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
  });
}

/** Periodo que corresponde liquidar: el siguiente al ultimo emitido, o el mes pasado. */
export async function nextPeriod(consortiumId: string): Promise<Period> {
  const last = await lastIssued(consortiumId);
  if (last) return addPeriods({ year: last.periodYear, month: last.periodMonth }, 1);
  const t = today();
  return addPeriods({ year: t.getUTCFullYear(), month: t.getUTCMonth() + 1 }, -1);
}

/**
 * Vista previa de la liquidacion de un periodo: lo mismo que se emitiria, sin
 * escribir nada. La pantalla la muestra antes del boton de emitir.
 */
export async function previewLiquidation(orgId: string, consortiumId: string, period: Period) {
  const consortium = await db.consortium.findFirst({ where: { id: consortiumId, orgId } });
  if (!consortium) return null;

  const issueDate = today();
  const [units, expenses, payments, last] = await Promise.all([
    getUnitBalances(consortiumId, issueDate),
    db.consortiumExpense.findMany({
      where: { consortiumId, liquidationId: null },
      orderBy: [{ category: "asc" }, { date: "asc" }],
    }),
    db.consortiumPayment.findMany({
      where: { consortiumId, liquidationId: null, voidedAt: null },
      select: { id: true, amountCents: true },
    }),
    lastIssued(consortiumId),
  ]);

  const computed = computeLiquidation({
    units: units.map((u) => ({
      id: u.id,
      coefficientPct: u.coefficientPct,
      previousBalanceCents: u.balanceCents,
      overdueCents: u.overdueCents,
      unpaidInterestCents: u.unpaidInterestCents,
    })),
    expenses: expenses.map((e) => ({
      kind: e.kind,
      amountCents: toCents(e.amountCents),
      paidFromReserve: e.paidFromReserve,
    })),
    reserveRate: consortium.reserveRate,
    lateInterestRate: consortium.lateInterestRate,
  });

  const cashOpeningCents = toCents(last?.cashClosingCents ?? consortium.openingCashCents);
  const cashInCents = sumBy(payments, (p) => toCents(p.amountCents));
  const cashOutCents = sumBy(expenses, (e) => toCents(e.amountCents));
  const reserveOpeningCents = toCents(last?.reserveClosingCents ?? consortium.openingReserveCents);

  const alreadyIssued = await db.consortiumLiquidation.findFirst({
    where: { consortiumId, status: "ISSUED", periodYear: period.year, periodMonth: period.month },
    select: { number: true },
  });

  const problems: string[] = [];
  if (units.length === 0) problems.push("El consorcio no tiene unidades funcionales.");
  else if (!coefficientsAreComplete(units.map((u) => u.coefficientPct))) {
    const total = units.reduce((a, u) => a + u.coefficientPct, 0);
    problems.push(
      `Los coeficientes suman ${total.toFixed(4).replace(".", ",")}% y tienen que sumar 100%.`,
    );
  }
  if (expenses.length === 0) problems.push("No hay gastos cargados para liquidar.");
  if (alreadyIssued) {
    problems.push(`Ese periodo ya tiene la liquidacion ${alreadyIssued.number}. Anulala para rehacerla.`);
  }

  return {
    consortium,
    period,
    issueDate,
    dueDate: dueDateFor(addPeriods(period, 1), consortium.dueDay),
    units,
    expenses,
    paymentIds: payments.map((p) => p.id),
    computed,
    cash: {
      openingCents: cashOpeningCents,
      inCents: cashInCents,
      outCents: cashOutCents,
      closingCents: cashOpeningCents + cashInCents - cashOutCents,
    },
    reserve: {
      openingCents: reserveOpeningCents,
      contributionCents: computed.reserveCents,
      usedCents: computed.reserveUsedCents,
      closingCents: reserveOpeningCents + computed.reserveCents - computed.reserveUsedCents,
    },
    problems,
  };
}

// --- Escrituras --------------------------------------------------------------

export class ConsortiumError extends Error {}

/**
 * Emite la liquidacion de un periodo.
 *
 * Todo en una transaccion: si otro operador cargo o sello un gasto mientras
 * tanto, el conteo de filas selladas no coincide y se aborta en vez de emitir
 * una liquidacion con totales que no corresponden a sus gastos.
 */
export async function issueLiquidation(orgId: string, consortiumId: string, period: Period) {
  const preview = await previewLiquidation(orgId, consortiumId, period);
  if (!preview) throw new ConsortiumError("No existe el consorcio.");
  if (preview.problems.length > 0) throw new ConsortiumError(preview.problems[0]);

  const { computed, cash, reserve } = preview;
  const expenseIds = preview.expenses.map((e) => e.id);

  return db.$transaction(async (tx) => {
    const number = await nextNumber(tx, orgId, "CONSORTIUM_LIQUIDATION");
    const liquidation = await tx.consortiumLiquidation.create({
      data: {
        orgId,
        consortiumId,
        number,
        periodYear: period.year,
        periodMonth: period.month,
        issueDate: preview.issueDate,
        dueDate: preview.dueDate,
        ordinaryCents: toBigInt(computed.ordinaryCents),
        extraordinaryCents: toBigInt(computed.extraordinaryCents),
        reserveCents: toBigInt(computed.reserveCents),
        interestCents: toBigInt(computed.interestCents),
        cashOpeningCents: toBigInt(cash.openingCents),
        cashInCents: toBigInt(cash.inCents),
        cashOutCents: toBigInt(cash.outCents),
        cashClosingCents: toBigInt(cash.closingCents),
        reserveOpeningCents: toBigInt(reserve.openingCents),
        reserveUsedCents: toBigInt(reserve.usedCents),
        reserveClosingCents: toBigInt(reserve.closingCents),
      },
      select: { id: true, number: true },
    });

    const sealedExpenses = await tx.consortiumExpense.updateMany({
      where: { id: { in: expenseIds }, liquidationId: null },
      data: { liquidationId: liquidation.id },
    });
    const sealedPayments = await tx.consortiumPayment.updateMany({
      where: { id: { in: preview.paymentIds }, liquidationId: null, voidedAt: null },
      data: { liquidationId: liquidation.id },
    });
    if (sealedExpenses.count !== expenseIds.length || sealedPayments.count !== preview.paymentIds.length) {
      throw new ConsortiumError("Los gastos o cobros cambiaron mientras se emitia. Volve a intentarlo.");
    }

    await tx.consortiumCharge.createMany({
      data: computed.charges.map((c) => ({
        liquidationId: liquidation.id,
        unitId: c.unitId,
        previousBalanceCents: toBigInt(c.previousBalanceCents),
        interestCents: toBigInt(c.interestCents),
        ordinaryCents: toBigInt(c.ordinaryCents),
        extraordinaryCents: toBigInt(c.extraordinaryCents),
        reserveCents: toBigInt(c.reserveCents),
        chargeCents: toBigInt(c.chargeCents),
      })),
    });

    return liquidation;
  });
}

/**
 * Anula una liquidacion. Solo la ultima emitida: la siguiente arranco con sus
 * saldos de caja y de fondo, y anular una del medio los dejaria inconsistentes.
 * Sus gastos y cobros vuelven a quedar abiertos para la proxima.
 */
export async function voidLiquidation(orgId: string, liquidationId: string) {
  const liquidation = await db.consortiumLiquidation.findFirst({
    where: { id: liquidationId, orgId, status: "ISSUED" },
    select: { id: true, consortiumId: true },
  });
  if (!liquidation) throw new ConsortiumError("No existe la liquidacion o ya esta anulada.");

  const last = await lastIssued(liquidation.consortiumId);
  if (last?.id !== liquidation.id) {
    throw new ConsortiumError("Solo se puede anular la ultima liquidacion emitida.");
  }

  await db.$transaction([
    db.consortiumCharge.deleteMany({ where: { liquidationId } }),
    db.consortiumExpense.updateMany({ where: { liquidationId }, data: { liquidationId: null } }),
    db.consortiumPayment.updateMany({ where: { liquidationId }, data: { liquidationId: null } }),
    db.consortiumLiquidation.update({
      where: { id: liquidationId },
      data: { status: "VOID", voidedAt: new Date() },
    }),
  ]);
}

/** Registra un cobro de expensas. */
export async function registerPayment(
  orgId: string,
  input: { unitId: string; date: Date; amountCents: Cents; method: string; reference?: string | null },
) {
  if (input.amountCents <= 0) throw new ConsortiumError("El importe tiene que ser mayor a cero.");
  const unit = await db.consortiumUnit.findFirst({
    where: { id: input.unitId, orgId },
    select: { id: true, consortiumId: true },
  });
  if (!unit) throw new ConsortiumError("No existe la unidad.");

  return db.$transaction(async (tx) => {
    const number = await nextNumber(tx, orgId, "CONSORTIUM_PAYMENT");
    return tx.consortiumPayment.create({
      data: {
        orgId,
        consortiumId: unit.consortiumId,
        unitId: unit.id,
        number,
        date: input.date,
        amountCents: toBigInt(input.amountCents),
        method: input.method,
        reference: input.reference || null,
      },
      select: { id: true, number: true },
    });
  });
}

/**
 * Anula un cobro. Solo si todavia no se rindio: uno que ya figura en una
 * liquidacion entregada se corrige anulando esa liquidacion primero.
 */
export async function voidPayment(orgId: string, paymentId: string) {
  const updated = await db.consortiumPayment.updateMany({
    where: { id: paymentId, orgId, liquidationId: null, voidedAt: null },
    data: { voidedAt: new Date() },
  });
  if (updated.count === 0) {
    throw new ConsortiumError(
      "No se puede anular: el cobro ya figura en una liquidacion emitida (o no existe).",
    );
  }
}

// --- Portal del propietario --------------------------------------------------

/**
 * Expensas de un propietario: sus unidades en consorcios administrados, con el
 * saldo de cada una y lo que le toco en las ultimas liquidaciones.
 */
export async function getOwnerExpensas(orgId: string, contactId: string) {
  const units = await db.consortiumUnit.findMany({
    where: { orgId, ownerId: contactId },
    orderBy: { label: "asc" },
    select: {
      id: true,
      label: true,
      coefficientPct: true,
      consortium: { select: { id: true, name: true, addressLine: true, bankCbu: true, bankAlias: true } },
    },
  });
  if (units.length === 0) return [];

  const byConsortium = new Map<string, Awaited<ReturnType<typeof getUnitBalances>>>();
  for (const consortiumId of new Set(units.map((u) => u.consortium.id))) {
    byConsortium.set(consortiumId, await getUnitBalances(consortiumId));
  }

  const charges = await db.consortiumCharge.findMany({
    where: { unitId: { in: units.map((u) => u.id) }, liquidation: { status: "ISSUED" } },
    orderBy: [{ liquidation: { periodYear: "desc" } }, { liquidation: { periodMonth: "desc" } }],
    select: {
      unitId: true,
      previousBalanceCents: true,
      chargeCents: true,
      liquidation: {
        select: { id: true, number: true, periodYear: true, periodMonth: true, dueDate: true },
      },
    },
  });

  return units.map((u) => {
    const balance = byConsortium.get(u.consortium.id)!.find((b) => b.id === u.id)!;
    return {
      ...u,
      balanceCents: balance.balanceCents,
      overdueCents: balance.overdueCents,
      liquidations: charges
        .filter((c) => c.unitId === u.id)
        .slice(0, 12)
        .map((c) => ({
          ...c.liquidation,
          monthCents: toCents(c.chargeCents),
          totalCents: toCents(c.previousBalanceCents) + toCents(c.chargeCents),
        })),
    };
  });
}

/**
 * Un propietario puede ver una liquidacion de expensas si tiene una unidad en
 * ese consorcio. Ve el documento completo, con el prorrateo de todas las
 * unidades: la liquidacion es un documento comun a todos los copropietarios.
 */
export async function ownerSeesLiquidation(
  orgId: string,
  contactId: string,
  liquidationId: string,
): Promise<boolean> {
  const charge = await db.consortiumCharge.findFirst({
    where: { liquidationId, unit: { orgId, ownerId: contactId } },
    select: { id: true },
  });
  return charge !== null;
}

// --- Envio por email ---------------------------------------------------------

/**
 * Encola un email por unidad con lo que le toca pagar de una liquidacion.
 *
 * Va por la cola de salida y no directo: con cuarenta unidades, un corte a
 * mitad de camino no deja a la mitad sin aviso (el despachador reintenta), y
 * la clave de deduplicacion hace que apretar "Enviar" dos veces no mande dos
 * emails a nadie.
 */
export async function queueLiquidationEmails(orgId: string, liquidationId: string, portalUrl: string) {
  const liquidation = await db.consortiumLiquidation.findFirst({
    where: { id: liquidationId, orgId, status: "ISSUED" },
    include: {
      consortium: { select: { name: true, bankCbu: true, bankAlias: true } },
      charges: {
        include: {
          unit: { select: { id: true, label: true, owner: { select: { id: true, displayName: true, email: true } } } },
        },
      },
    },
  });
  if (!liquidation) throw new ConsortiumError("No existe la liquidacion o esta anulada.");

  const period = formatPeriod({ year: liquidation.periodYear, month: liquidation.periodMonth });
  const { consortium } = liquidation;
  const account = [
    consortium.bankAlias ? `alias ${consortium.bankAlias}` : null,
    consortium.bankCbu ? `CBU ${consortium.bankCbu}` : null,
  ]
    .filter(Boolean)
    .join(", ");

  const withEmail = liquidation.charges.filter((c) => c.unit.owner?.email);
  const now = new Date();
  const created = await db.outboundMessage.createMany({
    data: withEmail.map((c) => {
      const owner = c.unit.owner!;
      const total = toCents(c.previousBalanceCents) + toCents(c.chargeCents);
      const body =
        `Hola ${owner.displayName.split(",")[1]?.trim() || owner.displayName}.\n\n` +
        `Ya esta la liquidacion de expensas de ${period} de ${consortium.name}, unidad ${c.unit.label}.\n\n` +
        `Saldo anterior: ${formatMoney(toCents(c.previousBalanceCents))}\n` +
        `Expensas del mes: ${formatMoney(toCents(c.chargeCents))}\n` +
        `Total a pagar: ${formatMoney(total)}\n` +
        `Vence el ${formatDate(liquidation.dueDate)}.\n\n` +
        (account ? `Transferi a la cuenta del consorcio: ${account}.\n` : "") +
        `El detalle completo, con todos los gastos, esta en el portal: ${portalUrl}\n`;
      return {
        orgId,
        channel: "EMAIL",
        toAddress: owner.email!,
        contactId: owner.id,
        variables: JSON.stringify({ asunto: `Expensas ${period} · ${consortium.name} · ${c.unit.label}` }),
        body,
        dedupeKey: `EXPENSAS:${liquidation.id}:${c.unit.id}`,
        scheduledFor: now,
      };
    }),
    skipDuplicates: true,
  });

  return {
    queued: created.count,
    alreadySent: withEmail.length - created.count,
    withoutEmail: liquidation.charges.length - withEmail.length,
  };
}
