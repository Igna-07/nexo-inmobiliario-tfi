import { db, lockFor } from "@/backend/database/db";
import { nextNumber } from "@/backend/services/organization/numbering";
import { civilDate, daysBetween, daysInMonth, formatPeriod, today, type Period } from "@/shared/utils/dates";
import { percentOf, sumBy, toBigInt, toCents, type Cents } from "@/shared/utils/money";
import { ConsortiumError } from "@/backend/services/consortium/consortium";

/**
 * SUELDOS DEL PERSONAL DE CONSORCIOS (CCT 589/10, deuda D27)
 *
 * Haberes: basico de la categoria + adicional por antiguedad (anos cumplidos
 * por el monto por ano de la escala) + adicionales fijos + aguinaldo en junio
 * y diciembre. Descuentos: jubilacion, INSSJP (PAMI), obra social y cuota
 * sindical, sobre el total remunerativo.
 *
 * Los montos de la escala los carga el administrador: cambian con cada
 * paritaria. Las contribuciones del empleador salen del F.931 que calcula
 * AFIP y se cargan al emitir el recibo.
 */

export interface PayslipLine {
  label: string;
  kind: "EARNING" | "DEDUCTION";
  cents: Cents;
}

export interface PayslipInput {
  period: Period;
  startDate: Date;
  basicCents: Cents;
  seniorityPerYearCents: Cents;
  extras: readonly { label: string; cents: Cents }[];
  rates: { pension: number; pami: number; health: number; union: number };
  /** Mejor remuneracion mensual del semestre en recibos anteriores (para el SAC). */
  bestPreviousInSemesterCents: Cents;
}

/** Anos cumplidos al ultimo dia del periodo. */
export function seniorityYears(startDate: Date, period: Period): number {
  const end = civilDate(period.year, period.month, daysInMonth(period.year, period.month));
  let years = end.getUTCFullYear() - startDate.getUTCFullYear();
  const anniversaryPassed =
    end.getUTCMonth() > startDate.getUTCMonth() ||
    (end.getUTCMonth() === startDate.getUTCMonth() && end.getUTCDate() >= startDate.getUTCDate());
  if (!anniversaryPassed) years--;
  return Math.max(0, years);
}

export function computePayslip(input: PayslipInput) {
  const years = seniorityYears(input.startDate, input.period);
  const earnings: PayslipLine[] = [
    { label: "Sueldo basico", kind: "EARNING", cents: input.basicCents },
  ];
  if (years > 0 && input.seniorityPerYearCents > 0) {
    earnings.push({
      label: `Antiguedad (${years} ${years === 1 ? "ano" : "anos"})`,
      kind: "EARNING",
      cents: years * input.seniorityPerYearCents,
    });
  }
  for (const e of input.extras) {
    if (e.cents > 0) earnings.push({ label: e.label, kind: "EARNING", cents: e.cents });
  }
  const monthly = sumBy(earnings, (l) => l.cents);

  // Aguinaldo (SAC) en junio y diciembre: la mitad de la mejor remuneracion
  // mensual del semestre, proporcional a los dias trabajados si entro en el
  // semestre (Ley 23.041).
  const { year, month } = input.period;
  if (month === 6 || month === 12) {
    const semesterStart = civilDate(year, month - 5, 1);
    const semesterEnd = civilDate(year, month, daysInMonth(year, month));
    const totalDays = daysBetween(semesterStart, semesterEnd) + 1;
    const from = input.startDate > semesterStart ? input.startDate : semesterStart;
    const worked = Math.max(0, daysBetween(from, semesterEnd) + 1);
    const best = Math.max(monthly, input.bestPreviousInSemesterCents);
    const sac = Math.round((best / 2) * (worked / totalDays));
    if (sac > 0) {
      earnings.push({
        label: worked < totalDays ? "SAC (proporcional)" : "SAC (aguinaldo)",
        kind: "EARNING",
        cents: sac,
      });
    }
  }

  const gross = sumBy(earnings, (l) => l.cents);
  const deductions: PayslipLine[] = [
    { label: `Jubilacion (${input.rates.pension * 100}%)`, kind: "DEDUCTION", cents: percentOf(gross, input.rates.pension) },
    { label: `Ley 19.032 INSSJP (${input.rates.pami * 100}%)`, kind: "DEDUCTION", cents: percentOf(gross, input.rates.pami) },
    { label: `Obra social (${input.rates.health * 100}%)`, kind: "DEDUCTION", cents: percentOf(gross, input.rates.health) },
    { label: `Cuota sindical SUTERH (${input.rates.union * 100}%)`, kind: "DEDUCTION", cents: percentOf(gross, input.rates.union) },
  ].filter((l) => l.cents > 0) as PayslipLine[];
  const totalDeductions = sumBy(deductions, (l) => l.cents);

  return {
    lines: [...earnings, ...deductions],
    monthlyCents: monthly,
    grossCents: gross,
    deductionsCents: totalDeductions,
    netCents: gross - totalDeductions,
  };
}

// --- Base de datos -----------------------------------------------------------

const parseExtras = (raw: string | null) =>
  raw ? (JSON.parse(raw) as { label: string; cents: number }[]) : [];

/** Mejor remuneracion mensual (sin SAC) en los recibos emitidos del semestre. */
async function bestInSemester(employeeId: string, period: Period) {
  const firstMonth = period.month <= 6 ? 1 : 7;
  const slips = await db.consortiumPayslip.findMany({
    where: {
      employeeId,
      status: "ISSUED",
      periodYear: period.year,
      periodMonth: { gte: firstMonth, lt: period.month },
    },
    select: { lines: true },
  });
  return Math.max(
    0,
    ...slips.map((s) =>
      sumBy(
        (JSON.parse(s.lines) as PayslipLine[]).filter((l) => l.kind === "EARNING" && !l.label.startsWith("SAC")),
        (l) => l.cents,
      ),
    ),
  );
}

export async function previewPayslip(orgId: string, employeeId: string, period: Period) {
  const employee = await db.consortiumEmployee.findFirst({ where: { id: employeeId, orgId } });
  if (!employee) return null;
  const computed = computePayslip({
    period,
    startDate: employee.startDate,
    basicCents: toCents(employee.basicCents),
    seniorityPerYearCents: toCents(employee.seniorityPerYearCents),
    extras: parseExtras(employee.extras),
    rates: {
      pension: employee.pensionRate,
      pami: employee.pamiRate,
      health: employee.healthRate,
      union: employee.unionRate,
    },
    bestPreviousInSemesterCents: await bestInSemester(employee.id, period),
  });
  return { employee, computed };
}

/**
 * Emite el recibo y genera los dos gastos del rubro 1 en el consorcio: el
 * neto que cobra el empleado y lo que se paga con el F.931 (aportes retenidos
 * mas contribuciones del empleador). Entre los dos suman el costo total.
 */
export async function issuePayslip(
  orgId: string,
  input: { employeeId: string; period: Period; employerChargesCents: Cents; payDate?: Date },
) {
  if (input.employerChargesCents < 0) throw new ConsortiumError("Las contribuciones no pueden ser negativas.");
  const preview = await previewPayslip(orgId, input.employeeId, input.period);
  if (!preview) throw new ConsortiumError("No existe el empleado.");
  const { employee, computed } = preview;

  const period = formatPeriod(input.period);
  const date = input.payDate ?? today();
  return db.$transaction(async (tx) => {
    // Serializado por empleado y mes: un doble envio no emite dos recibos ni
    // carga dos veces el sueldo como gasto del consorcio.
    await lockFor(tx, `payslip:${employee.id}:${input.period.year}-${input.period.month}`);
    const already = await tx.consortiumPayslip.findFirst({
      where: {
        employeeId: employee.id,
        status: "ISSUED",
        periodYear: input.period.year,
        periodMonth: input.period.month,
      },
      select: { number: true },
    });
    if (already) throw new ConsortiumError(`Ese mes ya tiene el recibo ${already.number}. Anulalo para rehacerlo.`);

    const number = await nextNumber(tx, orgId, "CONSORTIUM_PAYSLIP");
    const expense = (description: string, cents: Cents, vendorName: string) =>
      tx.consortiumExpense.create({
        data: {
          orgId,
          consortiumId: employee.consortiumId,
          category: "PAYROLL",
          kind: "ORDINARY",
          description,
          vendorName,
          invoiceNumber: number,
          date,
          amountCents: toBigInt(cents),
        },
        select: { id: true },
      });

    const net = await expense(
      `Sueldo ${period} · ${employee.category}`,
      computed.netCents,
      `${employee.fullName} (CUIL ${employee.cuil})`,
    );
    const charges = await expense(
      `Aportes y contribuciones F.931 ${period} · ${employee.fullName}`,
      computed.deductionsCents + input.employerChargesCents,
      "AFIP / SUTERH",
    );

    return tx.consortiumPayslip.create({
      data: {
        orgId,
        consortiumId: employee.consortiumId,
        employeeId: employee.id,
        number,
        periodYear: input.period.year,
        periodMonth: input.period.month,
        issueDate: date,
        lines: JSON.stringify(computed.lines),
        grossCents: toBigInt(computed.grossCents),
        deductionsCents: toBigInt(computed.deductionsCents),
        netCents: toBigInt(computed.netCents),
        employerChargesCents: toBigInt(input.employerChargesCents),
        netExpenseId: net.id,
        chargesExpenseId: charges.id,
      },
      select: { id: true, number: true },
    });
  });
}

/**
 * Anula un recibo mientras sus gastos no se hayan liquidado en expensas: uno
 * ya repartido entre los propietarios se corrige anulando esa liquidacion.
 */
export async function voidPayslip(orgId: string, payslipId: string) {
  const slip = await db.consortiumPayslip.findFirst({
    where: { id: payslipId, orgId, status: "ISSUED" },
    select: { id: true, netExpenseId: true, chargesExpenseId: true },
  });
  if (!slip) throw new ConsortiumError("No existe el recibo o ya esta anulado.");
  const ids = [slip.netExpenseId, slip.chargesExpenseId].filter((x): x is string => !!x);
  const sealed = await db.consortiumExpense.count({ where: { id: { in: ids }, liquidationId: { not: null } } });
  if (sealed > 0) {
    throw new ConsortiumError("El sueldo ya se liquido en expensas: anula primero esa liquidacion.");
  }
  await db.$transaction([
    db.consortiumExpense.deleteMany({ where: { id: { in: ids }, liquidationId: null } }),
    db.consortiumPayslip.update({ where: { id: slip.id }, data: { status: "VOID" } }),
  ]);
}
