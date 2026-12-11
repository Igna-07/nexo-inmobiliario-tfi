import "dotenv/config";
import { importBcraSeries, getSeriesStatus } from "@/backend/services/rentals/index-import";

/**
 * Descarga las series oficiales del BCRA (ICL y UVA) a la base local.
 *
 *   npm run indices:import          -> serie completa desde 30/6/2020
 *   npm run indices:import -- 2026  -> solo desde el 1/1/2026
 *
 * Pensado para correr a diario en produccion (cron). Es idempotente: solo
 * inserta los valores que faltan.
 */
async function main() {
  const yearArg = process.argv[2];
  const from = yearArg
    ? new Date(Date.UTC(Number(yearArg), 0, 1))
    : undefined;

  for (const kind of ["ICL", "UVA"] as const) {
    process.stdout.write(`Importando ${kind}... `);
    try {
      const result = await importBcraSeries({ kind, from });
      console.log(
        `${result.inserted} nuevos de ${result.fetched} valores (${result.from} -> ${result.to})`,
      );
    } catch (error) {
      console.error(
        `FALLO: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = 1;
    }
  }

  console.log("\nEstado de las series:");
  for (const s of await getSeriesStatus()) {
    console.log(
      `  ${s.kind.padEnd(4)} ${String(s.count).padStart(5)} valores | ${
        s.firstDate?.toISOString().slice(0, 10) ?? "-"
      } -> ${s.lastDate?.toISOString().slice(0, 10) ?? "-"} | atraso: ${s.staleDays ?? "-"} dias`,
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .then(() => process.exit(process.exitCode ?? 0));
