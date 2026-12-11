import "dotenv/config";
import { PIN_LENGTH, checkPin, formatPin, generatePin, normalizeDigits, normalizeDocument } from "@/backend/auth/pin";
import { compareFloors, composeUnitLabel } from "@/backend/services/rentals/tenants";

/** PIN del portal y como se nombra un departamento (piso + numero). */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nDocumento:");
check("saca puntos y guiones", normalizeDocument("20.123.456"), "20123456");
check("acepta un CUIT con guiones", normalizeDocument("20-12345678-9"), "20123456789");
check("rechaza uno demasiado corto", normalizeDocument("1234"), null);
check("rechaza uno demasiado largo", normalizeDocument("123456789012"), null);
check("rechaza texto", normalizeDocument("no soy un documento"), null);
check("saca espacios del PIN", normalizeDigits("12 34 56"), "123456");

console.log("\nPIN elegido a mano:");
check("acepta uno comun", checkPin("748213"), { ok: true, pin: "748213" });
check("rechaza menos de 6 digitos", checkPin("1234").ok, false);
check("rechaza mas de 6 digitos", checkPin("1234567").ok, false);
check("rechaza todos iguales", checkPin("777777").ok, false);
check("rechaza una secuencia", checkPin("123456").ok, false);
check("rechaza una secuencia al reves", checkPin("654321").ok, false);
check("rechaza 000000", checkPin("000000").ok, false);
check("acepta con espacios tipeados", checkPin("748 213"), { ok: true, pin: "748213" });

console.log("\nPIN generado por el sistema:");
const generated = Array.from({ length: 300 }, () => generatePin());
check("siempre de 6 digitos", generated.every((p) => p.length === PIN_LENGTH), true);
check("siempre numerico", generated.every((p) => /^\d{6}$/.test(p)), true);
check("ninguno es facil de adivinar", generated.every((p) => checkPin(p).ok), true);
// 300 PIN al azar sobre un millon: muchas repeticiones serian senal de que no
// es aleatorio de verdad.
check("no se repiten", new Set(generated).size >= 295, true);
check("se muestra en dos grupos", formatPin("748213"), "748 213");

console.log("\nPiso y departamento:");
check("piso y numero arman el nombre", composeUnitLabel("3", "B"), "3 B");
check("planta baja", composeUnitLabel("PB", "A"), "PB A");
check("una casa sin piso", composeUnitLabel(null, "Casa"), "Casa");
check("un lote sin numero", composeUnitLabel("Lote 12", null), "Lote 12");
check("sin datos queda vacio", composeUnitLabel(null, null), "");
check("ignora espacios de mas", composeUnitLabel(" 3 ", " B "), "3 B");

console.log("\nOrden de los pisos:");
check(
  "subsuelo, PB y despues en numero",
  ["10", "2", "PB", "1", "SS", "3"].sort(compareFloors),
  ["SS", "PB", "1", "2", "3", "10"],
);
check("sin piso va al final", ["2", null, "1"].sort(compareFloors), ["1", "2", null]);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
if (fail > 0) process.exit(1);
