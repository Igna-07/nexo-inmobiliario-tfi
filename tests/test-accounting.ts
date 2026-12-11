import "dotenv/config";
import { db } from "@/backend/database/db";
import { today } from "@/shared/utils/dates";
import {
  ACCOUNTS,
  UnbalancedEntryError,
  getTrialBalance,
  getTrustCheck,
  postEntry,
  reverseEntry,
} from "@/backend/services/finance/accounting";
import { getLeaseBalance, registerPayment, voidPayment } from "@/backend/services/finance/collections";

/**
 * Pruebas del motor contable (ROADMAP 3.1), contra la base real.
 *
 * NOTA: el segundo grupo registra un cobro real sobre un contrato con deuda y
 * despues lo anula. Queda en la base un `Payment` con status VOID (y su
 * contraasiento en el libro): el efecto financiero neto es cero, pero el
 * comprobante no desaparece a proposito (ver decision 12 de docs/PROGRESS.md, "los
 * comprobantes se anulan, no se borran"). Correr el test varias veces deja
 * varios cobros anulados; es inofensivo.
 *
 *   npm run test   (o: tsx tests/test-accounting.ts)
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
  const org = await db.organization.findFirstOrThrow({ select: { id: true } });

  // --- 1. postEntry rechaza un asiento descuadrado --------------------------
  console.log("\n1. postEntry rechaza un asiento descuadrado:");

  const marker = `Test descuadre ${Date.now()}`;
  let caught: unknown = null;
  try {
    // Dentro de una transaccion que termina lanzando: si postEntry escribiera
    // algo antes de detectar el descuadre, esto lo deja afuera igual.
    await db.$transaction(async (tx) => {
      await postEntry(tx, {
        orgId: org.id,
        description: marker,
        sourceType: "MANUAL",
        lines: [
          { accountCode: ACCOUNTS.CASH, debitCents: 1000 },
          { accountCode: ACCOUNTS.BANK, creditCents: 500 },
        ],
      });
    });
  } catch (e) {
    caught = e;
  }

  check("lanza UnbalancedEntryError", caught instanceof UnbalancedEntryError, true);

  const leftover = await db.journalEntry.findFirst({
    where: { orgId: org.id, description: marker },
    select: { id: true },
  });
  check("no queda nada escrito en la base", leftover, null);

  // --- 2. Un cobro real cuadra, y su anulacion revierte exacto --------------
  console.log("\n2. Cobro real: cuadra, fondos de terceros ok, y la anulacion revierte exacto:");

  const activeLeases = await db.lease.findMany({
    where: { orgId: org.id, status: { in: ["ACTIVE", "ENDING"] } },
    select: { id: true },
  });

  let leaseWithDebtId: string | null = null;
  let debtCents = 0;
  for (const lease of activeLeases) {
    const balance = await getLeaseBalance(lease.id);
    if (balance.totalCents > 0) {
      leaseWithDebtId = lease.id;
      debtCents = balance.totalCents;
      break;
    }
  }

  if (!leaseWithDebtId) {
    console.log("  No hay ningun contrato con deuda pendiente. Corre `npm run db:seed`.");
    fail++;
  } else {
    const before = await getTrialBalance(org.id);
    const beforeByCode = new Map(before.accounts.map((a) => [a.code, a.balanceCents]));

    const payAmountCents = Math.min(debtCents, 1000); // $10, alcanza con probar el mecanismo

    const payment = await registerPayment({
      orgId: org.id,
      leaseId: leaseWithDebtId,
      amountCents: payAmountCents,
      paymentDate: today(),
      method: "TRANSFER",
      notes: "Prueba automatizada de contabilidad (se anula en el mismo test)",
    });

    const afterPay = await getTrialBalance(org.id);
    check("el balance sigue cuadrando despues del cobro", afterPay.balanced, true);

    const trustAfterPay = await getTrustCheck(org.id);
    check(
      "los fondos de terceros dan estructuralmente ok despues del cobro",
      trustAfterPay.structurallyOk,
      true,
    );

    await voidPayment({
      orgId: org.id,
      paymentId: payment.paymentId,
      reason: "Prueba automatizada: revertir cobro de prueba",
    });

    const afterVoid = await getTrialBalance(org.id);
    const afterByCode = new Map(afterVoid.accounts.map((a) => [a.code, a.balanceCents]));

    const allCodes = new Set([...beforeByCode.keys(), ...afterByCode.keys()]);
    let reverted = true;
    for (const code of allCodes) {
      if ((beforeByCode.get(code) ?? 0) !== (afterByCode.get(code) ?? 0)) {
        reverted = false;
        console.log(
          `    ${code}: antes ${beforeByCode.get(code) ?? 0}, despues ${afterByCode.get(code) ?? 0}`,
        );
      }
    }
    check("cada saldo de cuenta volvio EXACTAMENTE al valor previo", reverted, true);
    check("el balance sigue cuadrando despues de anular", afterVoid.balanced, true);
  }

  // --- 3. Un asiento manual y su reverso suman cero --------------------------
  console.log("\n3. Un asiento manual y su reverso suman cero en el balance:");

  const beforeManual = await getTrialBalance(org.id);
  const cashBefore = beforeManual.accounts.find((a) => a.code === ACCOUNTS.CASH)?.balanceCents ?? 0;
  const bankBefore = beforeManual.accounts.find((a) => a.code === ACCOUNTS.BANK)?.balanceCents ?? 0;

  const entryId = await db.$transaction((tx) =>
    postEntry(tx, {
      orgId: org.id,
      description: "Asiento de prueba automatizada (se anula en el mismo test)",
      sourceType: "MANUAL",
      lines: [
        { accountCode: ACCOUNTS.CASH, debitCents: 12345 },
        { accountCode: ACCOUNTS.BANK, creditCents: 12345 },
      ],
    }),
  );

  await db.$transaction((tx) =>
    reverseEntry(tx, org.id, entryId, "Prueba automatizada: revertir asiento de prueba"),
  );

  const afterManual = await getTrialBalance(org.id);
  const cashAfter = afterManual.accounts.find((a) => a.code === ACCOUNTS.CASH)?.balanceCents ?? 0;
  const bankAfter = afterManual.accounts.find((a) => a.code === ACCOUNTS.BANK)?.balanceCents ?? 0;

  check("la cuenta Caja vuelve al saldo previo", cashAfter, cashBefore);
  check("la cuenta Banco vuelve al saldo previo", bankAfter, bankBefore);
  check("el balance general sigue cuadrando", afterManual.balanced, true);

  console.log(`\n${pass} pasaron, ${fail} fallaron.`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
