import "dotenv/config";
import { db } from "@/backend/database/db";
import { hit } from "@/backend/auth/rate-limit";

/**
 * Limite de intentos contra la base real: corta en el intento que pasa el
 * limite, informa cuanto esperar, se reinicia al vencer la ventana y aguanta
 * pedidos simultaneos sin dejar pasar de mas.
 */
let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`);
  if (ok) pass++;
  else fail++;
}

async function main() {
  const key = `test:${Date.now()}`;
  console.log("\nLimite de intentos:");
  const results = [];
  for (let i = 0; i < 12; i++) results.push((await hit(key, 10, 900)).allowed);
  check("los primeros 10 pasan", results.slice(0, 10).every(Boolean), true);
  check("el 11 y el 12 no", results.slice(10), [false, false]);
  const blocked = await hit(key, 10, 900);
  check("informa la espera (hasta 15 min)", blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= 900, true);

  // Ventana vencida: se simula corriendo el inicio 16 minutos para atras.
  await db.rateLimit.update({ where: { key }, data: { windowStart: new Date(Date.now() - 16 * 60_000) } });
  check("al vencer la ventana vuelve a pasar", (await hit(key, 10, 900)).allowed, true);

  const burst = `test:burst:${Date.now()}`;
  const parallel = await Promise.all(Array.from({ length: 20 }, () => hit(burst, 5, 900)));
  check("20 pedidos simultaneos: pasan exactamente 5", parallel.filter((r) => r.allowed).length, 5);

  await db.rateLimit.deleteMany({ where: { key: { startsWith: "test:" } } });
  console.log(`\n${pass} pasaron, ${fail} fallaron.`);
  process.exit(fail === 0 ? 0 : 1);
}

void main();
