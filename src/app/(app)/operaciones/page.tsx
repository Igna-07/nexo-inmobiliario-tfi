import type { Metadata } from "next";
import Link from "next/link";
import { Handshake, Plus, Search } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { getDealStats, listDeals } from "@/backend/services/sales/deals";
import { formatMoney } from "@/shared/utils/money";
import { formatDate } from "@/shared/utils/dates";
import { dealDisplay } from "@/frontend/utils/display";
import {
  DEAL_STATUS_LABELS,
  DEAL_STATUSES,
  LISTING_OPERATION_LABELS,
  LISTING_OPERATIONS,
  type ListingOperation,
} from "@/shared/domain/enums";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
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

export const metadata: Metadata = { title: "Operaciones" };

/** Lista de importes por moneda, uno debajo del otro. Nunca se suman monedas distintas. */
function ByCurrency({ amounts }: { amounts: Record<string, number> }) {
  const entries = Object.entries(amounts);
  if (entries.length === 0) {
    return <span style={{ color: "var(--text-subtle)" }}>—</span>;
  }
  return (
    <div className="space-y-0.5">
      {entries.map(([currency, cents]) => (
        <div key={currency}>{formatMoney(cents, { currency, hideDecimals: true })}</div>
      ))}
    </div>
  );
}

export default async function OperacionesPage({
  searchParams,
}: PageProps<"/operaciones">) {
  const session = await requireStaff();
  const params = await searchParams;

  const status = typeof params.estado === "string" ? params.estado : "abiertas";
  const operation = typeof params.operacion === "string" ? params.operacion : "todas";
  const search = typeof params.q === "string" ? params.q : "";

  const [deals, stats] = await Promise.all([
    listDeals(session.orgId, { status, operation, search }),
    getDealStats(session.orgId),
  ]);

  return (
    <>
      <PageHeader
        title="Operaciones"
        subtitle="Reservas, boletos, escrituras y comisiones"
        action={
          <LinkButton href="/operaciones/nueva" variant="primary">
            <Plus size={15} />
            Nueva operacion
          </LinkButton>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Reservas activas" value={stats.activeReserved} tone="warn" />
        <Stat label="Boletos firmados" value={stats.signedCount} tone="accent" />
        <Stat
          label="Cerradas este mes"
          value={stats.closedThisMonth}
          hint={`${stats.fallenThisMonth} caidas en el mes`}
          tone="ok"
        />
        <Stat
          label="Honorarios en curso"
          value={<ByCurrency amounts={stats.feesInProgressByCurrency} />}
          hint="Reservado + firmado, por moneda"
          tone="accent"
        />
      </div>

      <Card className="mb-6">
        <CardHeader
          title="Honorarios cerrados este mes"
          subtitle="Por moneda: USD y ARS no se suman entre si"
        />
        <CardBody>
          <ByCurrency amounts={stats.feesClosedThisMonthByCurrency} />
        </CardBody>
      </Card>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1.5">
          {[{ key: "abiertas", label: "Abiertas" }, { key: "todas", label: "Todas" }, ...DEAL_STATUSES.map((s) => ({ key: s, label: DEAL_STATUS_LABELS[s] }))].map(
            (f) => {
              const active = status === f.key;
              return (
                <Link
                  key={f.key}
                  href={`/operaciones?estado=${f.key}${operation !== "todas" ? `&operacion=${operation}` : ""}`}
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
            },
          )}

          <span className="mx-1 w-px" style={{ background: "var(--border)" }} />

          {[{ key: "todas", label: "Venta y alquiler" }, ...LISTING_OPERATIONS.map((o) => ({ key: o, label: LISTING_OPERATION_LABELS[o] }))].map(
            (f) => {
              const active = operation === f.key;
              return (
                <Link
                  key={f.key}
                  href={`/operaciones?estado=${status}&operacion=${f.key}`}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                    !active && "hover:bg-[var(--surface-2)]",
                  )}
                  style={
                    active
                      ? { background: "var(--info-soft)", color: "var(--info)" }
                      : { color: "var(--text-muted)" }
                  }
                >
                  {f.label}
                </Link>
              );
            },
          )}
        </nav>

        <form className="relative">
          <input type="hidden" name="estado" value={status} />
          <input type="hidden" name="operacion" value={operation} />
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: "var(--text-subtle)" }}
          />
          <input
            name="q"
            defaultValue={search}
            placeholder="Numero, comprador o publicacion"
            className="h-9 w-72 rounded-lg border bg-[var(--surface)] pl-9 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
            style={{ borderColor: "var(--border-strong)" }}
          />
        </form>
      </div>

      <Card>
        {deals.length === 0 ? (
          <EmptyState
            title="No hay operaciones que coincidan"
            description="Cargá la primera o cambiá el filtro."
            icon={<Handshake size={28} />}
            action={
              <LinkButton href="/operaciones/nueva" variant="primary">
                <Plus size={15} />
                Nueva operacion
              </LinkButton>
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Operacion</Th>
                <Th>Publicacion</Th>
                <Th>Comprador</Th>
                <Th align="right">Precio</Th>
                <Th align="right">Honorarios</Th>
                <Th>Agente</Th>
                <Th>Estado</Th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => {
                const dd = dealDisplay(d.status);
                return (
                  <Tr key={d.id}>
                    <Td>
                      <Link href={`/operaciones/${d.id}`} className="text-[13px] font-medium hover:underline">
                        {d.number}
                      </Link>
                      <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                        {LISTING_OPERATION_LABELS[d.operation as ListingOperation]} · {formatDate(d.createdAt)}
                      </p>
                    </Td>

                    <Td>
                      <p className="text-[13px]">{d.listingCode}</p>
                      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {d.propertyName} {d.unitLabel}
                      </p>
                    </Td>

                    <Td>
                      <span className="text-[13px]">{d.buyerName}</span>
                    </Td>

                    <Td align="right">
                      <Money className="text-[13px]">
                        {formatMoney(d.priceCents, { currency: d.currency, hideDecimals: true })}
                      </Money>
                    </Td>

                    <Td align="right">
                      <Money className="text-[13px]" tone="accent">
                        {formatMoney(d.feeCents, { currency: d.currency, hideDecimals: true })}
                      </Money>
                    </Td>

                    <Td>
                      <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {d.agentName ?? "sin asignar"}
                      </span>
                    </Td>

                    <Td>
                      <Badge tone={dd.tone}>{dd.label}</Badge>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
