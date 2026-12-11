import "dotenv/config";
import { buildIcs, icsText } from "@/backend/services/sales/calendar";

/** El .ics tiene que abrir en Google Calendar: texto escapado y lineas cortas. */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${expected}, dio ${actual}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nFormato iCalendar:");
check("escapa comas, punto y coma y saltos", icsText("Visita; 3 amb, balcon\nllevar llaves"), String.raw`Visita\; 3 amb\, balcon\nllevar llaves`);
const ics = buildIcs(
  "Agenda",
  [{ uid: "a1", start: new Date("2026-09-20T13:00:00Z"), minutes: 60, summary: "Visita · " + "ñ".repeat(80) }],
  new Date("2026-09-19T00:00:00Z"),
);
check("fin de linea CRLF", ics.includes("\r\n") && !/[^\r]\n/.test(ics), true);
check("ninguna linea pasa de 75 octetos", ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75), true);
check("hora en UTC", ics.includes("DTSTART:20260920T130000Z"), true);
check("duracion de una hora", ics.includes("DTEND:20260920T140000Z"), true);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
