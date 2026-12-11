import Link from "next/link";
import { getJournalEntries, type JournalEntryRow } from "@/backend/services/finance/accounting";
import { db } from "@/backend/database/db";
import { formatMoney } from "@/shared/utils/money";
import { formatDate } from "@/shared/utils/dates";
import {
  JOURNAL_SOURCE_TYPE_LABELS,
  JOURNAL_ENTRY_STATUS_LABELS,
  type JournalSourceType,
  type JournalEntryStatus,
  type UserRole,
} from "@/shared/domain/enums";
import { Badge, Card, CardHeader, EmptyState, LinkButton } from "@/frontend/components/ui";
import { VoidEntryForm } from "./void-entry-form";

type SearchParams = Record<string, string | string[] | undefined>;

const STATUS_TONE: Record<JournalEntryStatus, "neutral" | "ok" | "danger"> = {
  DRAFT: "neutral",
  POSTED: "ok",
  REVERSED: "danger",
};

/** A donde linkea cada origen, si tiene pantalla propia. Ver rutas reales del proyecto. */
function sourceHref(
  entry: JournalEntryRow,
  requestIdByWorkOrder: Map<string, string>,
): string | null {
  if (entry.sourceType === "PAYMENT" && entry.sourceId) return `/recibos/${entry.sourceId}`;
  if (entry.sourceType === "SETTLEMENT" && entry.sourceId) return `/liquidaciones/${entry.sourceId}`;
  if (entry.sourceType === "INVOICE") {
    const leaseId = entry.lines.find((l) => l.leaseId)?.leaseId;
    return leaseId ? `/contratos/${leaseId}` : null;
  }
  if (entry.sourceType === "WORK_ORDER" && entry.sourceId) {
    const requestId = requestIdByWorkOrder.get(entry.sourceId);
    return requestId ? `/mantenimiento/${requestId}` : null;
  }
  return null;
}

/**
 * Libro diario (ROADMAP 3.1): los ultimos asientos, paginado simple. Cada
 * origen automatico linkea a su comprobante cuando existe pantalla; el asiento
 * manual no tiene documento propio, asi que ademas se puede anular desde aca.
 */
export async function DiarioView({
  orgId,
  params,
  role,
}: {
  orgId: string;
  params: SearchParams;
  role: UserRole;
}) {
  const page = Math.max(1, Number(params.pagina) || 1);
  const { entries, page: current, pageCount, total } = await getJournalEntries(orgId, { page });

  const workOrderIds = entries
    .filter((e) => e.sourceType === "WORK_ORDER" && e.sourceId)
    .map((e) => e.sourceId!);

  const workOrders = workOrderIds.length
    ? await db.workOrder.findMany({
        where: { id: { in: workOrderIds }, orgId },
        select: { id: true, requestId: true },
      })
    : [];
  const requestIdByWorkOrder = new Map(workOrders.map((w) => [w.id, w.requestId]));

  const canVoid = role === "ADMIN" || role === "ACCOUNTANT";

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Libro diario" subtitle={`${total} asientos en total`} />

        {entries.length === 0 ? (
          <EmptyState title="Todavia no hay asientos" description="Se generan solos al emitir cuotas, cobrar y liquidar." />
        ) : (
          <div className="divide-y" style={{ borderColor: "var(--border)" }}>
            {entries.map((entry) => {
              const href = sourceHref(entry, requestIdByWorkOrder);
              const debit = entry.lines.reduce((acc, l) => acc + l.debitCents, 0);

              return (
                <div key={entry.id} className="px-5 py-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-medium">{entry.description}</span>
                      <span className="ml-2 tnum text-xs" style={{ color: "var(--text-subtle)" }}>
                        {formatDate(entry.entryDate)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="neutral">
                        {JOURNAL_SOURCE_TYPE_LABELS[entry.sourceType as JournalSourceType] ?? entry.sourceType}
                      </Badge>
                      <Badge tone={STATUS_TONE[entry.status as JournalEntryStatus] ?? "neutral"}>
                        {JOURNAL_ENTRY_STATUS_LABELS[entry.status as JournalEntryStatus] ?? entry.status}
                      </Badge>
                      {href ? (
                        <Link href={href} className="text-xs font-medium hover:underline" style={{ color: "var(--text-muted)" }}>
                          Ver comprobante
                        </Link>
                      ) : null}
                    </div>
                  </div>

                  <table className="w-full text-xs">
                    <tbody>
                      {entry.lines.map((line) => (
                        <tr key={line.id}>
                          <td className="py-0.5 pr-3" style={{ color: "var(--text-muted)" }}>
                            {line.accountCode} · {line.accountName}
                            {line.memo ? (
                              <span style={{ color: "var(--text-subtle)" }}> — {line.memo}</span>
                            ) : null}
                          </td>
                          <td className="tnum w-28 py-0.5 text-right">
                            {line.debitCents > 0 ? formatMoney(line.debitCents) : ""}
                          </td>
                          <td className="tnum w-28 py-0.5 text-right">
                            {line.creditCents > 0 ? formatMoney(line.creditCents) : ""}
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <td className="pt-0.5 text-right text-[11px] font-medium" style={{ color: "var(--text-subtle)" }}>
                          Total
                        </td>
                        <td className="tnum pt-0.5 text-right text-[11px] font-medium">
                          {formatMoney(debit)}
                        </td>
                        <td className="tnum pt-0.5 text-right text-[11px] font-medium">
                          {formatMoney(debit)}
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  {canVoid && entry.sourceType === "MANUAL" && entry.status === "POSTED" ? (
                    <div className="mt-2">
                      <VoidEntryForm entryId={entry.id} />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {pageCount > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <span style={{ color: "var(--text-muted)" }}>
            Pagina {current} de {pageCount}
          </span>
          <div className="flex gap-2">
            {current > 1 ? (
              <LinkButton href={`/contabilidad?vista=diario&pagina=${current - 1}`} size="sm" variant="secondary">
                Anterior
              </LinkButton>
            ) : null}
            {current < pageCount ? (
              <LinkButton href={`/contabilidad?vista=diario&pagina=${current + 1}`} size="sm" variant="secondary">
                Siguiente
              </LinkButton>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
