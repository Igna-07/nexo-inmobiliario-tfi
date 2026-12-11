// El modulo de liquidaciones arrastra el cliente de base, que exige
// DATABASE_URL al cargarse. Esta prueba no consulta nada: solo necesita que el
// import no explote.
import "dotenv/config";
import { pickCurrency } from "@/backend/services/finance/settlements";
import { sumBy } from "@/shared/utils/money";

/**
 * Pruebas de la liquidacion por moneda.
 *
 * Nacen de un defecto real: `OwnerSettlement.currency` no se escribia nunca
 * (quedaba el default ARS del esquema) y la vista previa sumaba las
 * imputaciones sin filtrar por moneda. Un propietario con una unidad en pesos y
 * otra en dolares recibia un bruto que era ARS + USD: un numero que no existe
 * en ninguna moneda y que se le iba a transferir a una persona real.
 *
 * Todo pura logica: no toca la base.
 */
let pass = 0;
let fail = 0;

function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(
    `  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`,
  );
  if (ok) pass++;
  else fail++;
}

function main() {
  console.log("\nEleccion de la moneda a rendir:");

  check(
    "una sola moneda: se rinde y no queda nada afuera",
    pickCurrency(["ARS", "ARS"], undefined, "ARS"),
    { currency: "ARS", otherCurrencies: [] },
  );

  check(
    "pesos y dolares: arranca por ARS y deja USD para otra liquidacion",
    pickCurrency(["USD", "ARS", "USD"], undefined, "ARS"),
    { currency: "ARS", otherCurrencies: ["USD"] },
  );

  check(
    "si el llamador pide USD, se rinde USD y ARS queda pendiente",
    pickCurrency(["ARS", "USD"], "USD", "ARS"),
    { currency: "USD", otherCurrencies: ["ARS"] },
  );

  check(
    "sin cobranzas se usa la moneda de la organizacion",
    pickCurrency([], undefined, "USD"),
    { currency: "USD", otherCurrencies: [] },
  );

  check(
    "tres monedas: se rinden de a una, nunca juntas",
    pickCurrency(["USD", "EUR", "ARS"], undefined, "ARS"),
    { currency: "ARS", otherCurrencies: ["EUR", "USD"] },
  );

  console.log("\nAgrupacion de las cobranzas:");

  // Mismo criterio que previewSettlement: filtrar por la moneda del contrato
  // ANTES de sumar.
  const allocations = [
    { currency: "ARS", cents: 400_000_00 },
    { currency: "ARS", cents: 150_000_00 },
    { currency: "USD", cents: 1_200_00 },
  ];

  const first = pickCurrency(
    allocations.map((a) => a.currency),
    undefined,
    "ARS",
  );
  const grossOf = (currency: string) =>
    sumBy(
      allocations.filter((a) => a.currency === currency),
      (a) => a.cents,
    );

  check("el bruto en pesos solo toma los cobros en pesos", grossOf(first.currency), 550_000_00);
  check("el bruto en dolares es el cobro en dolares", grossOf("USD"), 1_200_00);

  // El defecto: 550.000 ARS + 1.200 USD = 551.200 "de nada".
  const mixed = sumBy(allocations, (a) => a.cents);
  check(
    "ninguna liquidacion lleva el total mezclado",
    [grossOf("ARS"), grossOf("USD")].includes(mixed),
    false,
  );

  // La plata no se pierde en el camino: lo que se rinde por moneda, sumado
  // moneda por moneda, es todo lo cobrado.
  check(
    "entre todas las monedas se rinde todo lo cobrado",
    grossOf(first.currency) + sumBy(first.otherCurrencies, (c) => grossOf(c)),
    mixed,
  );

  console.log(`\n${pass} pasaron, ${fail} fallaron.`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
