import "dotenv/config";
import { db } from "@/backend/database/db";
import {
  ACCOUNTS,
  getIncomeStatement,
  getTrialBalance,
  getTrustCheck,
} from "@/backend/services/finance/accounting";
import { formatMoney, sumBy } from "@/shared/utils/money";
import { civilDate, formatDate, today } from "@/shared/utils/dates";


/**
 * Auditoria del libro contable.
 *
 * Un libro que no cuadra no tiene ningun valor: no prueba nada. Esto lo verifica
 * de tres formas independientes, porque cada una detecta un error distinto.
 *
 *   npm run verify:accounting
 */
async function main() {
  const org = await db.organization.findFirstOrThrow({
    select: { id: true, name: true },
  });

  let problems = 0;

  // --- 1. Cada asiento cuadra por separado ---------------------------------
  console.log("\n1. CADA ASIENTO CUADRA");
  console.log("-".repeat(78));

  const entries = await db.journalEntry.findMany({
    where: { orgId: org.id, status: { not: "DRAFT" } },
    include: { lines: true },
  });

  let unbalanced = 0;
  for (const entry of entries) {
    const debit = sumBy(entry.lines, (l) => Number(l.debitCents));
    const credit = sumBy(entry.lines, (l) => Number(l.creditCents));
    if (debit !== credit) {
      unbalanced++;
      console.log(
        `  DESCUADRE  ${formatDate(entry.entryDate)}  ${entry.description}: ` +
          `${debit} contra ${credit}`,
      );
    }
  }

  console.log(
    `  ${entries.length} asientos revisados, ${unbalanced} descuadrados.`,
  );
  if (unbalanced > 0) problems++;

  // --- 2. El balance de sumas y saldos cuadra ------------------------------
  console.log("\n2. BALANCE DE SUMAS Y SALDOS");
  console.log("-".repeat(78));

  const trial = await getTrialBalance(org.id);

  console.log(
    "  Codigo    Cuenta                                    Debe          Haber",
  );
  for (const a of trial.accounts) {
    console.log(
      `  ${a.code.padEnd(9)} ${a.name.slice(0, 38).padEnd(40)} ` +
        `${formatMoney(a.debitCents).padStart(14)} ${formatMoney(a.creditCents).padStart(14)}`,
    );
  }
  console.log("  " + "-".repeat(76));
  console.log(
    `  ${"TOTALES".padEnd(50)} ${formatMoney(trial.totalDebit).padStart(14)} ` +
      `${formatMoney(trial.totalCredit).padStart(14)}`,
  );

  if (!trial.balanced) {
    console.log(
      `  DESCUADRE GLOBAL: ${formatMoney(trial.totalDebit - trial.totalCredit)}`,
    );
    problems++;
  } else {
    console.log("  OK: el balance cuadra.");
  }

  // --- 3. Fondos de terceros -----------------------------------------------
  console.log("\n3. CONTROL DE FONDOS DE TERCEROS");
  console.log("-".repeat(78));

  const trust = await getTrustCheck(org.id);

  for (const d of trust.detail) {
    console.log(
      `  ${d.isAsset ? "ACTIVO " : "PASIVO "} ${d.name.slice(0, 44).padEnd(46)} ` +
        `${formatMoney(d.balanceCents).padStart(16)}`,
    );
  }

  console.log("  " + "-".repeat(76));
  console.log("  a) INTEGRIDAD ESTRUCTURAL");
  console.log(
    `     Activos de terceros:      ${formatMoney(trust.trustAssetsCents).padStart(16)}`,
  );
  console.log(
    `     Pasivos con terceros:     ${formatMoney(trust.trustLiabilitiesCents).padStart(16)}`,
  );
  console.log(
    `     Diferencia:               ${formatMoney(trust.structuralDiffCents).padStart(16)}`,
  );

  if (trust.structurallyOk) {
    console.log("     OK: cada peso que se administra tiene su contrapartida.");
  } else {
    console.log("     ERROR CONTABLE: los activos no igualan a los pasivos.");
    problems++;
  }

  console.log("");
  console.log("  b) COBERTURA DE CAJA");
  console.log(
    `     En cuentas de terceros:   ${formatMoney(trust.cashCents).padStart(16)}`,
  );
  console.log(
    `     Exigible hoy:             ${formatMoney(trust.owedNowCents).padStart(16)}`,
  );
  console.log(
    `     Cobertura:                ${formatMoney(trust.coverageCents).padStart(16)}`,
  );
  console.log(
    `     (pendiente de cobro:      ${formatMoney(trust.receivableCents).padStart(16)})`,
  );

  if (trust.coverageOk) {
    console.log("     OK: alcanza para girar lo que ya se cobro.");
  } else {
    console.log(
      "     ALERTA GRAVE: se uso plata de terceros. Falta caja para lo exigible.",
    );
    problems++;
  }

  // --- 4. Contraste con los documentos operativos --------------------------
  console.log("\n4. EL LIBRO CONTRA LOS DOCUMENTOS");
  console.log("-".repeat(78));

  const payments = await db.payment.aggregate({
    where: { orgId: org.id, status: { not: "VOID" } },
    _sum: { amountCents: true },
  });
  const cobrado = Number(payments._sum.amountCents ?? BigInt(0));

  // Solo los asientos de cobro vigentes: los de un cobro anulado quedan
  // REVERSED y su contraasiento los compensa.
  const paymentLines = await db.journalLine.aggregate({
    where: {
      account: { orgId: org.id, code: ACCOUNTS.TRUST_BANK },
      entry: { orgId: org.id, sourceType: "PAYMENT", status: "POSTED" },
    },
    _sum: { debitCents: true },
  });
  const entradas = Number(paymentLines._sum.debitCents ?? BigInt(0));

  console.log(`  Cobrado segun los recibos:   ${formatMoney(cobrado).padStart(16)}`);
  console.log(`  Entradas a cuenta de terceros:${formatMoney(entradas).padStart(15)}`);

  if (cobrado === entradas) {
    console.log("  OK: coinciden exactamente.");
  } else {
    console.log(`  DIFERENCIA: ${formatMoney(cobrado - entradas)}`);
    problems++;
  }

  const settlements = await db.ownerSettlement.aggregate({
    where: { orgId: org.id, status: { not: "VOID" } },
    _sum: { commissionCents: true },
  });
  const honorarios = Number(settlements._sum.commissionCents ?? BigInt(0));

  const commissionAccount = trial.accounts.find(
    (a) => a.code === ACCOUNTS.COMMISSION_INCOME,
  );
  // La cuenta de honorarios recibe tambien los conceptos propios devengados,
  // asi que solo se compara que los honorarios liquidados esten incluidos. Se
  // usa el saldo y no el haber bruto: el haber incluye liquidaciones anuladas.
  const enLibro = commissionAccount?.balanceCents ?? 0;

  console.log(
    `  Honorarios liquidados:       ${formatMoney(honorarios).padStart(16)}`,
  );
  console.log(
    `  Ingresos por honorarios:     ${formatMoney(enLibro).padStart(16)}`,
  );

  if (enLibro >= honorarios) {
    console.log("  OK: los honorarios liquidados estan registrados.");
  } else {
    console.log("  FALTAN honorarios en el libro.");
    problems++;
  }

  // --- 5. Resultado del ejercicio ------------------------------------------
  console.log("\n5. RESULTADO DEL ANIO");
  console.log("-".repeat(78));

  const year = today().getUTCFullYear();
  const result = await getIncomeStatement(
    org.id,
    civilDate(year, 1, 1),
    civilDate(year, 12, 31),
  );

  for (const a of result.income) {
    console.log(
      `  ${a.name.slice(0, 50).padEnd(52)} ${formatMoney(a.balanceCents).padStart(16)}`,
    );
  }
  for (const a of result.expenses) {
    console.log(
      `  ${a.name.slice(0, 50).padEnd(52)} ${formatMoney(-a.balanceCents).padStart(16)}`,
    );
  }
  console.log("  " + "-".repeat(76));
  console.log(
    `  ${"RESULTADO".padEnd(52)} ${formatMoney(result.resultCents).padStart(16)}`,
  );

  // --- Resumen --------------------------------------------------------------
  console.log("\n" + "=".repeat(78));
  if (problems === 0) {
    console.log(
      "OK: el libro cuadra, los fondos de terceros estan respaldados y coincide\n" +
        "con los documentos operativos.",
    );
  } else {
    console.log(`ATENCION: ${problems} controles fallaron.`);
  }
  console.log("=".repeat(78));


  process.exitCode = problems === 0 ? 0 : 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .then(() => process.exit(process.exitCode ?? 0));
