import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Circle, Printer } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { dealFees, getDeal } from "@/backend/services/sales/deals";
import { dealShares, teamCommission } from "@/backend/services/organization/team";
import { listStaffAgents } from "@/backend/services/sales/listings";
import { formatMoney, toCents } from "@/shared/utils/money";
import { formatDate } from "@/shared/utils/dates";
import { dealDisplay } from "@/frontend/utils/display";
import { LISTING_OPERATION_LABELS, type DealStatus, type ListingOperation } from "@/shared/domain/enums";
import { Badge, Card, CardBody, CardHeader, LinkButton, PageHeader } from "@/frontend/components/ui";
import { StatusPanel, TeamPanel } from "./panels";

export const metadata: Metadata = { title: "Operacion" };

export default async function OperacionPage({ params }: PageProps<"/operaciones/[id]">) {
  const session = await requireStaff();
  const { id } = await params;

  const [deal, org, agents] = await Promise.all([
    getDeal(session.orgId, id),
    db.organization.findUniqueOrThrow({
      where: { id: session.orgId },
      select: { defaultCaptorSharePct: true, defaultCloserSharePct: true },
    }),
    listStaffAgents(session.orgId),
  ]);
  if (!deal) notFound();

  const d = dealDisplay(deal.status);
  const priceCents = toCents(deal.priceCents);
  const fees = dealFees(priceCents, deal.buyerCommissionPct, deal.sellerCommissionPct);
  const money = (c: number) => formatMoney(c, { currency: deal.currency, hideDecimals: true });
  const shares = dealShares(deal, org);
  const split = teamCommission(fees.totalFeeCents, shares.captorPct, shares.closerPct);
  const canManageTeam = session.role === "ADMIN" || session.role === "MANAGER";

  const timeline = [
    { label: "Reserva", date: deal.createdAt, done: true },
    { label: "Boleto / contrato", date: deal.signingDate, done: deal.signingDate !== null },
    { label: "Escritura / entrega", date: deal.closingDate, done: deal.closingDate !== null },
  ];

  return (
    <>
      <Link
        href="/operaciones"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Operaciones
      </Link>

      <PageHeader
        title={deal.number}
        subtitle={`${LISTING_OPERATION_LABELS[deal.operation as ListingOperation]} · ${deal.listing.code} · ${deal.listing.unit.property.name} ${deal.listing.unit.label}`}
        action={
          <div className="flex items-center gap-2">
            <Badge tone={d.tone}>{d.label}</Badge>
            <LinkButton href={`/reserva/${deal.id}`} variant="secondary">
              <Printer size={14} />
              Imprimir reserva
            </LinkButton>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Datos" />
            <CardBody className="space-y-4">
              <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                <Item label="Comprador / inquilino" value={deal.buyer.displayName} />
                <Item label="Precio" value={money(priceCents)} />
                <Item
                  label="Sena"
                  value={
                    deal.depositCents !== null
                      ? `${money(toCents(deal.depositCents))}${deal.depositDate ? ` (${formatDate(deal.depositDate)})` : ""}`
                      : "—"
                  }
                />
                <Item label="Closer" value={deal.agent?.fullName ?? "sin asignar"} />
                <Item label="Captador" value={deal.captor?.fullName ?? "sin asignar"} />
                <Item
                  label="Prospecto de origen"
                  value={deal.lead ? deal.lead.fullName : "—"}
                />
                {deal.status === "FALLEN" ? (
                  <Item label="Motivo de la caida" value={deal.fallenReason ?? "—"} />
                ) : null}
              </dl>

              {deal.notes ? (
                <div className="border-t pt-3" style={{ borderColor: "var(--border)" }}>
                  <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                    Notas
                  </p>
                  <p className="mt-1 text-sm whitespace-pre-wrap">{deal.notes}</p>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Linea de tiempo" />
            <CardBody>
              <ol className="space-y-4">
                {timeline.map((t) => (
                  <li key={t.label} className="flex items-center gap-3">
                    {t.done ? (
                      <CheckCircle2 size={16} style={{ color: "var(--ok)" }} />
                    ) : (
                      <Circle size={16} style={{ color: "var(--text-subtle)" }} />
                    )}
                    <span className="text-sm font-medium">{t.label}</span>
                    <span className="tnum ml-auto text-xs" style={{ color: "var(--text-subtle)" }}>
                      {t.date ? formatDate(t.date) : "pendiente"}
                    </span>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Honorarios" subtitle="Calculados por punta sobre el precio" />
            <CardBody>
              <dl className="grid grid-cols-3 gap-3 text-xs">
                <Item
                  label={`Comprador (${deal.buyerCommissionPct ? (deal.buyerCommissionPct * 100).toFixed(2) : "0"}%)`}
                  value={money(fees.buyerFeeCents)}
                />
                <Item
                  label={`Vendedor (${deal.sellerCommissionPct ? (deal.sellerCommissionPct * 100).toFixed(2) : "0"}%)`}
                  value={money(fees.sellerFeeCents)}
                />
                <Item label="Total" value={money(fees.totalFeeCents)} />
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Comisiones del equipo"
              subtitle={`Sobre honorarios totales de ${money(fees.totalFeeCents)}`}
            />
            <CardBody>
              <TeamPanel
                dealId={deal.id}
                status={deal.status as DealStatus}
                currency={deal.currency}
                canManage={canManageTeam}
                agents={agents}
                captor={deal.captor}
                closer={deal.agent}
                captorSharePct={deal.captorSharePct}
                closerSharePct={deal.closerSharePct}
                effectiveCaptorPct={shares.captorPct}
                effectiveCloserPct={shares.closerPct}
                captorCents={split.captorCents}
                closerCents={split.closerCents}
                agencyCents={split.agencyCents}
                captorPaidAt={deal.captorPaidAt ? formatDate(deal.captorPaidAt) : null}
                closerPaidAt={deal.closerPaidAt ? formatDate(deal.closerPaidAt) : null}
              />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Estado" subtitle="Cada avance queda con su fecha" />
            <CardBody>
              <StatusPanel dealId={deal.id} status={deal.status as DealStatus} />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt style={{ color: "var(--text-subtle)" }}>{label}</dt>
      <dd className="tnum mt-0.5 font-medium">{value}</dd>
    </div>
  );
}
