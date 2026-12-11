import "dotenv/config";
import { responseTimes, type TimedMessage } from "@/backend/services/messaging/inbox";
import { canWriteChat } from "@/shared/domain/automation-enums";
import { parseWebhook } from "@/backend/integrations/whatsapp";
import { formatChatStamp, formatClock, formatWait, startOfTodayAR } from "@/shared/utils/dates";

/** Bandeja de WhatsApp: quien puede escribir y cuanto tarda cada uno en responder. */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

console.log("\nPermisos:");
const agent = { userId: "a1", role: "AGENT" };
check("un vendedor escribe en una sin dueño", canWriteChat(agent, null), true);
check("un vendedor escribe en la suya", canWriteChat(agent, "a1"), true);
check("un vendedor no escribe en la de otro", canWriteChat(agent, "a2"), false);
check("un gerente escribe en cualquiera", canWriteChat({ userId: "m", role: "MANAGER" }, "a2"), true);
check("el dueño (admin) escribe en cualquiera", canWriteChat({ userId: "x", role: "ADMIN" }, "a2"), true);
check("el contable solo mira", canWriteChat({ userId: "c", role: "ACCOUNTANT" }, null), false);

console.log("\nTiempo de respuesta:");
const t = (min: number) => new Date(Date.UTC(2026, 8, 19, 13, 0) + min * 60_000);
const msg = (conversationId: string, role: string, min: number, userId: string | null = null): TimedMessage => ({
  conversationId,
  role,
  userId,
  createdAt: t(min),
});
const times = responseTimes(
  [
    msg("c1", "USER", 0),
    msg("c1", "USER", 2), // el reloj sigue desde el primero sin respuesta
    msg("c1", "ASSISTANT", 2), // el bot no para el reloj
    msg("c1", "AGENT", 5, "a1"),
    msg("c1", "AGENT", 6, "a1"), // segundo mensaje seguido: no es otra respuesta
    msg("c2", "USER", 10),
    msg("c2", "AGENT", 30, "a2"),
    msg("c1", "USER", 40),
    msg("c1", "AGENT", 41, "a1"),
  ],
  t(-60),
);
check("a1 respondio dos veces: 5 y 1 minutos", times.get("a1"), [5 * 60_000, 60_000]);
check("a2 tardo 20 minutos", times.get("a2"), [20 * 60_000]);
check("respuestas anteriores al corte no cuentan", responseTimes([msg("c", "USER", 0), msg("c", "AGENT", 3, "a1")], t(4)).size, 0);

console.log("\nHora argentina:");
// 02:30 UTC del 19 = 23:30 del 18 en Argentina.
const late = new Date(Date.UTC(2026, 8, 19, 2, 30));
check("la hora se muestra en Argentina", formatClock(late), "23:30");
check("el dia arranca a las 03:00 UTC", startOfTodayAR(new Date(Date.UTC(2026, 8, 19, 12))).toISOString(), "2026-09-19T03:00:00.000Z");
check("a las 23:30 argentinas sigue siendo hoy", formatChatStamp(late, new Date(Date.UTC(2026, 8, 19, 2, 45))), "23:30");
check("el dia anterior es Ayer", formatChatStamp(late, new Date(Date.UTC(2026, 8, 19, 15))), "Ayer");
check("espera en minutos", formatWait(t(0), t(12)), "12 min");
check("espera en horas", formatWait(t(0), t(185)), "3 h");

console.log("\nMensajes que no son texto:");
const hook = (m: Record<string, unknown>) =>
  parseWebhook({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "p" }, messages: [{ id: "x", from: "549", ...m }] } }] }] })
    .messages.map((x) => x.text);
check("un audio se ve en la bandeja", hook({ type: "audio" }), ["[Mensaje de voz: todavia no se escucha desde el panel]"]);
check("una foto con epigrafe", hook({ type: "image", image: { caption: "el living" } }), ["[Foto]: el living"]);
check("un documento con nombre", hook({ type: "document", document: { filename: "recibo.pdf" } }), ["[Documento recibo.pdf]"]);
check("el texto entra tal cual", hook({ type: "text", text: { body: "hola" } }), ["hola"]);
check("un tipo desconocido se ignora", hook({ type: "reaction" }), []);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
if (fail > 0) process.exit(1);
