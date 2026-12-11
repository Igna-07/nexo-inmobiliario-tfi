import "dotenv/config";
import { db } from "@/backend/database/db";
import { civilDate } from "@/shared/utils/dates";
import { ownersAt, SINCE_ALWAYS } from "@/backend/services/properties/ownership";

/**
 * Pruebas de la liquidacion por titular.
 *
 * Nacen de un defecto real: en un condominio, liquidarle a un condomino
 * sellaba la imputacion entera y el otro no cobraba nunca su parte. Se prueba
 * la regla de vigencia de la titularidad y, contra la base real, los
 * invariantes que hacen imposible rendir un peso dos veces o dejarlo sin rendir.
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

async function main() {
  console.log("\nVigencia de la titularidad:");

  const sale = civilDate(2026, 8, 15);
  const history = [
    { ownerId: "vendedor", share: 1, startDate: SINCE_ALWAYS, endDate: sale },
    { ownerId: "comprador", share: 1, startDate: sale, endDate: null },
  ];
  const at = (d: Date) => ownersAt(history, d).map((o) => o.ownerId);

  check("antes de la venta cobra el vendedor", at(civilDate(2026, 8, 14)), ["vendedor"]);
  check("el dia de la venta cobra el comprador (fin exclusivo)", at(sale), ["comprador"]);
  check("despues cobra el comprador", at(civilDate(2026, 9, 1)), ["comprador"]);
  check("un cobro de 1990 es del titular original", at(civilDate(1990, 1, 1)), ["vendedor"]);

  const condo = [
    { ownerId: "a", share: 0.5, startDate: SINCE_ALWAYS, endDate: null },
    { ownerId: "b", share: 0.5, startDate: SINCE_ALWAYS, endDate: null },
  ];
  check("en un condominio rigen los dos", ownersAt(condo, sale).length, 2);

  console.log("\nInvariantes contra la base:");

  const allocations = await db.paymentAllocation.findMany({
    where: { payableTo: "OWNER", settledShares: { some: {} } },
    select: {
      id: true,
      amountCents: true,
      settledAt: true,
      payment: { select: { paymentDate: true } },
      settledShares: { select: { ownerId: true, amountCents: true } },
      invoice: {
        select: {
          lease: {
            select: {
              unit: {
                select: {
                  ownerships: {
                    select: { ownerId: true, share: true, startDate: true, endDate: true },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  let overpaid = 0;
  let wrongOwner = 0;
  let badSeal = 0;

  for (const a of allocations) {
    const owners = ownersAt(a.invoice.lease.unit.ownerships, a.payment.paymentDate);
    const ownerIds = new Set(owners.map((o) => o.ownerId));
    const rendered = a.settledShares.reduce((t, s) => t + Number(s.amountCents), 0);

    if (rendered > Number(a.amountCents)) overpaid++;
    if (a.settledShares.some((s) => !ownerIds.has(s.ownerId))) wrongOwner++;

    const complete = owners.every((o) => a.settledShares.some((s) => s.ownerId === o.ownerId));
    if (complete !== (a.settledAt !== null)) badSeal++;
    if (complete && rendered !== Number(a.amountCents)) overpaid++;
  }

  check(`ninguna imputacion rinde mas de lo cobrado (${allocations.length} revisadas)`, overpaid, 0);
  check("solo cobran quienes eran titulares el dia del cobro", wrongOwner, 0);
  check("settledAt marca exactamente las rendidas a todos", badSeal, 0);

  // Una liquidacion anulada no deja partes selladas: si las dejara, esa plata
  // no se podria volver a rendir nunca.
  const orphan = await db.settledShare.count({
    where: { settlement: { status: "VOID" } },
  });
  check("las liquidaciones anuladas no retienen partes", orphan, 0);

  console.log(`\n${pass} pasaron, ${fail} fallaron.`);
  process.exitCode = fail === 0 ? 0 : 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .then(() => process.exit(process.exitCode ?? 0));
