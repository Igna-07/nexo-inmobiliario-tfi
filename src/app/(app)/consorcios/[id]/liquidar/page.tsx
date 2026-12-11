import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { nextPeriod, previewLiquidation } from "@/backend/services/consortium/consortium";
import { formatMoney, formatRate, toCents } from "@/shared/utils/money";
import { formatDate, formatPeriod, type Period } from "@/shared/utils/dates";
import { CONSORTIUM_EXPENSE_CATEGORIES, CONSORTIUM_EXPENSE_CATEGORY_LABELS } from "@/shared/domain/enums";
import { Alert, Card, CardBody, CardHeader, Money, PageHeader, Table, Td, Th, Tr } from "@/frontend/components/ui";
import { IssueForm } from "./issue-form";

export const metadata: Metadata = { title: "Liquidar expensas" };

/** Lee "2026-03" del querystring, o null si no vino o esta mal formado. */
function readPeriodParam(value: unknown): Period | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year: Number(match[1]), month };
}

export default async function LiquidarConsorcioPage({
  params,
  searchParams,
}: PageProps<"/consorcios/[id]/liquidar">) {
  const session = await requireStaff();
  const { id } = await params;
  const sp = await searchParams;

  const period = readPeriodParam(sp.periodo) ?? (await nextPeriod(id));
  const preview = await previewLiquidation(session.orgId, id, period);
  if (!preview) notFound();

  const { consortium, computed, cash, reserve, problems } = preview;
  const money = (c: number) => formatMoney(c);
  const monthValue = `${period.year}-${String(period.month).padStart(2, "0")}`;

  const chargesByUnit = new Map(computed.charges.map((c) => [c.unitId, c]));
  const ufRows = preview.units.map((u) => {
    const c = chargesByUnit.get(u.id);
    return {
      id: u.id,
      label: u.label,
      coefficientPct: u.coefficientPct,
      previousBalanceCents: c?.previousBalanceCents ?? u.balanceCents,
      interestCents: c?.interestCents ?? 0,
      ordinaryCents: c?.ordinaryCents ?? 0,
      extraordinaryCents: c?.extraordinaryCents ?? 0,
      reserveCents: c?.reserveCents ?? 0,
      chargeCents: c?.chargeCents ?? 0,
    };
  });

  const byCategory = CONSORTIUM_EXPENSE_CATEGORIES.map((category) => ({
    category,
    items: preview.expenses.filter((e) => e.category === category),
    subtotalCents: preview.expenses
      .filter((e) => e.category === category)
      .reduce((a, e) => a + toCents(e.amountCents), 0),
  })).filter((g) => g.items.length > 0);

  return (
    <>
      <Link
        href={`/consorcios/${id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {consortium.name}
      </Link>

      <PageHeader title="Liquidar expensas" subtitle={`${consortium.name} · ${formatPeriod(period)}`} />

      <form method="get" className="mb-6 flex items-end gap-3">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium">Periodo</span>
          <input
            type="month"
            name="periodo"
            defaultValue={monthValue}
            className="block rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
            style={{ borderColor: "var(--border-strong)" }}
          />
        </label>
        <button
          type="submit"
          className="h-9 rounded-lg border px-3.5 text-sm font-medium hover:bg-[var(--surface-2)]"
          style={{ borderColor: "var(--border-strong)" }}
        >
          Cambiar
        </button>
      </form>

      {problems.length > 0 ? (
        <div className="mb-6 space-y-2">
          {problems.map((p) => (
            <Alert key={p} tone="danger">
              {p}
            </Alert>
          ))}
        </div>
      ) : null}

      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader title="Totales del mes" />
            <CardBody>
              <dl className="space-y-2 text-sm">
                <Row label="Expensas ordinarias" value={money(computed.ordinaryCents)} />
                <Row label="Expensas extraordinarias" value={money(computed.extraordinaryCents)} />
                <Row label="Fondo de reserva" value={money(computed.reserveCents)} />
                <Row label="Intereses por mora" value={money(computed.interestCents)} />
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Rendicion de caja" />
            <CardBody>
              <dl className="space-y-2 text-sm">
                <Row label="Saldo anterior" value={money(cash.openingCents)} />
                <Row label="+ Cobranzas" value={money(cash.inCents)} />
                <Row label="− Gastos pagados" value={money(cash.outCents)} />
                <Row label="Saldo final" value={money(cash.closingCents)} emphasis />
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Fondo de reserva" />
            <CardBody>
              <dl className="space-y-2 text-sm">
                <Row label="Saldo anterior" value={money(reserve.openingCents)} />
                <Row label="+ Aporte del mes" value={money(reserve.contributionCents)} />
                <Row label="− Usado" value={money(reserve.usedCents)} />
                <Row label="Saldo final" value={money(reserve.closingCents)} emphasis />
              </dl>
            </CardBody>
          </Card>
        </div>

        <Card>
          <CardHeader title="Gastos del periodo" subtitle={`${preview.expenses.length} cargados`} />
          {byCategory.length === 0 ? (
            <CardBody>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                No hay gastos cargados para este periodo.
              </p>
            </CardBody>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Rubro / descripcion</Th>
                  <Th>Fecha</Th>
                  <Th align="right">Importe</Th>
                </tr>
              </thead>
              <tbody>
                {byCategory.map((g) => (
                  <Fragment key={g.category}>
                    <Tr>
                      <Td className="font-medium" colSpan={2}>
                        {CONSORTIUM_EXPENSE_CATEGORY_LABELS[g.category]}
                      </Td>
                      <Td align="right" className="font-medium">
                        <Money>{money(g.subtotalCents)}</Money>
                      </Td>
                    </Tr>
                    {g.items.map((e) => (
                      <Tr key={e.id}>
                        <Td>
                          <span className="pl-4 text-[13px]" style={{ color: "var(--text-muted)" }}>
                            {e.description}
                          </span>
                        </Td>
                        <Td>
                          <span className="tnum text-xs">{formatDate(e.date)}</span>
                        </Td>
                        <Td align="right">
                          <span className="tnum text-[13px]">{money(toCents(e.amountCents))}</span>
                        </Td>
                      </Tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card>
          <CardHeader title="Prorrateo por unidad funcional" />
          <Table>
            <thead>
              <tr>
                <Th>UF</Th>
                <Th align="right">Coef.</Th>
                <Th align="right">Saldo ant.</Th>
                <Th align="right">Interes</Th>
                <Th align="right">Ordin.</Th>
                <Th align="right">Extraord.</Th>
                <Th align="right">F. reserva</Th>
                <Th align="right">Total del mes</Th>
                <Th align="right">Total a pagar</Th>
              </tr>
            </thead>
            <tbody>
              {ufRows.map((u) => (
                <Tr key={u.id}>
                  <Td>
                    <span className="text-[13px]">{u.label}</span>
                  </Td>
                  <Td align="right">
                    <span className="tnum text-xs">{formatRate(u.coefficientPct / 100, 4)}</span>
                  </Td>
                  <Td align="right">
                    <span className="tnum text-[13px]">{money(u.previousBalanceCents)}</span>
                  </Td>
                  <Td align="right">
                    <span className="tnum text-[13px]">{money(u.interestCents)}</span>
                  </Td>
                  <Td align="right">
                    <span className="tnum text-[13px]">{money(u.ordinaryCents)}</span>
                  </Td>
                  <Td align="right">
                    <span className="tnum text-[13px]">{money(u.extraordinaryCents)}</span>
                  </Td>
                  <Td align="right">
                    <span className="tnum text-[13px]">{money(u.reserveCents)}</span>
                  </Td>
                  <Td align="right">
                    <span className="tnum text-[13px] font-medium">{money(u.chargeCents)}</span>
                  </Td>
                  <Td align="right">
                    <Money className="text-[13px] font-semibold">
                      {money(u.previousBalanceCents + u.chargeCents)}
                    </Money>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardBody className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-xl text-xs" style={{ color: "var(--text-muted)" }}>
              Al emitir, los gastos y cobros de arriba quedan sellados en esta liquidacion: dejan de estar
              disponibles para la proxima y no se pueden volver a editar salvo que se anule la liquidacion.
            </p>
            <IssueForm consortiumId={id} year={period.year} month={period.month} disabled={problems.length > 0} />
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function Row({ label, value, emphasis }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt style={{ color: "var(--text-muted)" }}>{label}</dt>
      <dd className={emphasis ? "tnum font-semibold" : "tnum"}>{value}</dd>
    </div>
  );
}
