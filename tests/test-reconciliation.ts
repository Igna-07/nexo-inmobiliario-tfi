import "dotenv/config";
import { civilDate } from "@/shared/utils/dates";
import { matchStatement, parseStatement } from "@/backend/services/finance/reconciliation";

/** Pruebas del emparejamiento del extracto bancario con los recibos. */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nLectura del extracto:");
const csv = [
  "Fecha;Descripcion;Importe",
  "01/09/2026;TRANSF. REC-000101 MEDINA;350.000,00",
  "02/09/2026;COMISION MANTENIMIENTO;-1.500,00",
  "03/09/2026;TRANSFERENCIA;350.000,00",
  "xx;roto;abc",
].join("\n");
const parsed = parseStatement(csv);
check("lee solo los creditos", parsed.lines.length, 2);
check("importe con coma decimal", parsed.lines[0]?.amountCents, 35_000_000);
check("fecha dd/mm/aaaa", parsed.lines[0]?.date.toISOString().slice(0, 10), "2026-09-01");
check("informa la fila ilegible con el numero de Excel", parsed.errors, ["Fila 5: fecha o importe ilegible."]);

console.log("\nEmparejamiento:");
const pay = (id: string, day: number, amount: number, receipt: string) => ({
  id,
  paymentDate: civilDate(2026, 9, day),
  amountCents: amount,
  reference: null,
  receiptNumber: receipt,
});
const result = matchStatement(parsed.lines, [
  pay("a", 3, 35_000_000, "REC-000102"),
  pay("b", 1, 35_000_000, "REC-000101"),
  pay("c", 1, 99_000, "REC-000103"),
]);
check(
  "dos acreditaciones del mismo importe van a recibos distintos",
  result.matches.map((m) => m.payment.id).sort(),
  ["a", "b"],
);
check(
  "gana el recibo que nombra la descripcion del banco",
  result.matches.find((m) => m.line.description.includes("REC-000101"))?.payment.id,
  "b",
);
check("un recibo sin acreditacion queda pendiente", result.unmatchedPayments.map((p) => p.id), ["c"]);

const far = matchStatement(parsed.lines.slice(0, 1), [pay("d", 20, 35_000_000, "REC-9")]);
check("fuera de la tolerancia de fechas no empareja", far.matches.length, 0);
check("y la acreditacion queda sin recibo", far.unmatchedLines.length, 1);

const off = matchStatement(parsed.lines.slice(0, 1), [pay("e", 1, 35_000_001, "REC-9")]);
check("un centavo de diferencia no empareja", off.matches.length, 0);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
