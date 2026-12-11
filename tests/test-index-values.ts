import "dotenv/config";
import {
  duplicateMessage,
  indexStaleState,
  parseIndexValue,
  parseIndexValueDraft,
} from "@/shared/validation/index-value";
import { addDays, civilDate } from "@/shared/utils/dates";

/**
 * Carga manual de valores de indices.
 *
 * Un valor de indice es el divisor de un ajuste de alquiler: si entra mal
 * parseado, el aumento que se le factura al inquilino sale mal. Todo lo que se
 * prueba aca es puro, sin base: el parseo, la validacion y el atraso de la serie.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nParseo del valor (no es plata: es un coeficiente, no centavos):");
check("1.234,56 es mil doscientos treinta y cuatro con 56", parseIndexValue("1.234,56"), 1234.56);
check("la coma manda como decimal", parseIndexValue("2,8451"), 2.8451);
check("un punto con 3 digitos es separador de miles", parseIndexValue("1.234"), 1234);
check("un punto con 1 o 2 digitos es decimal", parseIndexValue("1.23"), 1.23);
check("un punto con 4 digitos es decimal", parseIndexValue("2.8451"), 2.8451);
check("varios puntos son todos miles", parseIndexValue("1.234.567,89"), 1234567.89);
check("se ignoran espacios y simbolos", parseIndexValue("  $ 7000,5 "), 7000.5);
check("cero no es un valor de indice", parseIndexValue("0"), null);
check("un negativo se rechaza, no se le saca el signo", parseIndexValue("-5"), null);
check("texto vacio", parseIndexValue(""), null);
check("texto que no es numero", parseIndexValue("mañana lo cargo"), null);
check("un valor absurdo se corta", parseIndexValue("99999999999"), null);
check("se redondea a 6 decimales", parseIndexValue("1,1234567"), 1.123457);

console.log("\nValidacion de la carga completa:");
const hoy = civilDate(2026, 12, 2);
const ok1 = parseIndexValueDraft({ kind: "IPC", date: "2026-11-01", value: "8.541,23" }, hoy);
check("IPC del 1/11 por 8.541,23", "draft" in ok1 ? ok1.draft : ok1, {
  kind: "IPC",
  date: civilDate(2026, 11, 1),
  value: 8541.23,
});
check("la fecha queda a medianoche UTC", "draft" in ok1 ? ok1.draft.date.toISOString() : null, "2026-11-01T00:00:00.000Z");
check(
  "el porcentaje fijo no es una serie",
  "error" in parseIndexValueDraft({ kind: "FIXED_PCT", date: "2026-11-01", value: "10" }, hoy),
  true,
);
check(
  "sin ajuste tampoco",
  "error" in parseIndexValueDraft({ kind: "NONE", date: "2026-11-01", value: "10" }, hoy),
  true,
);
check(
  "un indice inventado se rechaza",
  "error" in parseIndexValueDraft({ kind: "DOLAR", date: "2026-11-01", value: "10" }, hoy),
  true,
);
check(
  "sin fecha no se carga",
  "error" in parseIndexValueDraft({ kind: "IPC", date: "", value: "10" }, hoy),
  true,
);
const futuro = parseIndexValueDraft({ kind: "IPC", date: "2026-12-03", value: "10" }, hoy);
check(
  "una fecha futura se rechaza: nadie la publico todavia",
  "error" in futuro && futuro.error.includes("futura"),
  true,
);
check(
  "hoy si se puede cargar",
  "draft" in parseIndexValueDraft({ kind: "ICL", date: "2026-12-02", value: "10" }, hoy),
  true,
);
check(
  "un valor que no es numero se rechaza",
  "error" in parseIndexValueDraft({ kind: "IPC", date: "2026-11-01", value: "" }, hoy),
  true,
);

console.log("\nDuplicado (clave pais + indice + fecha):");
check(
  "el mensaje dice el valor que ya hay y como corregirlo",
  duplicateMessage("IPC", civilDate(2026, 11, 1), 8541.23).includes("01/11/2026"),
  true,
);
check(
  "y ofrece sobrescribir",
  duplicateMessage("IPC", civilDate(2026, 11, 1), 8541.23).includes("sobrescribir"),
  true,
);

console.log("\nAtraso de la serie (una serie atrasada congela los ajustes):");
check("sin un solo valor cargado", indexStaleState("IPC", null, hoy), {
  tone: "neutral",
  label: "sin valores",
  detail:
    "No hay ningun valor de IPC cargado: los contratos ajustados por IPC no se pueden ajustar hasta que cargues uno.",
});
check("ICL de hoy esta al dia", indexStaleState("ICL", hoy, hoy).tone, "ok");
check("ICL de un fin de semana sigue al dia", indexStaleState("ICL", addDays(hoy, -2), hoy).tone, "ok");
check("ICL de hace 4 dias avisa", indexStaleState("ICL", addDays(hoy, -4), hoy), {
  tone: "warn",
  label: "ultimo valor hace 4 dias",
  detail:
    "El ultimo valor de ICL es del 28/11/2026. Los ajustes que se calculen ahora van a usar ese valor, no el de hoy.",
});
check("ICL de hace 40 dias es grave", indexStaleState("ICL", addDays(hoy, -40), hoy).tone, "danger");
// El INDEC publica el IPC de un mes a mediados del siguiente: 40 dias de
// atraso es lo normal en una serie mensual, no una alarma.
check("IPC de hace 40 dias es normal", indexStaleState("IPC", addDays(hoy, -40), hoy).tone, "ok");
check("IPC de hace 60 dias avisa", indexStaleState("IPC", addDays(hoy, -60), hoy).tone, "warn");
check("IPC de hace 90 dias es grave", indexStaleState("IPC", addDays(hoy, -90), hoy).tone, "danger");
check("un valor con fecha futura no da dias negativos", indexStaleState("ICL", addDays(hoy, 3), hoy).tone, "ok");

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
