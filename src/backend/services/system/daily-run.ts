import { db } from "@/backend/database/db";
import { purgeRateLimits } from "@/backend/auth/rate-limit";
import { refreshOverdueInvoices } from "@/backend/services/finance/billing";
import { importBcraSeries } from "@/backend/services/rentals/index-import";
import { findPendingAdjustments } from "@/backend/services/rentals/index-engine";
import { runAutomation } from "@/backend/services/messaging/automation";
import { classifyLeaseEndings, releaseUnit } from "@/backend/services/rentals/leases";
import { dispatchPending, getQueueStats } from "@/backend/services/messaging/dispatcher";
import { formatMoney } from "@/shared/utils/money";
import { addMonths, formatDate, today } from "@/shared/utils/dates";

/**
 * Corrida diaria de mantenimiento.
 *
 * Vive como servicio y no solo como script porque la ejecutan dos lugares: la
 * terminal (`npm run daily`) y el cron de produccion (`/api/cron/daily`). Si
 * fueran dos copias, tarde o temprano una haria algo que la otra no.
 *
 * Hace, en este orden:
 *
 *   1. Actualiza las series de indices desde el BCRA.
 *   2. Cierra los contratos que llegaron a su fecha de fin y marca los que
 *      estan por vencer. Es el unico lugar que escribe ENDED y ENDING: sin
 *      esto un contrato vencido se queda ACTIVE para siempre y la unidad nunca
 *      vuelve a la lista de disponibles.
 *   3. Recalcula punitorios y marca como vencidas las cuotas que pasaron su
 *      fecha. El estado esta denormalizado en la cuota para que los listados no
 *      tengan que calcularlo en cada consulta; este proceso es lo que lo
 *      mantiene sincronizado con el calendario.
 *   4. Informa que ajustes quedaron pendientes.
 *   5. Evalua las reglas de automatizacion y encola avisos.
 *   6. Despacha la cola de mensajes.
 *
 * Deliberadamente NO aplica los ajustes sola: subir un alquiler es una decision
 * que la inmobiliaria confirma. El proceso avisa, la persona decide.
 *
 * Cada paso atrapa sus errores: que el BCRA no responda no puede impedir que
 * se actualice la mora.
 */
export async function runDaily(
  log: (line: string) => void = () => {},
): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  let ok = true;
  const out = (line: string) => {
    lines.push(line);
    log(line);
  };
  const step = async (name: string, fn: () => Promise<void>) => {
    out(`\n${name}`);
    try {
      await fn();
    } catch (error) {
      ok = false;
      out(`  ERROR: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const now = today();
  out(`Corrida diaria - ${formatDate(now)}`);

  await step("Actualizando indices...", async () => {
    for (const kind of ["ICL", "UVA"] as const) {
      try {
        // Solo los ultimos dos meses: el resto ya esta y la API responde antes.
        const result = await importBcraSeries({ kind, from: addMonths(now, -2) });
        out(`  ${kind}: ${result.inserted} valores nuevos (hasta ${result.to})`);
      } catch (error) {
        // Un indice caido no es una falla de la corrida: el BCRA suele cortar.
        out(
          `  ${kind}: no se pudo actualizar - ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  });

  const orgs = await db.organization.findMany({ select: { id: true, name: true } });

  await step("Cerrando contratos vencidos y marcando los que vencen...", async () => {
    for (const org of orgs) {
      const leases = await db.lease.findMany({
        where: { orgId: org.id, status: { in: ["ACTIVE", "ENDING"] } },
        select: { id: true, number: true, status: true, endDate: true, unitId: true },
      });

      const { toEnd, toEnding } = classifyLeaseEndings(leases, now);
      let freed = 0;
      const detail: string[] = [];

      for (const lease of leases.filter((l) => toEnd.includes(l.id))) {
        // Cerrar el contrato y liberar la unidad es un solo hecho: igual que
        // en una rescision, no puede quedar ENDED con la unidad ocupada.
        await db.$transaction(async (tx) => {
          await tx.lease.update({
            where: { id: lease.id },
            data: { status: "ENDED", nextAdjustmentDate: null },
          });
          if (await releaseUnit(tx, lease.unitId, lease.id)) freed++;
        });
        detail.push(`    ${lease.number}: vencio el ${formatDate(lease.endDate)}, finalizado`);
      }

      if (toEnding.length > 0) {
        await db.lease.updateMany({
          where: { id: { in: toEnding } },
          data: { status: "ENDING" },
        });
      }

      out(
        `  ${org.name}: ${toEnd.length} finalizados (${freed} unidades liberadas), ` +
          `${toEnding.length} pasaron a por vencer`,
      );
      for (const line of detail) out(line);
    }
  });

  await step("Recalculando mora y punitorios...", async () => {
    for (const org of orgs) {
      const result = await refreshOverdueInvoices({ orgId: org.id, asOf: now });
      out(
        `  ${org.name}: ${result.updated} cuotas actualizadas, ${formatMoney(result.totalPunitiveCents)} de punitorios devengados`,
      );
    }
  });

  await step("Ajustes pendientes de aplicar:", async () => {
    let pending = 0;
    for (const org of orgs) {
      const leases = await findPendingAdjustments({ orgId: org.id, asOf: now });
      pending += leases.length;
      for (const lease of leases) {
        out(
          `  ${lease.number}  ${lease.unit.property.name} ${lease.unit.label}  ` +
            `${lease.adjustmentIndex}  vencia ${formatDate(lease.nextAdjustmentDate)}  ` +
            `alquiler actual ${formatMoney(Number(lease.currentRentCents))}`,
        );
      }
    }
    if (pending === 0) out("  ninguno");
  });

  await step("Evaluando reglas de automatizacion...", async () => {
    for (const org of orgs) {
      const result = await runAutomation({ orgId: org.id, asOf: now });
      out(
        `  ${org.name}: ${result.evaluated} registros evaluados, ${result.queued} avisos encolados` +
          (result.duplicates > 0 ? `, ${result.duplicates} ya estaban` : ""),
      );
      for (const item of result.skipped) {
        out(`    omitidos (${item.reason}): ${item.count}`);
      }
    }
  });

  await step("Limpiando contadores de intentos viejos...", async () => {
    const purged = await purgeRateLimits();
    console.log(`  ${purged} contadores borrados.`);
  });

  await step("Despachando mensajes pendientes...", async () => {
    for (const org of orgs) {
      const result = await dispatchPending({ orgId: org.id, limit: 200 });

      if (result.processed === 0) {
        out(`  ${org.name}: nada para enviar`);
      } else {
        out(
          `  ${org.name}: ${result.sent} enviados, ${result.retrying} en reintento, ${result.failed} fallidos`,
        );
        for (const e of result.errors.slice(0, 3)) out(`    ${e.error}`);
      }

      const stats = await getQueueStats(org.id);
      out(
        `    cola: ${stats.pending} pendientes | ${stats.sent} enviados | ${stats.failed} fallidos`,
      );
    }
  });

  out(ok ? "\nListo." : "\nTermino con errores.");
  return { ok, lines };
}
