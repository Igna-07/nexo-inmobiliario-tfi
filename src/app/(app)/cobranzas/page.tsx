import type { Metadata } from "next";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { listLeases } from "@/backend/services/rentals/leases";
import { formatMoney } from "@/shared/utils/money";
import {
  currentPeriod,
  daysBetween,
  formatDate,
  formatPeriod,
  today,
} from "@/shared/utils/dates";
import { invoiceDisplay } from "@/frontend/utils/display";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  Money,
  LinkButton,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
  cn,
} from "@/frontend/components/ui";
import { PaymentPanel } from "./payment-panel";
import { BillingRunButton } from "./billing-run";

export const metadata: Metadata = { title: "Cobranzas" };

const FILTERS = [
  { key: "pendientes", label: "Pendientes" },
  { key: "vencidas", label: "Vencidas" },
  { key: "mes", label: "Del mes" },
  { key: "todas", label: "Todas" },
] as const;

export default async function CobranzasPage({
  searchParams,
}: PageProps<"/cobranzas">) {
  const session = await requireStaff();
  const params = await searchParams;

  const filtro =
    typeof params.filtro === "string" ? params.filtro : "pendientes";
  const preselected =
    typeof params.contrato === "string" ? params.contrato : undefined;

  const now = today();
  const period = currentPeriod();

  const where: Record<string, unknown> = { orgId: session.orgId };
  if (filtro === "pendientes") {
    where.status = { in: ["ISSUED", "PARTIAL", "OVERDUE"] };
  } else if (filtro === "vencidas") {
    where.status = "OVERDUE";
  } else if (filtro === "mes") {
    where.periodYear = period.year;
    where.periodMonth = period.month;
    where.status = { not: "VOID" };
  } else {
    where.status = { not: "VOID" };
  }

  // Paginado: 50 filas por pagina. El numero de pagina viaja en la URL para
  // que se pueda compartir un link a una pagina puntual y para que "atras" del
  // navegador funcione como se espera.
  const PAGE_SIZE = 50;
  const paginaRaw = typeof params.pagina === "string" ? parseInt(params.pagina, 10) : 1;
  const pagina = Number.isFinite(paginaRaw) && paginaRaw > 0 ? paginaRaw : 1;

  const [invoices, invoiceCount, leases, totals, overdueTotals] = await Promise.all([
    db.invoice.findMany({
      where,
      select: {
        id: true,
        number: true,
        periodYear: true,
        periodMonth: true,
        dueDate: true,
        totalCents: true,
        paidCents: true,
        punitiveCents: true,
        status: true,
        lease: {
          select: {
            id: true,
            number: true,
            unit: {
              select: { label: true, property: { select: { name: true } } },
            },
            parties: {
              where: { role: "TENANT" },
              orderBy: { isPrimary: "desc" },
              take: 1,
              select: { contact: { select: { displayName: true } } },
            },
          },
        },
      },
      orderBy: [{ dueDate: "asc" }],
      skip: (pagina - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),

    db.invoice.count({ where }),

    listLeases(session.orgId, {}),

    db.invoice.aggregate({
      where: {
        orgId: session.orgId,
        status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] },
      },
      _sum: { totalCents: true, paidCents: true, punitiveCents: true },
      _count: { _all: true },
    }),

    // Aparte del listado paginado: el cartel "Vencido" tiene que reflejar toda
    // la cartera, no solo la pagina que se esta mirando.
    db.invoice.aggregate({
      where: { orgId: session.orgId, status: "OVERDUE" },
      _sum: { totalCents: true, paidCents: true },
      _count: { _all: true },
    }),
  ]);

  const pendingCents =
    Number(totals._sum.totalCents ?? BigInt(0)) -
    Number(totals._sum.paidCents ?? BigInt(0));

  const overdueCents =
    Number(overdueTotals._sum.totalCents ?? BigInt(0)) -
    Number(overdueTotals._sum.paidCents ?? BigInt(0));
  const overdueCount = overdueTotals._count._all;

  const totalPages = Math.max(Math.ceil(invoiceCount / PAGE_SIZE), 1);

  const money = (c: number) => formatMoney(c, { hideDecimals: true });

  return (
    <>
      <PageHeader
        title="Cobranzas"
        subtitle={`${totals._count._all} cuotas pendientes · ${money(pendingCents)} por cobrar`}
        action={
          <div className="flex items-center gap-2">
            <LinkButton href="/cobranzas/conciliacion" variant="secondary">
              Conciliar con el banco
            </LinkButton>
            <BillingRunButton period={period} />
          </div>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Por cobrar"
          value={money(pendingCents)}
          hint={`${totals._count._all} cuotas`}
          tone={pendingCents > 0 ? "warn" : "ok"}
        />
        <Stat
          label="Vencido"
          value={money(overdueCents)}
          hint={`${overdueCount} cuotas en mora`}
          tone={overdueCount > 0 ? "danger" : "ok"}
        />
        <Stat
          label="Punitorios devengados"
          value={money(Number(totals._sum.punitiveCents ?? BigInt(0)))}
          hint="Ingreso de la inmobiliaria"
          tone="accent"
        />
        <Stat
          label="Periodo en curso"
          value={formatPeriod(period)}
          hint="Corrida de devengo"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <nav className="mb-4 flex flex-wrap gap-1.5">
            {FILTERS.map((f) => {
              const active = filtro === f.key;
              return (
                <Link
                  key={f.key}
                  href={`/cobranzas?filtro=${f.key}`}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                    !active && "hover:bg-[var(--surface-2)]",
                  )}
                  style={
                    active
                      ? {
                          background: "var(--accent-soft)",
                          color: "var(--accent-text)",
                        }
                      : { color: "var(--text-muted)" }
                  }
                >
                  {f.label}
                </Link>
              );
            })}
          </nav>

          <Card>
            <CardHeader
              title="Cuotas"
              subtitle={`${invoiceCount} resultado${invoiceCount === 1 ? "" : "s"}`}
            />
            {invoices.length === 0 ? (
              <EmptyState
                title="No hay cuotas para mostrar"
                description="Proba con otro filtro o corre el devengo del mes."
                icon={<Wallet size={28} />}
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Cuota</Th>
                    <Th>Inquilino</Th>
                    <Th align="right">Vence</Th>
                    <Th align="right">Total</Th>
                    <Th align="right">Saldo</Th>
                    <Th>Estado</Th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => {
                    const t = Number(inv.totalCents);
                    const p = Number(inv.paidCents);
                    const saldo = Math.max(t - p, 0);
                    const d = invoiceDisplay(inv.status);
                    const late = daysBetween(inv.dueDate, now);

                    return (
                      <Tr key={inv.id}>
                        <Td>
                          <Link
                            href={`/contratos/${inv.lease.id}`}
                            className="tnum text-[13px] font-medium hover:underline"
                          >
                            {inv.number}
                          </Link>
                          <p
                            className="text-xs"
                            style={{ color: "var(--text-subtle)" }}
                          >
                            {formatPeriod({
                              year: inv.periodYear,
                              month: inv.periodMonth,
                            })}
                          </p>
                        </Td>
                        <Td>
                          <p className="text-[13px]">
                            {inv.lease.parties[0]?.contact.displayName ?? "—"}
                          </p>
                          <p
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {inv.lease.unit.property.name} {inv.lease.unit.label}
                          </p>
                        </Td>
                        <Td align="right">
                          <span className="tnum text-[13px]">
                            {formatDate(inv.dueDate)}
                          </span>
                          {saldo > 0 && late > 0 ? (
                            <p
                              className="tnum text-xs"
                              style={{ color: "var(--danger)" }}
                            >
                              {late} d de mora
                            </p>
                          ) : null}
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]">{money(t)}</Money>
                          {Number(inv.punitiveCents) > 0 ? (
                            <p
                              className="tnum text-xs"
                              style={{ color: "var(--danger)" }}
                            >
                              +{money(Number(inv.punitiveCents))} punit.
                            </p>
                          ) : null}
                        </Td>
                        <Td align="right">
                          {saldo > 0 ? (
                            <Money
                              className="text-[13px] font-medium"
                              tone={late > 0 ? "danger" : "warn"}
                            >
                              {money(saldo)}
                            </Money>
                          ) : (
                            <span className="text-xs" style={{ color: "var(--ok)" }}>
                              cobrada
                            </span>
                          )}
                        </Td>
                        <Td>
                          <Badge tone={d.tone}>{d.label}</Badge>
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}

            {totalPages > 1 ? (
              <div
                className="flex items-center justify-between border-t px-5 py-3 text-xs"
                style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
              >
                <span>
                  Pagina {pagina} de {totalPages}
                </span>
                <div className="flex gap-3">
                  {pagina > 1 ? (
                    <Link
                      href={`/cobranzas?filtro=${filtro}&pagina=${pagina - 1}`}
                      className="font-medium hover:underline"
                    >
                      &larr; Anterior
                    </Link>
                  ) : (
                    <span style={{ color: "var(--text-subtle)" }}>&larr; Anterior</span>
                  )}
                  {pagina < totalPages ? (
                    <Link
                      href={`/cobranzas?filtro=${filtro}&pagina=${pagina + 1}`}
                      className="font-medium hover:underline"
                    >
                      Siguiente &rarr;
                    </Link>
                  ) : (
                    <span style={{ color: "var(--text-subtle)" }}>Siguiente &rarr;</span>
                  )}
                </div>
              </div>
            ) : null}
          </Card>
        </div>

        {/* Registro de cobro */}
        <div>
          <PaymentPanel
            leases={leases
              .filter((l) => l.balanceCents > 0 || l.status === "ACTIVE")
              .map((l) => ({
                id: l.id,
                label: `${l.number} · ${l.propertyName} ${l.unitLabel} · ${l.tenantName}`,
                balanceCents: l.balanceCents,
              }))}
            preselectedLeaseId={preselected}
            defaultDate={now.toISOString().slice(0, 10)}
          />
        </div>
      </div>
    </>
  );
}
