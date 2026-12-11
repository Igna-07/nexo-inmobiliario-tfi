import "dotenv/config";
import {
  activityDeleteBlock,
  fromArgDateTimeLocal,
  toArgDateTimeLocal,
} from "@/backend/services/sales/agenda";
import { canEditRequest, requestEditBlock } from "@/backend/services/properties/maintenance";
import { parseMemberProfile } from "@/shared/validation/member";

/**
 * Correccion de lo ya cargado: que se puede editar, en que estado, y cuando se
 * rechaza. Todo logica pura, sin tocar la base.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nAgenda: que actividad se puede eliminar:");
check("una pendiente se elimina", activityDeleteBlock({ doneAt: null }), null);
check(
  "una hecha es historia: se rechaza",
  activityDeleteBlock({ doneAt: new Date("2026-03-10T12:00:00Z") }) !== null,
  true,
);
check(
  "el rechazo explica el camino (Deshacer)",
  (activityDeleteBlock({ doneAt: new Date() }) ?? "").includes("Deshacer"),
  true,
);

console.log("\nAgenda: reprogramar (hora de Argentina, UTC-3 sin horario de verano):");
check(
  "las 14:30 de Argentina son las 17:30 UTC",
  fromArgDateTimeLocal("2026-03-10T14:30")?.toISOString(),
  "2026-03-10T17:30:00.000Z",
);
check(
  "ida y vuelta: el formulario muestra lo mismo que se cargo",
  toArgDateTimeLocal(fromArgDateTimeLocal("2026-03-10T14:30")!),
  "2026-03-10T14:30",
);
check(
  "antes de las 3 AM la vuelta cae el dia anterior en UTC, no se corre un dia",
  toArgDateTimeLocal(fromArgDateTimeLocal("2026-03-10T01:15")!),
  "2026-03-10T01:15",
);
check("una fecha sin hora no sirve", fromArgDateTimeLocal("2026-03-10"), null);
check(
  "postergar un dia mantiene la hora",
  toArgDateTimeLocal(
    new Date(fromArgDateTimeLocal("2026-03-10T14:30")!.getTime() + 86_400_000),
  ),
  "2026-03-11T14:30",
);

console.log("\nMantenimiento: en que estado se corrige un reclamo:");
check("abierto se edita", canEditRequest("OPEN"), true);
check("en curso se edita", canEditRequest("IN_PROGRESS"), true);
check("en espera se edita", canEditRequest("ON_HOLD"), true);
check("resuelto no se edita", canEditRequest("RESOLVED"), false);
check("cerrado no se edita", canEditRequest("CLOSED"), false);
check("cancelado no se edita", canEditRequest("CANCELLED"), false);

console.log("\nMantenimiento: re-apuntar un reclamo a otra unidad:");
check(
  "abierto y sin liquidar: se guarda",
  requestEditBlock({ status: "OPEN", changingUnit: true, settledOrderCount: 0 }),
  null,
);
check(
  "sin cambiar de unidad, lo liquidado no estorba",
  requestEditBlock({ status: "ASSIGNED", changingUnit: false, settledOrderCount: 3 }),
  null,
);
check(
  "con una orden ya liquidada no se cambia de unidad",
  (requestEditBlock({ status: "OPEN", changingUnit: true, settledOrderCount: 1 }) ?? "").includes(
    "liquidacion",
  ),
  true,
);
check(
  "cerrado se rechaza antes de mirar la unidad",
  (requestEditBlock({ status: "CLOSED", changingUnit: false, settledOrderCount: 0 }) ?? "").includes(
    "cerrado",
  ),
  true,
);

console.log("\nEquipo: nombre y email de un miembro:");
check("se limpia el nombre y el email baja a minusculas", parseMemberProfile({ fullName: "  Ana Diaz ", email: " Ana.Diaz@Sur.COM.ar " }), {
  fullName: "Ana Diaz",
  email: "ana.diaz@sur.com.ar",
});
check("sin nombre no se guarda", parseMemberProfile({ fullName: " ", email: "ana@sur.com" }), {
  error: "Falta el nombre.",
});
check("un email sin arroba no se guarda", parseMemberProfile({ fullName: "Ana Diaz", email: "ana.sur.com" }), {
  error: "El email no es valido.",
});
check(
  "un email con espacios no se guarda",
  parseMemberProfile({ fullName: "Ana Diaz", email: "an a@sur.com" }),
  { error: "El email no es valido." },
);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
