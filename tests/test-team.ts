import "dotenv/config";
import { dealShares, teamCommission } from "@/backend/services/organization/team";

/** Comision interna: captador y closer cobran su parte; el resto es de la agencia. */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nComision del equipo:");
// Venta de USD 200.000 con 3% por punta: USD 12.000 de honorarios.
check("10% captador, 20% closer, 70% agencia", teamCommission(12_000_00, 0.1, 0.2), {
  captorCents: 1_200_00,
  closerCents: 2_400_00,
  agencyCents: 8_400_00,
});
check("las tres partes suman los honorarios", Object.values(teamCommission(10_000_01, 0.15, 0.25)).reduce((a, b) => a + b, 0), 10_000_01);
check("sin porcentajes todo queda en la agencia", teamCommission(5_000_00, 0, 0).agencyCents, 5_000_00);
check("si se pasan del 100% la agencia queda en cero, nunca negativa", teamCommission(10_000_00, 0.7, 0.6), { captorCents: 7_000_00, closerCents: 3_000_00, agencyCents: 0 });
check("un porcentaje negativo no descuenta", teamCommission(5_000_00, -0.1, 0).captorCents, 0);

console.log("\nPorcentajes de cada operacion:");
const org = { defaultCaptorSharePct: 0.1, defaultCloserSharePct: 0.2 };
check("sin porcentajes propios usa los de la inmobiliaria", dealShares({ captorSharePct: null, closerSharePct: null }, org), { captorPct: 0.1, closerPct: 0.2 });
check("los propios mandan", dealShares({ captorSharePct: 0.05, closerSharePct: 0.3 }, org), { captorPct: 0.05, closerPct: 0.3 });
check("un 0 propio es 0, no el default", dealShares({ captorSharePct: 0, closerSharePct: null }, org).captorPct, 0);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
