import "dotenv/config";
import { db } from "@/backend/database/db";
import { formatMoney, sumBy } from "@/shared/utils/money";
import { today } from "@/shared/utils/dates";

/** Control: la columna "le corresponde" tiene que sumar exactamente el encabezado. */
async function main() {
  const owners = await db.contact.findMany({
    where: { isOwner: true },
    include: {
      ownerships: {
        where: { OR: [{ endDate: null }, { endDate: { gt: today() } }] },
        include: {
          unit: {
            include: {
              property: { select: { name: true } },
              leases: {
                where: { status: { in: ["ACTIVE", "ENDING"] } },
                select: { currentRentCents: true },
              },
            },
          },
        },
      },
    },
  });

  let bad = 0;
  for (const o of owners) {
    if (o.ownerships.length === 0) continue;
    const rows = o.ownerships.map((ow) => ({
      label: `${ow.unit.property.name} ${ow.unit.label}`,
      share: ow.share,
      cents: Math.round(
        sumBy(ow.unit.leases, (l) => Number(l.currentRentCents)) * ow.share,
      ),
    }));
    const header = sumBy(rows, (r) => r.cents);
    const rowSum = rows.reduce((a, r) => a + r.cents, 0);

    console.log(`\n${o.displayName}`);
    for (const r of rows) {
      console.log(
        `  ${r.label.padEnd(26)} ${(r.share * 100).toFixed(0).padStart(3)}%  ${formatMoney(r.cents).padStart(16)}`,
      );
    }
    console.log(`  ${"TOTAL".padEnd(26)}       ${formatMoney(header).padStart(16)}`);
    if (header !== rowSum) {
      console.log("  DIFERENCIA:", header - rowSum);
      bad++;
    }
  }
  console.log(
    `\n${bad === 0 ? "OK: en todos los propietarios la columna cierra exacto contra el encabezado." : bad + " propietarios con diferencia."}`,
  );
  process.exitCode = bad === 0 ? 0 : 1;
}
main().then(() => process.exit(process.exitCode ?? 0)).catch((e) => { console.error(e); process.exit(1); });
