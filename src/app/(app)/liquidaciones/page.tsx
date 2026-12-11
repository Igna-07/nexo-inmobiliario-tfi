import type { Metadata } from "next";
import Link from "next/link";
import { Printer, Receipt } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { findOwnersToSettle } from "@/backend/services/finance/settlements";
import { formatMoney, sumBy } from "@/shared/utils/money";
import {
  addPeriods,
  currentPeriod,
  formatDate,
  formatPeriod,
} from "@/shared/utils/dates";
import { settlementDisplay } from "@/frontend/utils/display";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";
import { VoidForm } from "@/frontend/components/void-form";
import { SettlementRunPanel } from "./run-panel";
import { voidSettlementAction } from "@/backend/actions/liquidaciones";

export const metadata: Metadata = { title: "Liquidaciones" };

export default async function LiquidacionesPage({
  searchParams,
}: PageProps<"/liquidaciones">) {
  const session = await requireStaff();
  const params = await searchParams;

  // Por defecto se trabaja sobre el mes anterior: la rendicion de un periodo se
  // hace cuando el periodo ya cerro y se sabe cuanto entro de verdad.
  const defaultPeriod = addPeriods(currentPeriod(), -1);
  const year = Number(params.anio) || defaultPeriod.year;
  const month = Number(params.mes) || defaultPeriod.month;
  const period = { year, month };

  const [settlements, pending, totals] = await Promise.all([
    db.ownerSettlement.findMany({
      where: { orgId: session.orgId },
      select: {
        id: true,
        number: true,
        periodYear: true,
        periodMonth: true,
        issueDate: true,
        grossCents: true,
        commissionCents: true,
        deductionCents: true,
        netCents: true,
        status: true,
        paidAt: true,
        notes: true,
        owner: { select: { id: true, displayName: true, bankCbu: true } },
        _count: { select: { lines: true } },
      },
      orderBy: [
        { periodYear: "desc" },
        { periodMonth: "desc" },
        { number: "desc" },
      ],
      take: 60,
    }),

    findOwnersToSettle({ orgId: session.orgId, period }),

    db.ownerSettlement.aggregate({
      where: { orgId: session.orgId, status: { in: ["ISSUED", "PAID"] } },
      _sum: { grossCents: true, commissionCents: true, netCents: true },
    }),
  ]);

  const money = (c: number) => formatMoney(c, { hideDecimals: true });

  const unpaid = settlements.filter((s) => s.status === "ISSUED");

  return (
    <>
      <PageHeader
        title="Liquidaciones"
        subtitle="Rendicion mensual a propietarios sobre lo efectivamente cobrado"
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Pendiente de rendir"
          value={money(sumBy(pending, (p) => p.pendingCents))}
          hint={`${pending.length} propietarios en ${formatPeriod(period)}`}
          tone={pending.length > 0 ? "warn" : "ok"}
        />
        <Stat
          label="Emitidas sin pagar"
          value={money(sumBy(unpaid, (s) => Number(s.netCents)))}
          hint={`${unpaid.length} liquidaciones`}
          tone={unpaid.length > 0 ? "info" : "ok"}
        />
        <Stat
          label="Rendido historico"
          value={money(Number(totals._sum.netCents ?? BigInt(0)))}
          hint="Neto girado a propietarios"
        />
        <Stat
          label="Honorarios historicos"
          value={money(Number(totals._sum.commissionCents ?? BigInt(0)))}
          hint="Retenidos por la inmobiliaria"
          tone="accent"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Card>
            <CardHeader
              title="Liquidaciones emitidas"
              subtitle={`${settlements.length} mas recientes`}
            />
            {settlements.length === 0 ? (
              <EmptyState
                title="Todavia no se emitio ninguna liquidacion"
                description="Genera la primera desde el panel de la derecha."
                icon={<Receipt size={28} />}
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Liquidacion</Th>
                    <Th>Propietario</Th>
                    <Th align="right">Bruto</Th>
                    <Th align="right">Honorarios</Th>
                    <Th align="right">Descuentos</Th>
                    <Th align="right">Neto</Th>
                    <Th>Estado</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {settlements.map((s) => {
                    const d = settlementDisplay(s.status);
                    const gross = Number(s.grossCents);
                    const commission = Number(s.commissionCents);
                    const rate = gross > 0 ? commission / gross : 0;

                    return (
                      <Tr key={s.id}>
                        <Td>
                          <span className="tnum text-[13px] font-medium">
                            {s.number}
                          </span>
                          <p
                            className="text-xs"
                            style={{ color: "var(--text-subtle)" }}
                          >
                            {formatPeriod({
                              year: s.periodYear,
                              month: s.periodMonth,
                            })}
                            {" · "}
                            {formatDate(s.issueDate)}
                          </p>
                        </Td>
                        <Td>
                          <p className="text-[13px]">{s.owner.displayName}</p>
                          <p
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {s._count.lines} conceptos
                          </p>
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]">{money(gross)}</Money>
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]" tone="accent">
                            −{money(commission)}
                          </Money>
                          <p
                            className="tnum text-xs"
                            style={{ color: "var(--text-subtle)" }}
                          >
                            {(rate * 100).toFixed(1)}%
                          </p>
                        </Td>
                        <Td align="right">
                          {Number(s.deductionCents) > 0 ? (
                            <Money className="text-[13px]" tone="warn">
                              −{money(Number(s.deductionCents))}
                            </Money>
                          ) : (
                            <span
                              className="text-xs"
                              style={{ color: "var(--text-subtle)" }}
                            >
                              —
                            </span>
                          )}
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px] font-semibold">
                            {money(Number(s.netCents))}
                          </Money>
                        </Td>
                        <Td>
                          <Badge tone={d.tone}>{d.label}</Badge>
                          {s.paidAt ? (
                            <p
                              className="tnum mt-0.5 text-xs"
                              style={{ color: "var(--text-subtle)" }}
                            >
                              {formatDate(s.paidAt)}
                            </p>
                          ) : null}
                          {s.status === "VOID" && s.notes ? (
                            <p
                              className="mt-0.5 text-xs"
                              style={{ color: "var(--danger)" }}
                            >
                              {s.notes.replace(/^ANULADA:\s*/, "")}
                            </p>
                          ) : null}
                        </Td>

                        <Td align="right">
                          <div className="flex flex-col items-end gap-1.5">
                            <Link
                              href={`/liquidaciones/${s.id}`}
                              className="inline-flex items-center gap-1 text-xs font-medium"
                              style={{ color: "var(--text-muted)" }}
                            >
                              <Printer size={12} />
                              Imprimir
                            </Link>
                            {s.status === "ISSUED" ? (
                              <VoidForm
                                action={voidSettlementAction}
                                hiddenFields={{ settlementId: s.id }}
                                triggerLabel="Anular"
                                confirmLabel="Confirmar anulacion"
                                placeholder="Por que se anula esta liquidacion"
                              />
                            ) : null}
                          </div>
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        <div>
          <SettlementRunPanel
            period={period}
            pending={pending.map((p) => ({
              ownerId: p.ownerId,
              ownerName: p.ownerName,
              pendingCents: p.pendingCents,
            }))}
          />
        </div>
      </div>
    </>
  );
}
