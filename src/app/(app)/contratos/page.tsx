import type { Metadata } from "next";
import Link from "next/link";
import { FileSignature, Plus, Search } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { listLeases, getLeaseTotals } from "@/backend/services/rentals/leases";
import { formatMoney } from "@/shared/utils/money";
import { daysBetween, formatDate, today } from "@/shared/utils/dates";
import { leaseDisplay } from "@/frontend/utils/display";
import {
  Badge,
  Card,
  EmptyState,
  LinkButton,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
  cn,
} from "@/frontend/components/ui";

export const metadata: Metadata = { title: "Contratos" };

const FILTERS = [
  { key: "", label: "Todos" },
  { key: "ajuste", label: "Con ajuste pendiente" },
  { key: "deuda", label: "Con deuda vencida" },
  { key: "vence", label: "Vencen en 90 dias" },
] as const;

export default async function ContratosPage({
  searchParams,
}: PageProps<"/contratos">) {
  const session = await requireStaff();
  const params = await searchParams;

  const focus = typeof params.filtro === "string" ? params.filtro : "";
  const search = typeof params.q === "string" ? params.q : "";

  const [leases, totals] = await Promise.all([
    listLeases(session.orgId, { focus, search }),
    getLeaseTotals(session.orgId),
  ]);

  const now = today();
  const money = (c: number) => formatMoney(c, { hideDecimals: true });

  return (
    <>
      <PageHeader
        title="Contratos"
        subtitle={`${totals.active} vigentes de ${totals.total} · ${money(totals.monthlyRentCents)} de alquiler mensual`}
        action={
          <LinkButton href="/contratos/nuevo" variant="primary">
            <Plus size={15} />
            Nuevo contrato
          </LinkButton>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Vigentes" value={totals.active} hint={`${totals.total} en total`} />
        <Stat
          label="Alquiler mensual"
          value={money(totals.monthlyRentCents)}
          hint="Suma de contratos vigentes"
          tone="accent"
        />
        <Stat
          label="Ajustes pendientes"
          value={totals.pendingAdjustments}
          hint="Vencidos o del proximo mes"
          tone={totals.pendingAdjustments > 0 ? "warn" : undefined}
        />
        <Stat
          label="Con deuda vencida"
          value={totals.withDebt}
          hint={money(totals.overdueCents)}
          tone={totals.withDebt > 0 ? "danger" : "ok"}
        />
      </div>

      {/* Filtros y busqueda. Se hacen por URL y no por estado del cliente para
          que un filtro concreto sea un enlace que se puede compartir. */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const active = focus === f.key;
            const href = f.key ? `/contratos?filtro=${f.key}` : "/contratos";
            return (
              <Link
                key={f.key || "todos"}
                href={href}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  !active && "hover:bg-[var(--surface-2)]",
                )}
                style={
                  active
                    ? { background: "var(--accent-soft)", color: "var(--accent-text)" }
                    : { color: "var(--text-muted)" }
                }
              >
                {f.label}
              </Link>
            );
          })}
        </nav>

        <form className="relative">
          {focus ? <input type="hidden" name="filtro" value={focus} /> : null}
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: "var(--text-subtle)" }}
          />
          <input
            name="q"
            defaultValue={search}
            placeholder="Buscar contrato, unidad o inquilino"
            className="h-9 w-72 rounded-lg border bg-[var(--surface)] pl-9 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
            style={{ borderColor: "var(--border-strong)" }}
          />
        </form>
      </div>

      <Card>
        {leases.length === 0 ? (
          <EmptyState
            title="No hay contratos que coincidan"
            description={
              search || focus
                ? "Proba quitando el filtro o cambiando la busqueda."
                : "Todavia no se cargo ningun contrato en el sistema."
            }
            icon={<FileSignature size={28} />}
            action={
              <LinkButton href="/contratos/nuevo" variant="primary">
                <Plus size={15} />
                Crear el primero
              </LinkButton>
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Contrato</Th>
                <Th>Unidad</Th>
                <Th>Inquilino</Th>
                <Th align="right">Alquiler</Th>
                <Th>Ajuste</Th>
                <Th align="right">Vence</Th>
                <Th align="right">Deuda</Th>
                <Th>Estado</Th>
              </tr>
            </thead>
            <tbody>
              {leases.map((l) => {
                const daysToEnd = daysBetween(now, l.endDate);
                const daysToAdj = l.nextAdjustmentDate
                  ? daysBetween(now, l.nextAdjustmentDate)
                  : null;
                const status = leaseDisplay(l.status);
                const growth =
                  l.baseRentCents > 0
                    ? l.currentRentCents / l.baseRentCents - 1
                    : 0;

                return (
                  <Tr key={l.id}>
                    <Td>
                      <Link
                        href={`/contratos/${l.id}`}
                        className="tnum text-[13px] font-medium hover:underline"
                      >
                        {l.number}
                      </Link>
                      <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                        desde {formatDate(l.startDate)}
                      </p>
                    </Td>

                    <Td>
                      <p className="text-[13px]">{l.propertyName}</p>
                      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {l.unitLabel}
                      </p>
                    </Td>

                    <Td>
                      <span className="text-[13px]">{l.tenantName}</span>
                    </Td>

                    <Td align="right">
                      <Money className="text-[13px] font-medium">
                        {money(l.currentRentCents)}
                      </Money>
                      {growth > 0 ? (
                        <p
                          className="tnum text-xs"
                          style={{ color: "var(--text-subtle)" }}
                        >
                          +{(growth * 100).toFixed(0)}% acum.
                        </p>
                      ) : null}
                    </Td>

                    <Td>
                      {l.adjustmentIndex === "NONE" ? (
                        <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                          sin ajuste
                        </span>
                      ) : (
                        <div className="flex flex-col items-start gap-1">
                          <Badge tone="info">{l.adjustmentIndex}</Badge>
                          {daysToAdj !== null ? (
                            <span
                              className="tnum text-xs"
                              style={{
                                color:
                                  daysToAdj < 0
                                    ? "var(--danger)"
                                    : daysToAdj <= 30
                                      ? "var(--warn)"
                                      : "var(--text-subtle)",
                              }}
                            >
                              {daysToAdj < 0
                                ? `vencido hace ${Math.abs(daysToAdj)} d`
                                : `en ${daysToAdj} d`}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </Td>

                    <Td align="right">
                      <span className="tnum text-[13px]">{formatDate(l.endDate)}</span>
                      <p
                        className="tnum text-xs"
                        style={{
                          color:
                            daysToEnd < 90 ? "var(--warn)" : "var(--text-subtle)",
                        }}
                      >
                        {daysToEnd < 0
                          ? "vencido"
                          : `${Math.round(daysToEnd / 30)} meses`}
                      </p>
                    </Td>

                    <Td align="right">
                      {l.balanceCents > 0 ? (
                        <>
                          <Money
                            tone={l.overdueCents > 0 ? "danger" : "warn"}
                            className="text-[13px] font-medium"
                          >
                            {money(l.balanceCents)}
                          </Money>
                          {l.overdueCents > 0 &&
                          l.overdueCents !== l.balanceCents ? (
                            <p
                              className="tnum text-xs"
                              style={{ color: "var(--text-subtle)" }}
                            >
                              {money(l.overdueCents)} vencida
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--ok)" }}>
                          al dia
                        </span>
                      )}
                    </Td>

                    <Td>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <p className="mt-3 text-xs" style={{ color: "var(--text-subtle)" }}>
        {leases.length} {leases.length === 1 ? "contrato" : "contratos"}
      </p>
    </>
  );
}
