import "dotenv/config";
import { scoreRisk } from "@/backend/services/rentals/risk";

/** Pruebas de la regla de riesgo de morosidad (sin base: es una funcion pura). */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nRiesgo de morosidad:");
const level = (i: Parameters<typeof scoreRisk>[0]) => scoreRisk(i).level;

check("siempre puntual: bajo", level({ dueInvoices: 12, lateInvoices: 0, avgDaysLate: 0, oldestOverdueDays: 0 }), "LOW");
check("contrato nuevo sin cuotas vencidas: bajo", level({ dueInvoices: 0, lateInvoices: 0, avgDaysLate: 0, oldestOverdueDays: 0 }), "LOW");
check("un atraso chico en el ano: bajo", level({ dueInvoices: 12, lateInvoices: 1, avgDaysLate: 3, oldestOverdueDays: 0 }), "LOW");
check("la mitad tarde: medio", level({ dueInvoices: 12, lateInvoices: 6, avgDaysLate: 5, oldestOverdueDays: 0 }), "MEDIUM");
check("deuda vencida de 90 dias: alto", level({ dueInvoices: 12, lateInvoices: 3, avgDaysLate: 40, oldestOverdueDays: 90 }), "HIGH");
check("todas tarde y con atraso largo: alto", level({ dueInvoices: 6, lateInvoices: 6, avgDaysLate: 20, oldestOverdueDays: 0 }), "HIGH");
check("el puntaje nunca pasa de 100", scoreRisk({ dueInvoices: 1, lateInvoices: 1, avgDaysLate: 99, oldestOverdueDays: 400 }).score <= 100, true);
check(
  "explica cada punto",
  scoreRisk({ dueInvoices: 12, lateInvoices: 4, avgDaysLate: 12, oldestOverdueDays: 20 }).reasons.length,
  3,
);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
