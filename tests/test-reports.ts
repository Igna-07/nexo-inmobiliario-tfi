import "dotenv/config";
import { db } from "@/backend/database/db";
import { getLeaseBalance } from "@/backend/services/finance/collections";
import { getMorosidad, toCsv } from "@/backend/services/reports/reports";

/**
 * Pruebas del modulo de reportes (ROADMAP 3.5 / 3.6).
 *
 * No repiten lo que ya prueba `test-portal-security.ts` (aislamiento): esto
 * verifica que el serializador CSV escape bien y que la morosidad no invente
 * ni pierda un peso frente a la fuente de verdad del saldo (`getLeaseBalance`,
 * la misma que usa cobranzas).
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

function checkTrue(name: string, ok: boolean, detail = "") {
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  ${detail}`}`);
  if (ok) pass++;
  else fail++;
}

async function main() {
  console.log("\ntoCsv: escape y BOM:");

  const withQuote = toCsv(["Nombre"], [['Juan "el zorro" Perez']]);
  checkTrue(
    "escapa comillas duplicandolas y envuelve el campo",
    withQuote.includes('"Juan ""el zorro"" Perez"'),
    withQuote,
  );

  const withSemicolon = toCsv(["Nombre"], [["Perez; Juan"]]);
  checkTrue(
    "un campo con el separador ; queda entre comillas",
    withSemicolon.includes('"Perez; Juan"'),
    withSemicolon,
  );

  const withNewline = toCsv(["Nota"], [["linea 1\nlinea 2"]]);
  checkTrue(
    "un salto de linea dentro del campo queda entre comillas",
    withNewline.includes('"linea 1\nlinea 2"'),
    withNewline,
  );

  const formula = toCsv(["Nombre", "Saldo"], [["=HYPERLINK(\"http://x\")", "-1.234,56"]]);
  checkTrue(
    "neutraliza una formula de Excel con apostrofo",
    formula.includes("'=HYPERLINK"),
    formula,
  );
  checkTrue(
    "no toca un importe negativo",
    formula.includes(";-1.234,56") && !formula.includes("'-1"),
    formula,
  );

  const plain = toCsv(["A", "B"], [["1", "2"]]);
  checkTrue("arranca con el BOM de UTF-8", plain.startsWith("﻿"), JSON.stringify(plain.slice(0, 1)));
  checkTrue(
    "separa las columnas con ; y no con ,",
    plain.includes("﻿A;B") && !plain.includes("A,B"),
    plain,
  );

  console.log("\nMorosidad:");

  const org = await db.organization.findFirstOrThrow({ select: { id: true } });
  const report = await getMorosidad(org.id);

  checkTrue(
    "hay al menos un contrato moroso en los datos de demostracion",
    report.rows.length > 0,
    "corre `npm run db:seed` si la base esta vacia",
  );

  for (const row of report.rows) {
    const sumaTramos = row.d0to30Cents + row.d31to60Cents + row.d61to90Cents + row.dOver90Cents;
    check(`los tramos de ${row.leaseNumber} suman su total de fila`, sumaTramos, row.totalCents);
  }

  const sumaTotales =
    report.totals.d0to30Cents +
    report.totals.d31to60Cents +
    report.totals.d61to90Cents +
    report.totals.dOver90Cents;
  check("los totales por tramo suman el total general", sumaTotales, report.totals.totalCents);

  // La deuda vencida que arma el reporte tiene que coincidir, contrato por
  // contrato, con `getLeaseBalance` (la fuente de verdad que usa cobranzas).
  let sumaLeaseBalance = 0;
  for (const row of report.rows) {
    const balance = await getLeaseBalance(row.leaseId);
    sumaLeaseBalance += balance.overdueCents;
    check(
      `el total de ${row.leaseNumber} coincide con getLeaseBalance().overdueCents`,
      row.totalCents,
      balance.overdueCents,
    );
  }
  check(
    "la deuda vencida total del reporte coincide con la suma de getLeaseBalance",
    report.totals.totalCents,
    sumaLeaseBalance,
  );

  console.log(`\n${pass} pasaron, ${fail} fallaron.`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
