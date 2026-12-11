import "dotenv/config";
import { db } from "@/backend/database/db";
import { formatMoney } from "@/shared/utils/money";
import { formatDate } from "@/shared/utils/dates";

/**
 * Auditoria del motor de ajuste.
 *
 * Recalcula cada ajuste grabado directamente contra la serie cruda del BCRA y
 * compara centavo por centavo. Si un dia el motor se rompe, esto lo detecta
 * antes que un inquilino.
 *
 *   npm run verify:adjustments
 */
async function main() {
  const leases = await db.lease.findMany({
    where: { adjustments: { some: {} } },
    include: {
      adjustments: { orderBy: { effectiveDate: "asc" } },
      unit: { include: { property: true } },
    },
    orderBy: { number: "asc" },
  });

  let checked = 0;
  let mismatches = 0;

  // Detalle del primer contrato, a modo de muestra legible.
  const sample = leases[0];
  if (sample) {
    console.log(
      `\nContrato ${sample.number} - ${sample.unit.property.name} ${sample.unit.label}`,
    );
    console.log(
      `Inicio ${formatDate(sample.startDate)} | Alquiler original ${formatMoney(Number(sample.baseRentCents))} | Ajuste ${sample.adjustmentIndex} cada ${sample.adjustmentMonths} meses\n`,
    );
    console.log(
      "Fecha         ICL desde   ICL hasta    Coef.     Anterior            Nuevo          Var.",
    );
    console.log("-".repeat(94));
    for (const a of sample.adjustments) {
      console.log(
        `${formatDate(a.effectiveDate)}    ${String(a.indexFrom ?? "-").padStart(8)}   ` +
          `${String(a.indexTo ?? "-").padStart(8)}   ${a.coefficient.toFixed(4)}   ` +
          `${formatMoney(Number(a.previousRentCents)).padStart(14)}   ` +
          `${formatMoney(Number(a.newRentCents)).padStart(14)}   ` +
          `${((a.coefficient - 1) * 100).toFixed(1).padStart(5)}%`,
      );
    }
    console.log("-".repeat(94));
    const growth =
      Number(sample.currentRentCents) / Number(sample.baseRentCents) - 1;
    console.log(
      `Alquiler vigente ${formatMoney(Number(sample.currentRentCents))} | acumulado ${(growth * 100).toFixed(1)}% | proximo ajuste ${formatDate(sample.nextAdjustmentDate)}\n`,
    );
  }

  // Recalculo de todos los ajustes de todos los contratos.
  console.log("Recalculando todos los ajustes contra la serie cruda del BCRA...\n");

  for (const lease of leases) {
    for (const a of lease.adjustments) {
      if (a.indexKind === "FIXED_PCT" || a.indexKind === "NONE") continue;
      checked++;

      const anchor =
        lease.adjustments
          .filter((x) => x.effectiveDate < a.effectiveDate)
          .at(-1)?.effectiveDate ?? lease.startDate;

      const [from, to] = await Promise.all([
        db.indexValue.findFirst({
          where: { kind: a.indexKind, date: { lte: anchor } },
          orderBy: { date: "desc" },
        }),
        db.indexValue.findFirst({
          where: { kind: a.indexKind, date: { lte: a.effectiveDate } },
          orderBy: { date: "desc" },
        }),
      ]);

      if (!from || !to) {
        console.log(
          `  FALTA SERIE  ${lease.number} ${formatDate(a.effectiveDate)}`,
        );
        mismatches++;
        continue;
      }

      const coefficient = to.value / from.value;
      const expected = Math.round(Number(a.previousRentCents) * coefficient);
      const stored = Number(a.newRentCents);

      if (expected !== stored) {
        mismatches++;
        console.log(
          `  DIFERENCIA   ${lease.number} ${formatDate(a.effectiveDate)}: ` +
            `esperado ${formatMoney(expected)} vs grabado ${formatMoney(stored)} ` +
            `(${expected - stored} centavos)`,
        );
      }
    }
  }

  console.log(
    `\n${checked} ajustes verificados, ${mismatches} diferencias.\n` +
      (mismatches === 0
        ? "OK: todos los ajustes reproducen exactamente la serie oficial del BCRA."
        : "ATENCION: hay ajustes que no reproducen la serie oficial."),
  );

  process.exitCode = mismatches === 0 ? 0 : 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .then(() => process.exit(process.exitCode ?? 0));
