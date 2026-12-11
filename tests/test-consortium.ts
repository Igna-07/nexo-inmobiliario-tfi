import "dotenv/config";
import {
  coefficientsAreComplete,
  computeLiquidation,
  unitStatement,
} from "@/backend/services/consortium/consortium";
import { civilDate } from "@/shared/utils/dates";

/**
 * Pruebas de la liquidacion de expensas: reparto exacto por coeficiente,
 * fondo de reserva, intereses sin anatocismo y estado de cuenta por unidad.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}
const unit = (id: string, coefficientPct: number, extra: Partial<{ prev: number; overdue: number; interest: number }> = {}) => ({
  id,
  coefficientPct,
  previousBalanceCents: extra.prev ?? 0,
  overdueCents: extra.overdue ?? 0,
  unpaidInterestCents: extra.interest ?? 0,
});

console.log("\nReparto por coeficiente:");
{
  // Tres unidades de 33,33 / 33,33 / 33,34 y $100.000,01 de gastos.
  const r = computeLiquidation({
    units: [unit("a", 33.33), unit("b", 33.33), unit("c", 33.34)],
    expenses: [{ kind: "ORDINARY", amountCents: 10_000_001, paidFromReserve: false }],
    reserveRate: 0,
    lateInterestRate: 0,
  });
  check("la suma de las partes es exactamente el gasto", r.charges.reduce((a, c) => a + c.ordinaryCents, 0), 10_000_001);
  check("la unidad de 33,34% paga un poco mas", r.charges[2]!.ordinaryCents > r.charges[0]!.ordinaryCents, true);
}
{
  const r = computeLiquidation({
    units: [unit("a", 60), unit("b", 40)],
    expenses: [
      { kind: "ORDINARY", amountCents: 100_000_00, paidFromReserve: false },
      { kind: "EXTRAORDINARY", amountCents: 50_000_00, paidFromReserve: false },
      { kind: "ORDINARY", amountCents: 30_000_00, paidFromReserve: true },
    ],
    reserveRate: 0.05,
    lateInterestRate: 0.03,
  });
  check("ordinarias sin lo pagado con el fondo", r.ordinaryCents, 100_000_00);
  check("extraordinarias aparte", r.extraordinaryCents, 50_000_00);
  check("fondo de reserva: 5% de las ordinarias", r.reserveCents, 5_000_00);
  check("lo pagado con el fondo no se reparte, baja el fondo", r.reserveUsedCents, 30_000_00);
  check("unidad de 60%: ordinarias", r.charges[0]!.ordinaryCents, 60_000_00);
  check("unidad de 60%: extraordinarias", r.charges[0]!.extraordinaryCents, 30_000_00);
  check("unidad de 60%: fondo", r.charges[0]!.reserveCents, 3_000_00);
  check("unidad de 60%: total del mes", r.charges[0]!.chargeCents, 93_000_00);
  check("sin deuda no hay interes", r.interestCents, 0);
}

console.log("\nIntereses por mora:");
{
  const r = computeLiquidation({
    units: [
      unit("debe", 50, { prev: 100_000_00, overdue: 100_000_00 }),
      unit("debe-con-interes", 25, { prev: 103_000_00, overdue: 103_000_00, interest: 3_000_00 }),
      unit("no-vencido", 15, { prev: 80_000_00, overdue: 0 }),
      unit("a-favor", 10, { prev: -5_000_00, overdue: 0 }),
    ],
    expenses: [{ kind: "ORDINARY", amountCents: 0, paidFromReserve: false }],
    reserveRate: 0,
    lateInterestRate: 0.03,
  });
  check("3% sobre la deuda vencida", r.charges[0]!.interestCents, 3_000_00);
  check("sin interes sobre interes (anatocismo)", r.charges[1]!.interestCents, 3_000_00);
  check("lo que no vencio no genera interes", r.charges[2]!.interestCents, 0);
  check("saldo a favor no genera interes", r.charges[3]!.interestCents, 0);
  check("el saldo anterior queda como foto", r.charges[0]!.previousBalanceCents, 100_000_00);
}

console.log("\nCoeficientes:");
check("suman 100", coefficientsAreComplete([33.33, 33.33, 33.34]), true);
check("suman 99,9: incompletos", coefficientsAreComplete([33.3, 33.3, 33.3]), false);
check("tolera el redondeo de 0,005", coefficientsAreComplete([50.004, 49.999]), true);

console.log("\nEstado de cuenta de una unidad:");
{
  const asOf = civilDate(2026, 9, 1);
  const s = unitStatement({
    openingBalanceCents: 10_000_00,
    charges: [
      { chargeCents: 50_000_00, interestCents: 0, dueDate: civilDate(2026, 8, 10) },
      { chargeCents: 51_500_00, interestCents: 1_500_00, dueDate: civilDate(2026, 9, 10) },
    ],
    paidCents: 20_000_00,
    asOf,
  });
  check("saldo = inicial + cargos - pagos", s.balanceCents, 91_500_00);
  check("vencido = saldo - lo que todavia no vence", s.overdueCents, 40_000_00);
  check("los pagos cancelan primero los intereses", s.unpaidInterestCents, 0);
  const s2 = unitStatement({
    openingBalanceCents: 0,
    charges: [{ chargeCents: 3_000_00, interestCents: 3_000_00, dueDate: civilDate(2026, 8, 10) }],
    paidCents: 1_000_00,
    asOf,
  });
  check("interes impago = intereses - pagos", s2.unpaidInterestCents, 2_000_00);
}

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
