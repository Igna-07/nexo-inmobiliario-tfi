import "dotenv/config";
import { civilDate } from "@/shared/utils/dates";
import {
  classifyLeaseEndings,
  isLiveLease,
  unitStatusAfterLeaseEnd,
  unitStatusError,
} from "@/backend/services/rentals/leases";

/**
 * Ciclo de vida contrato <-> unidad: las reglas puras, sin tocar la base.
 *
 * Es la logica que decide si una unidad puede quedar disponible u ocupada, si
 * hay que liberarla cuando termina un contrato, y que contratos cierra la
 * corrida diaria. Cada caso de aca fue un bug real.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nContratos que ocupan la unidad:");
check("un borrador ya reserva la unidad", isLiveLease("DRAFT"), true);
check("vigente ocupa", isLiveLease("ACTIVE"), true);
check("por vencer ocupa", isLiveLease("ENDING"), true);
check("rescindido no ocupa", isLiveLease("TERMINATED"), false);
check("finalizado no ocupa", isLiveLease("ENDED"), false);
check("renovado no ocupa", isLiveLease("RENEWED"), false);

console.log("\nEstado de la unidad elegido a mano:");
check(
  "disponible con contrato vigente se rechaza",
  unitStatusError("AVAILABLE", true, "CTR-0007") !== null,
  true,
);
check("el mensaje nombra el contrato", unitStatusError("AVAILABLE", true, "CTR-0007")?.includes("CTR-0007"), true);
check("disponible sin contrato esta bien", unitStatusError("AVAILABLE", false), null);
check("ocupada sin contrato se rechaza", unitStatusError("OCCUPIED", false) !== null, true);
check("ocupada con contrato esta bien", unitStatusError("OCCUPIED", true, "CTR-0007"), null);
// Un departamento alquilado que se inundo esta en refaccion de verdad.
check("en refaccion se permite con contrato", unitStatusError("MAINTENANCE", true, "CTR-0007"), null);
check("en refaccion se permite sin contrato", unitStatusError("MAINTENANCE", false), null);
check("inactiva se permite con contrato", unitStatusError("INACTIVE", true, "CTR-0007"), null);
check("inactiva se permite sin contrato", unitStatusError("INACTIVE", false), null);
check("reservada no se bloquea", unitStatusError("RESERVED", false), null);

console.log("\nQue pasa con la unidad cuando termina el contrato:");
check("ocupada sin otro contrato vuelve a disponible", unitStatusAfterLeaseEnd("OCCUPIED", false), "AVAILABLE");
check("con la renovacion ya cargada sigue ocupada", unitStatusAfterLeaseEnd("OCCUPIED", true), null);
check("en refaccion no se publica", unitStatusAfterLeaseEnd("MAINTENANCE", false), null);
check("inactiva no se publica", unitStatusAfterLeaseEnd("INACTIVE", false), null);
check("una reserva comercial no se pisa", unitStatusAfterLeaseEnd("RESERVED", false), null);
check("ya disponible: no hay nada que escribir", unitStatusAfterLeaseEnd("AVAILABLE", false), null);

console.log("\nContratos que cierra o avisa la corrida del dia:");
const hoy = civilDate(2026, 12, 2);
const contratos = [
  { id: "vencido", status: "ACTIVE", endDate: civilDate(2026, 11, 30) },
  { id: "vence-hoy", status: "ACTIVE", endDate: hoy },
  { id: "vence-en-30", status: "ACTIVE", endDate: civilDate(2027, 1, 1) },
  { id: "vence-en-61", status: "ACTIVE", endDate: civilDate(2027, 2, 1) },
  { id: "ya-avisado", status: "ENDING", endDate: civilDate(2027, 1, 1) },
  { id: "avisado-y-vencido", status: "ENDING", endDate: civilDate(2026, 10, 15) },
  { id: "borrador-viejo", status: "DRAFT", endDate: civilDate(2026, 1, 1) },
  { id: "rescindido", status: "TERMINATED", endDate: civilDate(2026, 1, 1) },
  { id: "ya-finalizado", status: "ENDED", endDate: civilDate(2026, 1, 1) },
];

const r = classifyLeaseEndings(contratos, hoy);
check("finaliza los vencidos, ACTIVE y ENDING", r.toEnd, ["vencido", "avisado-y-vencido"]);
check("avisa los que vencen dentro de 60 dias", r.toEnding, ["vence-hoy", "vence-en-30"]);
// El ultimo dia del contrato todavia es un dia de contrato: no se cierra hoy.
check("el que vence hoy no se finaliza", r.toEnd.includes("vence-hoy"), false);
check("un borrador no vence", r.toEnd.includes("borrador-viejo"), false);
check("un rescindido no se vuelve a tocar", r.toEnd.includes("rescindido"), false);
check("al que ya esta ENDING no se le repite el aviso", r.toEnding.includes("ya-avisado"), false);

// Idempotencia: la segunda corrida del mismo dia no cambia nada. Se simula
// aplicando lo que decidio la primera.
const despues = contratos.map((l) =>
  r.toEnd.includes(l.id)
    ? { ...l, status: "ENDED" }
    : r.toEnding.includes(l.id)
      ? { ...l, status: "ENDING" }
      : l,
);
check("correr dos veces el mismo dia no cierra nada mas", classifyLeaseEndings(despues, hoy), {
  toEnd: [],
  toEnding: [],
});

// Al dia siguiente el que vencia hoy si se cierra, aunque ya quedo en ENDING.
const manana = civilDate(2026, 12, 3);
check(
  "al dia siguiente se cierra el que vencia ayer",
  classifyLeaseEndings(despues, manana).toEnd,
  ["vence-hoy"],
);

check("el horizonte de aviso es configurable", classifyLeaseEndings(contratos, hoy, 90).toEnding, [
  "vence-hoy",
  "vence-en-30",
  "vence-en-61",
]);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
