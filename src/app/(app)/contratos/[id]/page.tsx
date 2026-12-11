import { getLeaseRisks, RISK_LABELS } from "@/backend/services/rentals/risk";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil, Printer, TrendingUp } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { PortalAccessSection } from "../../contactos/[id]/portal-access";
import { getLease, isLiveLease } from "@/backend/services/rentals/leases";
import { getOpenItems } from "@/backend/services/finance/collections";
import { computeAdjustment } from "@/backend/services/rentals/index-engine";
import { formatMoney, formatRate, sumBy } from "@/shared/utils/money";
import {
  daysBetween,
  formatDate,
  formatPeriod,
  monthsBetween,
  startOfDayUTC,
  toDateInput,
  today,
} from "@/shared/utils/dates";
import {
  COMMISSION_MODE_LABELS,
  GUARANTEE_KIND_LABELS,
  INDEX_KIND_LABELS,
  LEASE_PARTY_ROLE_LABELS,
  PAYABLE_TO_LABELS,
  PAYMENT_METHOD_LABELS,
  type CommissionMode,
  type GuaranteeKind,
  type IndexKind,
  type LeasePartyRole,
  type PayableTo,
  type PaymentMethod,
} from "@/shared/domain/enums";
import { invoiceDisplay, leaseDisplay } from "@/frontend/utils/display";
import {
  Alert,
  Badge,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  LinkButton,
  Meter,
  Money,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";
import { VoidForm } from "@/frontend/components/void-form";
import { voidPaymentAction } from "@/backend/actions/cobranzas";
import { TerminateLeaseForm } from "./terminate-form";

export const metadata: Metadata = { title: "Contrato" };

export default async function ContratoPage({
  params,
}: PageProps<"/contratos/[id]">) {
  const session = await requireStaff();
  const { id } = await params;

  const lease = await getLease(session.orgId, id);
  if (!lease) notFound();

  const now = today();
  const [openItems, risks] = await Promise.all([
    getOpenItems(lease.id),
    getLeaseRisks(session.orgId, lease.id),
  ]);
  const risk = risks.get(lease.id);
  const money = (c: number) => formatMoney(c);
  const moneyShort = (c: number) => formatMoney(c, { hideDecimals: true });

  const balanceCents = sumBy(openItems, (i) => i.balanceCents);
  const overdueCents = sumBy(openItems, (i) =>
    startOfDayUTC(i.dueDate) < now ? i.balanceCents : 0,
  );

  const tenants = lease.parties.filter((p) => p.role === "TENANT");
  const others = lease.parties.filter((p) => p.role !== "TENANT");

  const status = leaseDisplay(lease.status);
  const currentRent = Number(lease.currentRentCents);
  const baseRent = Number(lease.baseRentCents);
  const growth = baseRent > 0 ? currentRent / baseRent - 1 : 0;

  const elapsed = monthsBetween(lease.startDate, now);
  const total = monthsBetween(lease.startDate, lease.endDate);
  const progress = total > 0 ? Math.min(elapsed / total, 1) : 0;

  // Simulacion del proximo ajuste con los valores de indice de hoy. Es la misma
  // funcion que aplica el ajuste de verdad, asi que lo que se ve aca es
  // exactamente lo que se va a grabar.
  const simulation = await simulateNextAdjustment(lease, now);

  return (
    <>
      <Link
        href="/contratos"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Contratos
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="tnum text-xl font-semibold tracking-tight">
              {lease.number}
            </h1>
            <Badge tone={status.tone}>{status.label}</Badge>
            {risk && risk.level !== "LOW" ? (
              <span title={risk.reasons.join(" · ")}>
                <Badge tone={risk.level === "HIGH" ? "danger" : "warn"}>
                  {RISK_LABELS[risk.level]}
                </Badge>
              </span>
            ) : null}
            {/* Un contrato rescindido o finalizado no se edita: la accion lo
                rechaza, asi que tampoco se ofrece el boton. */}
            {isLiveLease(lease.status) ? (
              <LinkButton href={`/contratos/${lease.id}/editar`} size="sm">
                <Pencil size={13} />
                Editar
              </LinkButton>
            ) : null}
            <LinkButton href={`/estado-de-cuenta/${lease.id}`} size="sm" variant="ghost">
              <Printer size={13} />
              Estado de cuenta
            </LinkButton>
            <LinkButton href={`/contrato/${lease.id}`} size="sm" variant="ghost">
              <Printer size={13} />
              Contrato
            </LinkButton>
          </div>
          <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
            {lease.unit.property.name} · {lease.unit.label} ·{" "}
            {lease.unit.property.addressLine} {lease.unit.property.addressNumber}
            , {lease.unit.property.neighborhood ?? lease.unit.property.city}
          </p>
        </div>

        <div className="text-right">
          <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
            Alquiler vigente
          </p>
          <p className="tnum text-2xl font-semibold tracking-tight">
            {money(currentRent)}
          </p>
          {growth > 0 ? (
            <p className="tnum text-xs" style={{ color: "var(--text-muted)" }}>
              original {moneyShort(baseRent)} · +{(growth * 100).toFixed(1)}%
            </p>
          ) : null}
        </div>
      </div>

      {overdueCents > 0 ? (
        <div className="mb-6">
          <Alert tone="danger" title="Este contrato tiene deuda vencida">
            {money(overdueCents)} vencidos sobre un saldo total de{" "}
            {money(balanceCents)}.{" "}
            <Link href={`/cobranzas?contrato=${lease.id}`} className="underline">
              Registrar un cobro
            </Link>
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* --- Columna principal ------------------------------------------ */}
        <div className="space-y-6 lg:col-span-2">
          {/* Cuenta corriente */}
          <Card>
            <CardHeader
              title="Cuenta corriente"
              subtitle={`${lease.invoices.length} cuotas emitidas`}
              action={
                balanceCents > 0 ? (
                  <span className="text-xs">
                    <span style={{ color: "var(--text-muted)" }}>Saldo </span>
                    <Money
                      tone={overdueCents > 0 ? "danger" : "warn"}
                      className="font-semibold"
                    >
                      {money(balanceCents)}
                    </Money>
                  </span>
                ) : (
                  <Badge tone="ok">Sin saldo pendiente</Badge>
                )
              }
            />
            {lease.invoices.length === 0 ? (
              <EmptyState title="Todavia no se emitieron cuotas" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Periodo</Th>
                    <Th>Cuota</Th>
                    <Th align="right">Vence</Th>
                    <Th align="right">Total</Th>
                    <Th align="right">Cobrado</Th>
                    <Th align="right">Saldo</Th>
                    <Th>Estado</Th>
                  </tr>
                </thead>
                <tbody>
                  {lease.invoices.slice(0, 14).map((inv) => {
                    const t = Number(inv.totalCents);
                    const p = Number(inv.paidCents);
                    const saldo = Math.max(t - p, 0);
                    const d = invoiceDisplay(inv.status);
                    const punitive = Number(inv.punitiveCents);

                    return (
                      <Tr key={inv.id}>
                        <Td>
                          <span className="text-[13px] font-medium">
                            {formatPeriod({
                              year: inv.periodYear,
                              month: inv.periodMonth,
                            })}
                          </span>
                        </Td>
                        <Td>
                          <span
                            className="tnum text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {inv.number}
                          </span>
                        </Td>
                        <Td align="right">
                          <span className="tnum text-[13px]">
                            {formatDate(inv.dueDate)}
                          </span>
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]">{money(t)}</Money>
                          {punitive > 0 ? (
                            <p
                              className="tnum text-xs"
                              style={{ color: "var(--danger)" }}
                            >
                              +{moneyShort(punitive)} punit.
                            </p>
                          ) : null}
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]" tone={p > 0 ? "ok" : undefined}>
                            {money(p)}
                          </Money>
                        </Td>
                        <Td align="right">
                          {saldo > 0 ? (
                            <Money
                              className="text-[13px] font-medium"
                              tone={
                                startOfDayUTC(inv.dueDate) < now ? "danger" : "warn"
                              }
                            >
                              {money(saldo)}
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
                        <Td>
                          <Badge tone={d.tone}>{d.label}</Badge>
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
            {lease.invoices.length > 14 ? (
              <div
                className="border-t px-5 py-2.5 text-xs"
                style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
              >
                Se muestran las 14 cuotas mas recientes de {lease.invoices.length}.
              </div>
            ) : null}
          </Card>

          {/* Historial de ajustes */}
          <Card>
            <CardHeader
              title="Historial de ajustes"
              subtitle={
                lease.adjustmentIndex === "NONE"
                  ? "Este contrato no tiene ajuste pactado"
                  : `${INDEX_KIND_LABELS[lease.adjustmentIndex as IndexKind]} · cada ${lease.adjustmentMonths} meses`
              }
            />
            {lease.adjustments.length === 0 ? (
              <EmptyState
                title="Sin ajustes aplicados"
                description="El primer ajuste todavia no corresponde."
                icon={<TrendingUp size={26} />}
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Vigencia</Th>
                    <Th>Indice</Th>
                    <Th align="right">Desde</Th>
                    <Th align="right">Hasta</Th>
                    <Th align="right">Coef.</Th>
                    <Th align="right">Anterior</Th>
                    <Th align="right">Nuevo</Th>
                    <Th align="right">Var.</Th>
                  </tr>
                </thead>
                <tbody>
                  {lease.adjustments.map((a) => (
                    <Tr key={a.id}>
                      <Td>
                        <span className="tnum text-[13px] font-medium">
                          {formatDate(a.effectiveDate)}
                        </span>
                      </Td>
                      <Td>
                        <Badge tone="info">{a.indexKind}</Badge>
                      </Td>
                      <Td align="right">
                        <Money className="text-xs">{a.indexFrom ?? "—"}</Money>
                      </Td>
                      <Td align="right">
                        <Money className="text-xs">{a.indexTo ?? "—"}</Money>
                      </Td>
                      <Td align="right">
                        <Money className="text-[13px]">
                          {a.coefficient.toFixed(4)}
                        </Money>
                      </Td>
                      <Td align="right">
                        <Money
                          className="text-[13px]"
                          >
                          {moneyShort(Number(a.previousRentCents))}
                        </Money>
                      </Td>
                      <Td align="right">
                        <Money className="text-[13px] font-medium">
                          {moneyShort(Number(a.newRentCents))}
                        </Money>
                      </Td>
                      <Td align="right">
                        <Money className="text-[13px]" tone="accent">
                          +{((a.coefficient - 1) * 100).toFixed(1)}%
                        </Money>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          {/* Ultimos cobros */}
          <Card>
            <CardHeader title="Ultimos cobros" subtitle="Recibos emitidos" />
            {lease.payments.length === 0 ? (
              <EmptyState title="Sin cobros registrados" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Recibo</Th>
                    <Th align="right">Fecha</Th>
                    <Th>Medio</Th>
                    <Th align="right">Importe</Th>
                    <Th align="right">A cuenta</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {lease.payments.slice(0, 10).map((p) => {
                    const isVoid = p.status === "VOID";
                    return (
                      <Tr key={p.id}>
                        <Td>
                          <span
                            className="tnum text-[13px] font-medium"
                            style={isVoid ? { textDecoration: "line-through", color: "var(--text-subtle)" } : undefined}
                          >
                            {p.receiptNumber}
                          </span>
                          {isVoid ? (
                            <p className="mt-0.5 text-xs" style={{ color: "var(--danger)" }}>
                              Anulado
                              {p.notes ? `: ${p.notes.replace(/^ANULADO:\s*/, "")}` : ""}
                            </p>
                          ) : null}
                        </Td>
                        <Td align="right">
                          <span className="tnum text-[13px]">
                            {formatDate(p.paymentDate)}
                          </span>
                        </Td>
                        <Td>
                          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                            {PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ?? p.method}
                          </span>
                        </Td>
                        <Td align="right">
                          <Money
                            className="text-[13px] font-medium"
                            tone={isVoid ? undefined : "ok"}
                          >
                            {money(Number(p.amountCents))}
                          </Money>
                        </Td>
                        <Td align="right">
                          {!isVoid && Number(p.unallocatedCents) > 0 ? (
                            <Money className="text-[13px]" tone="warn">
                              {money(Number(p.unallocatedCents))}
                            </Money>
                          ) : (
                            <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                              —
                            </span>
                          )}
                        </Td>
                        <Td align="right">
                          <div className="flex flex-col items-end gap-1.5">
                            <Link
                              href={`/recibos/${p.id}`}
                              className="inline-flex items-center gap-1 text-xs font-medium"
                              style={{ color: "var(--text-muted)" }}
                            >
                              <Printer size={12} />
                              Imprimir
                            </Link>
                            {!isVoid ? (
                              <VoidForm
                                action={voidPaymentAction}
                                hiddenFields={{ paymentId: p.id }}
                                triggerLabel="Anular"
                                confirmLabel="Confirmar anulacion"
                                placeholder="Por que se anula este cobro"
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

        {/* --- Columna lateral -------------------------------------------- */}
        <div className="space-y-6">
          {/* Proximo ajuste */}
          {simulation ? (
            <Card>
              <CardHeader
                title="Proximo ajuste"
                subtitle={`Vigencia desde el ${formatDate(simulation.effectiveDate)}`}
              />
              <CardBody className="space-y-4">
                <div
                  className="rounded-lg px-4 py-3"
                  style={{ background: "var(--accent-soft)" }}
                >
                  <p className="text-xs" style={{ color: "var(--accent-text)" }}>
                    Alquiler estimado
                  </p>
                  <p
                    className="tnum text-2xl font-semibold tracking-tight"
                    style={{ color: "var(--accent-text)" }}
                  >
                    {money(simulation.newRentCents)}
                  </p>
                  <p
                    className="tnum mt-0.5 text-xs"
                    style={{ color: "var(--accent-text)" }}
                  >
                    +{money(simulation.deltaCents)} ({formatRate(simulation.variation, 1)})
                  </p>
                </div>

                <dl className="space-y-2 text-xs">
                  <Row label="Indice" value={simulation.indexKind} />
                  {simulation.indexFrom !== null ? (
                    <>
                      <Row
                        label={`${simulation.indexKind} al ${formatDate(simulation.anchorDate)}`}
                        value={String(simulation.indexFrom)}
                      />
                      <Row
                        label={`${simulation.indexKind} al ${formatDate(simulation.effectiveDate)}`}
                        value={String(simulation.indexTo)}
                      />
                    </>
                  ) : null}
                  <Row
                    label="Coeficiente"
                    value={simulation.coefficient.toFixed(6)}
                  />
                </dl>

                <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                  Calculado con los valores publicados a la fecha. Si el indice
                  todavia no salio para el dia del ajuste, se usa el ultimo
                  disponible y el numero final puede variar.
                </p>
              </CardBody>
            </Card>
          ) : lease.nextAdjustmentDate === null &&
            lease.adjustmentIndex !== "NONE" ? (
            <Card>
              <CardHeader title="Proximo ajuste" />
              <CardBody>
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  No quedan ajustes dentro de la vigencia del contrato.
                </p>
              </CardBody>
            </Card>
          ) : null}

          {/* Vigencia */}
          <Card>
            <CardHeader title="Vigencia" />
            <CardBody className="space-y-4">
              <Meter
                value={progress}
                tone={progress > 0.85 ? "warn" : "accent"}
                label={`${elapsed} de ${total} meses`}
              />
              <dl className="space-y-2 text-xs">
                <Row label="Inicio" value={formatDate(lease.startDate)} />
                <Row label="Fin" value={formatDate(lease.endDate)} />
                <Row
                  label="Restan"
                  value={`${Math.max(daysBetween(now, lease.endDate), 0)} dias`}
                />
                <Row label="Vence el dia" value={String(lease.dueDay)} />
                <Row label="Dias de gracia" value={String(lease.graceDays)} />
                <Row
                  label="Punitorio diario"
                  value={formatRate(lease.punitiveRate, 3)}
                />
              </dl>
            </CardBody>
          </Card>

          {/* Rescindir: solo tiene sentido en un contrato todavia vigente. */}
          {lease.status === "ACTIVE" || lease.status === "ENDING" ? (
            <Card>
              <CardHeader title="Rescindir" />
              <CardBody>
                <TerminateLeaseForm
                  leaseId={lease.id}
                  defaultMoveOutDate={toDateInput(now)}
                />
              </CardBody>
            </Card>
          ) : null}

          {/* Partes */}
          <Card>
            <CardHeader title="Partes" />
            <CardBody className="space-y-4">
              {/* Cada inquilino con su acceso al portal: usuario y contrasena
                  temporal se dan desde aca, sin ir a buscar el contacto. */}
              <div>
                <p
                  className="mb-1.5 text-xs font-medium tracking-wide uppercase"
                  style={{ color: "var(--text-subtle)" }}
                >
                  {tenants.length > 1 ? "Inquilinos" : "Inquilino"}
                </p>
                <ul className="space-y-4">
                  {tenants.map((t) => (
                    <li key={t.id} className="space-y-2">
                      <div>
                        <Link
                          href={`/contactos/${t.contact.id}`}
                          className="text-[13px] font-medium underline-offset-4 hover:underline"
                        >
                          {t.contact.displayName}
                        </Link>
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {[t.contact.docNumber, t.contact.phone, t.contact.email].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div
                        className="rounded-lg border p-3"
                        style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}
                      >
                        <p className="mb-2 text-xs font-medium">Acceso al portal</p>
                        <PortalAccessSection
                          contactId={t.contact.id}
                          email={t.contact.email}
                          isTenant={t.contact.isTenant}
                          isOwner={false}
                          canManage={session.role === "ADMIN" || session.role === "MANAGER"}
                          user={
                            t.contact.user
                              ? {
                                  id: t.contact.user.id,
                                  email: t.contact.user.email,
                                  role: t.contact.user.role,
                                  isActive: t.contact.user.isActive,
                                  lastLoginLabel: t.contact.user.lastLoginAt
                                    ? formatDate(t.contact.user.lastLoginAt)
                                    : null,
                                }
                              : null
                          }
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <Party
                title={
                  lease.unit.ownerships.length > 1 ? "Propietarios" : "Propietario"
                }
                people={lease.unit.ownerships.map((o) => ({
                  name: o.owner.displayName,
                  detail:
                    o.share < 1
                      ? `${(o.share * 100).toFixed(0)}% de titularidad`
                      : (o.owner.phone ?? ""),
                }))}
              />

              {others.length > 0 ? (
                <Party
                  title="Garantia"
                  people={others.map((p) => ({
                    name: p.contact.displayName,
                    detail:
                      LEASE_PARTY_ROLE_LABELS[p.role as LeasePartyRole] ?? p.role,
                  }))}
                />
              ) : null}
            </CardBody>
          </Card>

          {/* Condiciones */}
          <Card>
            <CardHeader title="Condiciones" />
            <CardBody>
              <dl className="space-y-2 text-xs">
                <Row
                  label="Honorarios"
                  value={`${formatRate(lease.commissionRate, 2)}`}
                />
                <Row
                  label="Modalidad"
                  value={
                    COMMISSION_MODE_LABELS[
                      lease.commissionMode as CommissionMode
                    ] ?? lease.commissionMode
                  }
                />
                <Row label="Deposito" value={money(Number(lease.depositCents))} />
                <Row
                  label="Garantia"
                  value={
                    lease.guaranteeKind
                      ? (GUARANTEE_KIND_LABELS[
                          lease.guaranteeKind as GuaranteeKind
                        ] ?? lease.guaranteeKind)
                      : "—"
                  }
                />
              </dl>

              {lease.recurringCharges.length > 0 ? (
                <div
                  className="mt-4 border-t pt-4"
                  style={{ borderColor: "var(--border)" }}
                >
                  <p
                    className="mb-2 text-xs font-medium tracking-wide uppercase"
                    style={{ color: "var(--text-subtle)" }}
                  >
                    Conceptos mensuales
                  </p>
                  <ul className="space-y-2">
                    {lease.recurringCharges.map((c) => (
                      <li
                        key={c.id}
                        className="flex items-baseline justify-between gap-2 text-xs"
                      >
                        <span>
                          {c.label}
                          <span
                            className="ml-1.5"
                            style={{ color: "var(--text-subtle)" }}
                          >
                            →{" "}
                            {PAYABLE_TO_LABELS[c.payableTo as PayableTo] ??
                              c.payableTo}
                          </span>
                        </span>
                        <Money className="font-medium">
                          {moneyShort(Number(c.amountCents))}
                        </Money>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div
                className="mt-4 border-t pt-4"
                style={{ borderColor: "var(--border)" }}
              >
                <p
                  className="mb-2 text-xs font-medium tracking-wide uppercase"
                  style={{ color: "var(--text-subtle)" }}
                >
                  Total mensual
                </p>
                <p className="tnum text-lg font-semibold">
                  {money(
                    currentRent +
                      sumBy(lease.recurringCharges, (c) => Number(c.amountCents)),
                  )}
                </p>
              </div>
            </CardBody>
          </Card>

          {/* Composicion del saldo */}
          {openItems.length > 0 ? (
            <Card>
              <CardHeader
                title="Composicion del saldo"
                subtitle="En el orden en que se van a cancelar"
              />
              <CardBody>
                <ul className="space-y-2">
                  {openItems.slice(0, 10).map((item, i) => (
                    <li
                      key={`${item.invoiceId}-${item.invoiceItemId ?? "p"}-${i}`}
                      className="flex items-baseline justify-between gap-2 text-xs"
                    >
                      <span className="min-w-0">
                        <span className="truncate">{item.label}</span>
                        <span
                          className="ml-1.5"
                          style={{ color: "var(--text-subtle)" }}
                        >
                          {PAYABLE_TO_LABELS[item.payableTo] ?? item.payableTo}
                        </span>
                      </span>
                      <Money
                        className="shrink-0 font-medium"
                        tone={
                          startOfDayUTC(item.dueDate) < now ? "danger" : undefined
                        }
                      >
                        {moneyShort(item.balanceCents)}
                      </Money>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt style={{ color: "var(--text-muted)" }}>{label}</dt>
      <dd className="tnum text-right font-medium">{value}</dd>
    </div>
  );
}

function Party({
  title,
  people,
}: {
  title: string;
  people: { name: string; detail: string }[];
}) {
  if (people.length === 0) return null;
  return (
    <div>
      <p
        className="mb-1.5 text-xs font-medium tracking-wide uppercase"
        style={{ color: "var(--text-subtle)" }}
      >
        {title}
      </p>
      <ul className="space-y-1.5">
        {people.map((p) => (
          <li key={p.name}>
            <p className="text-[13px] font-medium">{p.name}</p>
            {p.detail ? (
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {p.detail}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Simula el proximo ajuste con los valores de indice disponibles hoy.
 *
 * Si el indice todavia no cubre la fecha del ajuste, `computeAdjustment` toma
 * el ultimo publicado; si ni siquiera hay eso, lanza y la tarjeta simplemente
 * no se muestra. Nunca se inventa un numero.
 */
async function simulateNextAdjustment(
  lease: NonNullable<Awaited<ReturnType<typeof getLease>>>,
  now: Date,
) {
  void now;
  const indexKind = lease.adjustmentIndex as IndexKind;
  if (indexKind === "NONE" || !lease.nextAdjustmentDate) return null;

  try {
    return await computeAdjustment({
      currentRentCents: Number(lease.currentRentCents),
      indexKind,
      anchorDate: lease.adjustmentAnchorDate ?? lease.startDate,
      effectiveDate: lease.nextAdjustmentDate,
      fixedPct: lease.adjustmentFixedPct,
      countryCode: lease.org.countryCode,
    });
  } catch {
    return null;
  }
}
