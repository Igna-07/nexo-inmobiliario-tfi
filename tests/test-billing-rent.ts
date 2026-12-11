import "dotenv/config";
import { rentForPeriod } from "@/backend/services/finance/billing";
import { civilDate } from "@/shared/utils/dates";

/**
 * Cada cuota se factura con el alquiler que regia en su periodo, no con el de
 * hoy: facturar un mes atrasado no puede cobrar ajustes que todavia no regian.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${expected}, dio ${actual}`}`);
  if (ok) pass++;
  else fail++;
}
const adj = (y: number, m: number, from: number, to: number) => ({
  effectiveDate: civilDate(y, m, 1),
  previousRentCents: BigInt(from),
  newRentCents: BigInt(to),
});
// Contrato de agosto 2025 con ajustes trimestrales; hoy paga 1.117.900.
const lease = {
  currentRentCents: BigInt(1_117_900_00),
  adjustments: [
    adj(2026, 2, 903_963_00, 958_884_00),
    adj(2025, 11, 850_000_00, 903_963_00),
    adj(2026, 8, 1_025_939_00, 1_117_900_00),
    adj(2026, 5, 958_884_00, 1_025_939_00),
  ],
};

console.log("\nAlquiler de cada periodo:");
check("antes del primer ajuste: el alquiler original", rentForPeriod(lease, { year: 2025, month: 8 }), 850_000_00);
check("el mes del ajuste ya lo incluye", rentForPeriod(lease, { year: 2025, month: 11 }), 903_963_00);
check("entre ajustes: el ultimo vigente", rentForPeriod(lease, { year: 2026, month: 4 }), 958_884_00);
check("el mes actual: el de hoy", rentForPeriod(lease, { year: 2026, month: 9 }), 1_117_900_00);
check("sin ajustes: el alquiler actual", rentForPeriod({ currentRentCents: BigInt(500_00), adjustments: [] }, { year: 2026, month: 1 }), 500_00);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
