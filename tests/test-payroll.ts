import "dotenv/config";
import { computePayslip, seniorityYears } from "@/backend/services/consortium/payroll";
import { civilDate } from "@/shared/utils/dates";

/**
 * Sueldos CCT 589/10: antiguedad por anos cumplidos, aguinaldo en junio y
 * diciembre (proporcional si entro en el semestre) y descuentos sobre el total.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}
const rates = { pension: 0.11, pami: 0.03, health: 0.03, union: 0.02 };
const base = {
  startDate: civilDate(2020, 3, 15),
  basicCents: 1_000_000_00,
  seniorityPerYearCents: 10_000_00,
  extras: [{ label: "Retiro de residuos", cents: 50_000_00 }],
  rates,
  bestPreviousInSemesterCents: 0,
};

console.log("\nAntiguedad:");
check("aniversario cumplido en el mes", seniorityYears(civilDate(2020, 3, 15), { year: 2026, month: 3 }), 6);
check("aniversario todavia no cumplido", seniorityYears(civilDate(2020, 3, 15), { year: 2026, month: 2 }), 5);
check("recien ingresado", seniorityYears(civilDate(2026, 8, 1), { year: 2026, month: 9 }), 0);

console.log("\nRecibo de un mes comun (septiembre):");
{
  const r = computePayslip({ ...base, period: { year: 2026, month: 9 } });
  check("bruto = basico + 6 anos + residuos", r.grossCents, 1_000_000_00 + 60_000_00 + 50_000_00);
  check("descuentos 19% del bruto", r.deductionsCents, Math.round(1_110_000_00 * 0.19));
  check("neto = bruto - descuentos", r.netCents, r.grossCents - r.deductionsCents);
  check("sin aguinaldo fuera de junio y diciembre", r.lines.some((l) => l.label.startsWith("SAC")), false);
}

console.log("\nAguinaldo:");
{
  const r = computePayslip({ ...base, period: { year: 2026, month: 12 }, bestPreviousInSemesterCents: 1_200_000_00 });
  const sac = r.lines.find((l) => l.label.startsWith("SAC"));
  check("diciembre: mitad de la mejor remuneracion del semestre", sac?.cents, 600_000_00);
  check("el SAC tiene aportes", r.deductionsCents, Math.round((1_110_000_00 + 600_000_00) * 0.19));
}
{
  // Entro el 1 de abril: trabajo 91 de los 181 dias del primer semestre de 2026.
  const r = computePayslip({ ...base, startDate: civilDate(2026, 4, 1), period: { year: 2026, month: 6 } });
  const sac = r.lines.find((l) => l.label.startsWith("SAC"));
  check("proporcional a los dias trabajados", sac?.cents, Math.round((1_050_000_00 / 2) * (91 / 181)));
  check("se aclara que es proporcional", sac?.label, "SAC (proporcional)");
}

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
