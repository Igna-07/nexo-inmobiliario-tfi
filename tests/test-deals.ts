import "dotenv/config";
import { dealFees, isValidDealTransition, sumFeesByCurrency } from "@/backend/services/sales/deals";
import { DEAL_STATUSES, type DealStatus } from "@/shared/domain/enums";

/**
 * Pruebas puras del modulo de operaciones: no tocan la base.
 *
 * Cubren lo que no se puede permitir que falle en silencio: el calculo de
 * honorarios (y que nunca se sumen monedas distintas) y la tabla de
 * transiciones de estado (que no se salte un paso ni resucite una caida).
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

console.log("\nHonorarios:");

// $100.000 al 3% comprador + 3% vendedor = $3.000 + $3.000.
check("ambas puntas", dealFees(10_000_000, 0.03, 0.03), {
  buyerFeeCents: 300_000,
  sellerFeeCents: 300_000,
  totalFeeCents: 600_000,
});
check("solo vendedor", dealFees(10_000_000, null, 0.05), {
  buyerFeeCents: 0,
  sellerFeeCents: 500_000,
  totalFeeCents: 500_000,
});
check("sin honorarios cargados", dealFees(10_000_000, null, null), {
  buyerFeeCents: 0,
  sellerFeeCents: 0,
  totalFeeCents: 0,
});
// Redondeo al centavo: $333,33 con 33.33% no debe perder un centavo por trunco.
check(
  "redondea al centavo",
  dealFees(10_000, 0.3333, null).buyerFeeCents,
  Math.round(10_000 * 0.3333),
);

console.log("\nSuma de honorarios por moneda (nunca se mezclan):");

check(
  "separa USD de ARS",
  sumFeesByCurrency([
    { currency: "USD", feeCents: 100_000 },
    { currency: "ARS", feeCents: 5_000_000 },
    { currency: "USD", feeCents: 50_000 },
  ]),
  { USD: 150_000, ARS: 5_000_000 },
);
check("lista vacia -> objeto vacio", sumFeesByCurrency([]), {});
check(
  "una sola moneda no aparece la otra",
  sumFeesByCurrency([{ currency: "USD", feeCents: 10 }]),
  { USD: 10 },
);

console.log("\nTransiciones de estado:");

const VALID: [DealStatus, DealStatus][] = [
  ["RESERVED", "SIGNED"],
  ["RESERVED", "FALLEN"],
  ["SIGNED", "CLOSED"],
  ["SIGNED", "FALLEN"],
];

const INVALID: [DealStatus, DealStatus][] = [
  ["RESERVED", "CLOSED"], // no se puede saltar el boleto
  ["RESERVED", "RESERVED"], // no es una transicion
  ["SIGNED", "RESERVED"], // no se retrocede
  ["CLOSED", "FALLEN"], // terminal
  ["CLOSED", "SIGNED"], // terminal
  ["FALLEN", "RESERVED"], // terminal, no revive
  ["FALLEN", "SIGNED"], // terminal
];

for (const [from, to] of VALID) {
  check(`${from} -> ${to} es valida`, isValidDealTransition(from, to), true);
}
for (const [from, to] of INVALID) {
  check(`${from} -> ${to} es invalida`, isValidDealTransition(from, to), false);
}

// Tabla completa: todo estado tiene que tener una entrada, y los terminales no
// admiten ninguna salida.
for (const from of DEAL_STATUSES) {
  for (const to of DEAL_STATUSES) {
    if (from === "CLOSED" || from === "FALLEN") {
      check(`${from} -> ${to} (terminal, siempre invalida)`, isValidDealTransition(from, to), false);
    }
  }
}

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
