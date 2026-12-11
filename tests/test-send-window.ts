import "dotenv/config";
import { nextAllowedSlot } from "@/backend/services/messaging/automation";

/**
 * La franja de envio de los avisos se mide en hora argentina (UTC-3), no en
 * UTC: una regla "de 9 a 20" no puede mandar un aviso de deuda a las 6.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: Date, expected: string) {
  const ok = actual.toISOString() === expected;
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${expected}, dio ${actual.toISOString()}`}`);
  if (ok) pass++;
  else fail++;
}
const rule = { sendAfterHour: 9, sendBeforeHour: 20, sendOnWeekends: false };

console.log("\nFranja de envio (9 a 20, dias habiles, hora argentina):");
// Viernes 18/09/2026.
check("viernes 10:00 AR sale en el momento", nextAllowedSlot(new Date("2026-09-18T13:00:00Z"), rule), "2026-09-18T13:00:00.000Z");
check("viernes 6:00 AR espera a las 9 AR", nextAllowedSlot(new Date("2026-09-18T09:00:00Z"), rule), "2026-09-18T12:00:00.000Z");
check("viernes 18:50 AR (21:50 UTC) sale en el momento", nextAllowedSlot(new Date("2026-09-18T21:50:00Z"), rule), "2026-09-18T21:50:00.000Z");
check("viernes 21:00 AR pasa al lunes 9 AR", nextAllowedSlot(new Date("2026-09-19T00:00:00Z"), rule), "2026-09-21T12:00:00.000Z");
check("sabado pasa al lunes 9 AR", nextAllowedSlot(new Date("2026-09-19T15:00:00Z"), rule), "2026-09-21T12:00:00.000Z");
check(
  "fin de semana permitido: sabado 10 AR sale",
  nextAllowedSlot(new Date("2026-09-19T13:00:00Z"), { ...rule, sendOnWeekends: true }),
  "2026-09-19T13:00:00.000Z",
);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
