import "dotenv/config";
import { db } from "@/backend/database/db";
import { distribute } from "@/shared/utils/money";
import { periodEnd, periodStart } from "@/shared/utils/dates";
import { ownersAt } from "@/backend/services/properties/ownership";

/**
 * Reconstruye `SettledShare` para las liquidaciones emitidas antes de que
 * existiera el sellado por condomino.
 *
 * Antes se sellaba la imputacion entera (`settledAt`). Sin este backfill, al
 * pasar al sellado por titular todas esas imputaciones volverian a aparecer
 * como pendientes y se rendirian dos veces.
 *
 * Criterio: una imputacion sellada pertenece a una liquidacion si el cobro cae
 * en su periodo y su contrato figura en un renglon COLLECTED de esa
 * liquidacion. Eso deja afuera, a proposito, al condomino al que el sellado
 * viejo le "robo" su parte: queda pendiente y se le liquida en la proxima.
 *
 * Idempotente: no crea una parte que ya existe.
 *
 *   npx tsx scripts/ops/backfill-settled-shares.ts
 */
async function main() {
  const settlements = await db.ownerSettlement.findMany({
    where: { status: { not: "VOID" } },
    select: {
      id: true,
      number: true,
      orgId: true,
      ownerId: true,
      periodYear: true,
      periodMonth: true,
      lines: { where: { kind: "COLLECTED" }, select: { leaseId: true } },
    },
  });

  let created = 0;

  for (const s of settlements) {
    const period = { year: s.periodYear, month: s.periodMonth };
    const leaseIds = s.lines.map((l) => l.leaseId).filter((id): id is string => !!id);
    if (leaseIds.length === 0) continue;

    const allocations = await db.paymentAllocation.findMany({
      where: {
        payableTo: "OWNER",
        settledAt: { not: null },
        settledShares: { none: { ownerId: s.ownerId } },
        payment: {
          orgId: s.orgId,
          status: { not: "VOID" },
          paymentDate: { gte: periodStart(period), lte: periodEnd(period) },
        },
        invoice: { leaseId: { in: leaseIds } },
      },
      select: {
        id: true,
        amountCents: true,
        payment: { select: { paymentDate: true } },
        invoice: {
          select: {
            lease: {
              select: {
                unit: {
                  select: {
                    ownerships: {
                      orderBy: { ownerId: "asc" },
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

    for (const a of allocations) {
      const owners = ownersAt(a.invoice.lease.unit.ownerships, a.payment.paymentDate);
      const index = owners.findIndex((o) => o.ownerId === s.ownerId);
      if (index === -1) continue;
      const parts = distribute(Number(a.amountCents), owners.map((o) => o.share));

      await db.settledShare.create({
        data: {
          allocationId: a.id,
          ownerId: s.ownerId,
          settlementId: s.id,
          amountCents: BigInt(parts[index] ?? 0),
        },
      });
      created++;
    }
  }

  // `settledAt` pasa a significar "rendida a todos": se libera donde falta
  // algun titular, para que su parte vuelva a figurar como pendiente.
  const sealed = await db.paymentAllocation.findMany({
    where: { settledAt: { not: null } },
    select: {
      id: true,
      payment: { select: { paymentDate: true } },
      settledShares: { select: { ownerId: true } },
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

  const partial = sealed
    .filter((a) => {
      const done = new Set(a.settledShares.map((s) => s.ownerId));
      return ownersAt(a.invoice.lease.unit.ownerships, a.payment.paymentDate).some(
        (o) => !done.has(o.ownerId),
      );
    })
    .map((a) => a.id);

  if (partial.length > 0) {
    await db.paymentAllocation.updateMany({
      where: { id: { in: partial } },
      data: { settledAt: null },
    });
  }

  console.log(
    `${created} partes rendidas reconstruidas en ${settlements.length} liquidaciones; ` +
      `${partial.length} imputaciones quedaron con partes pendientes de rendir.`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
