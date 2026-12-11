import "dotenv/config";
import { formatFrom, isEmailAddress, sendWithResend } from "@/backend/integrations/email";

/**
 * Pruebas del email saliente contra un Resend simulado: que arme bien el
 * pedido, que clasifique bien los errores (reintentar o no) y que no deje
 * pasar direcciones que rompan los encabezados.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

let lastRequest: { url: string; init: RequestInit } | null = null;
function fakeFetch(status: number, body: unknown): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    lastRequest = { url, init };
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}
const failingFetch = (async () => {
  throw new Error("ECONNRESET");
}) as unknown as typeof fetch;

const config = { fromAddress: "avisos@sur.com.ar", fromName: "Inmobiliaria Sur", replyTo: "admin@sur.com.ar" };
const secrets = { apiKey: "re_test" };
const message = { to: "lucia@mail.com", subject: "La cuota esta\r\npor vencer", text: "Hola", idempotencyKey: "msg1" };

async function main() {
  console.log("\nDirecciones:");
  check("email comun", isEmailAddress("lucia@mail.com"), true);
  check("sin dominio", isEmailAddress("lucia@"), false);
  check("con espacio", isEmailAddress("lu cia@mail.com"), false);
  check("dos destinatarios pegados", isEmailAddress("a@b.com,c@d.com"), false);
  check("remitente con nombre", formatFrom("a@b.com", "Sur"), '"Sur" <a@b.com>');
  check("el nombre no rompe el encabezado", formatFrom("a@b.com", 'Sur"\r\nBcc: x@y.com'), '"SurBcc: x@y.com" <a@b.com>');
  check("sin nombre, solo la direccion", formatFrom("a@b.com"), "a@b.com");

  console.log("\nEnvio correcto:");
  const ok = await sendWithResend(config, secrets, message, fakeFetch(200, { id: "re_123" }));
  check("devuelve el id de Resend", ok, { ok: true, providerId: "re_123" });
  const sent = JSON.parse(String(lastRequest!.init.body));
  const headers = lastRequest!.init.headers as Record<string, string>;
  check("va a la API de Resend", lastRequest!.url, "https://api.resend.com/emails");
  check("autentica con la API key", headers.Authorization, "Bearer re_test");
  check("manda la clave de idempotencia", headers["Idempotency-Key"], "msg1");
  check("el asunto sin saltos de linea", sent.subject, "La cuota esta por vencer");
  check("destinatario", sent.to, ["lucia@mail.com"]);
  check("remitente con nombre", sent.from, '"Inmobiliaria Sur" <avisos@sur.com.ar>');
  check("respuestas a", sent.reply_to, "admin@sur.com.ar");

  console.log("\nErrores:");
  const r422 = await sendWithResend(config, secrets, message, fakeFetch(422, { message: "domain not verified" }));
  check("dominio sin verificar: no se reintenta", [r422.ok, r422.retryable], [false, false]);
  check("el error trae el detalle de Resend", r422.error?.includes("domain not verified"), true);
  const r429 = await sendWithResend(config, secrets, message, fakeFetch(429, { message: "rate limit" }));
  check("limite de tasa: se reintenta", r429.retryable, true);
  const r500 = await sendWithResend(config, secrets, message, fakeFetch(503, {}));
  check("Resend caido: se reintenta", r500.retryable, true);
  const net = await sendWithResend(config, secrets, message, failingFetch);
  check("corte de red: se reintenta", [net.ok, net.retryable], [false, true]);
  lastRequest = null;
  const bad = await sendWithResend(config, secrets, { ...message, to: "no-es-un-mail" }, fakeFetch(200, { id: "x" }));
  check("direccion invalida: ni sale a la red", [bad.ok, bad.retryable, lastRequest], [false, false, null]);

  console.log(`\n${pass} pasaron, ${fail} fallaron.`);
  process.exit(fail === 0 ? 0 : 1);
}

void main();
