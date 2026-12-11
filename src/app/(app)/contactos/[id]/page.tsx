import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { balanceOf, getContact } from "@/backend/services/properties/portfolio";
import { formatMoney, sumBy } from "@/shared/utils/money";
import { formatDate, formatPeriod } from "@/shared/utils/dates";
import {
  DOC_TYPE_LABELS,
  LEASE_PARTY_ROLE_LABELS,
  PAYMENT_METHOD_LABELS,
  TAX_STATUS_LABELS,
  type DocType,
  type LeasePartyRole,
  type PaymentMethod,
  type TaxStatus,
} from "@/shared/domain/enums";
import { leaseDisplay, settlementDisplay } from "@/frontend/utils/display";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  LinkButton,
  Money,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";
import { PortalAccessSection } from "./portal-access";

export const metadata: Metadata = { title: "Contacto" };

export default async function ContactoPage({
  params,
}: PageProps<"/contactos/[id]">) {
  const session = await requireStaff();
  const { id } = await params;

  const contact = await getContact(session.orgId, id);
  if (!contact) notFound();

  /**
   * Con centavos, a diferencia de los listados.
   *
   * Esta ficha es una vista de conciliacion: el propietario suma la columna
   * "le corresponde" y la compara con el encabezado. Redondear cada fila a
   * pesos y ademas redondear el total hace que difieran por un peso en un
   * condominio al 50%, y una columna que no cierra destruye la confianza en
   * todo el resto de la pantalla.
   */
  const money = (c: number) => formatMoney(c);

  // Lo que la cartera le genera al propietario: su fraccion del alquiler de
  // cada unidad de la que es titular.
  const ownerMonthly = sumBy(contact.ownerships, (o) =>
    Math.round(
      sumBy(o.unit.leases, (l) => Number(l.currentRentCents)) * o.share,
    ),
  );

  const tenantLeases = contact.leaseParties.filter((p) => p.role === "TENANT");
  const guarantorLeases = contact.leaseParties.filter(
    (p) => p.role !== "TENANT",
  );

  const tenantDebt = sumBy(
    tenantLeases,
    (p) => balanceOf(p.lease.invoices).balanceCents,
  );

  const settlementsPaid = contact.settlements.filter(
    (s) => s.status === "PAID" || s.status === "ISSUED",
  );

  return (
    <>
      <Link
        href="/contactos"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Contactos
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight">
              {contact.displayName}
            </h1>
            <LinkButton href={`/contactos/${contact.id}/editar`} size="sm">
              <Pencil size={13} />
              Editar
            </LinkButton>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {contact.isOwner ? <Badge tone="accent">Propietario</Badge> : null}
            {contact.isTenant ? <Badge tone="info">Inquilino</Badge> : null}
            {contact.isGuarantor ? <Badge tone="warn">Garante</Badge> : null}
            {contact.isVendor ? <Badge tone="neutral">Proveedor</Badge> : null}
          </div>
        </div>

        {contact.isOwner && ownerMonthly > 0 ? (
          <div className="text-right">
            <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
              Genera por mes
            </p>
            <p className="tnum text-2xl font-semibold tracking-tight">
              {money(ownerMonthly)}
            </p>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              {contact.ownerships.length}{" "}
              {contact.ownerships.length === 1 ? "unidad" : "unidades"}
            </p>
          </div>
        ) : tenantDebt > 0 ? (
          <div className="text-right">
            <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
              Saldo adeudado
            </p>
            <p
              className="tnum text-2xl font-semibold tracking-tight"
              style={{ color: "var(--danger)" }}
            >
              {money(tenantDebt)}
            </p>
          </div>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Unidades de las que es titular */}
          {contact.ownerships.length > 0 ? (
            <Card>
              <CardHeader
                title="Unidades en propiedad"
                subtitle={`${contact.ownerships.length} en la cartera`}
              />
              <Table>
                <thead>
                  <tr>
                    <Th>Unidad</Th>
                    <Th align="center">Titularidad</Th>
                    <Th>Contrato</Th>
                    <Th align="right">Alquiler</Th>
                    <Th align="right">Le corresponde</Th>
                  </tr>
                </thead>
                <tbody>
                  {contact.ownerships.map((o) => {
                    const lease = o.unit.leases[0];
                    const rent = lease ? Number(lease.currentRentCents) : 0;
                    return (
                      <Tr key={o.id}>
                        <Td>
                          <Link
                            href={`/inmuebles/${o.unit.property.id}`}
                            className="text-[13px] font-medium hover:underline"
                          >
                            {o.unit.property.name} {o.unit.label}
                          </Link>
                          <p
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {o.unit.property.neighborhood ?? ""}
                          </p>
                        </Td>
                        <Td align="center">
                          {o.share < 1 ? (
                            <Badge tone="warn">
                              {(o.share * 100).toFixed(0)}%
                            </Badge>
                          ) : (
                            <span
                              className="text-xs"
                              style={{ color: "var(--text-muted)" }}
                            >
                              exclusiva
                            </span>
                          )}
                        </Td>
                        <Td>
                          {lease ? (
                            <Link
                              href={`/contratos/${lease.id}`}
                              className="tnum text-xs font-medium hover:underline"
                            >
                              {lease.number}
                            </Link>
                          ) : (
                            <span
                              className="text-xs"
                              style={{ color: "var(--text-subtle)" }}
                            >
                              sin alquilar
                            </span>
                          )}
                        </Td>
                        <Td align="right">
                          {rent > 0 ? (
                            <Money className="text-[13px]">{money(rent)}</Money>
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
                          {rent > 0 ? (
                            <Money className="text-[13px] font-medium">
                              {money(Math.round(rent * o.share))}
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
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            </Card>
          ) : null}

          {/* Contratos como inquilino */}
          {tenantLeases.length > 0 ? (
            <Card>
              <CardHeader
                title="Contratos como inquilino"
                subtitle={`${tenantLeases.length} en total`}
              />
              <Table>
                <thead>
                  <tr>
                    <Th>Contrato</Th>
                    <Th>Unidad</Th>
                    <Th align="right">Alquiler</Th>
                    <Th align="right">Vence</Th>
                    <Th align="right">Saldo</Th>
                    <Th>Estado</Th>
                  </tr>
                </thead>
                <tbody>
                  {tenantLeases.map((p) => {
                    const { balanceCents, overdueCents } = balanceOf(
                      p.lease.invoices,
                    );
                    const status = leaseDisplay(p.lease.status);
                    return (
                      <Tr key={p.id}>
                        <Td>
                          <Link
                            href={`/contratos/${p.lease.id}`}
                            className="tnum text-[13px] font-medium hover:underline"
                          >
                            {p.lease.number}
                          </Link>
                        </Td>
                        <Td>
                          <span className="text-[13px]">
                            {p.lease.unit.property.name} {p.lease.unit.label}
                          </span>
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]">
                            {money(Number(p.lease.currentRentCents))}
                          </Money>
                        </Td>
                        <Td align="right">
                          <span className="tnum text-[13px]">
                            {formatDate(p.lease.endDate)}
                          </span>
                        </Td>
                        <Td align="right">
                          {balanceCents > 0 ? (
                            <Money
                              className="text-[13px] font-medium"
                              tone={overdueCents > 0 ? "danger" : "warn"}
                            >
                              {money(balanceCents)}
                            </Money>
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
            </Card>
          ) : null}

          {/* Liquidaciones recibidas */}
          {contact.settlements.length > 0 ? (
            <Card>
              <CardHeader
                title="Liquidaciones"
                subtitle={`${contact.settlements.length} mas recientes`}
              />
              <Table>
                <thead>
                  <tr>
                    <Th>Liquidacion</Th>
                    <Th>Periodo</Th>
                    <Th align="right">Bruto</Th>
                    <Th align="right">Honorarios</Th>
                    <Th align="right">Neto</Th>
                    <Th>Estado</Th>
                  </tr>
                </thead>
                <tbody>
                  {contact.settlements.map((s) => {
                    const d = settlementDisplay(s.status);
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
                            {formatDate(s.issueDate)}
                          </p>
                        </Td>
                        <Td>
                          <span className="text-[13px]">
                            {formatPeriod({
                              year: s.periodYear,
                              month: s.periodMonth,
                            })}
                          </span>
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]">
                            {money(Number(s.grossCents))}
                          </Money>
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]" tone="accent">
                            −{money(Number(s.commissionCents))}
                          </Money>
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px] font-semibold">
                            {money(Number(s.netCents))}
                          </Money>
                        </Td>
                        <Td>
                          <Badge tone={d.tone}>{d.label}</Badge>
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            </Card>
          ) : null}

          {/* Cobros registrados a su nombre */}
          {contact.payments.length > 0 ? (
            <Card>
              <CardHeader title="Cobros registrados" />
              <Table>
                <thead>
                  <tr>
                    <Th>Recibo</Th>
                    <Th align="right">Fecha</Th>
                    <Th>Medio</Th>
                    <Th align="right">Importe</Th>
                  </tr>
                </thead>
                <tbody>
                  {contact.payments.map((p) => (
                    <Tr key={p.id}>
                      <Td>
                        <span className="tnum text-[13px] font-medium">
                          {p.receiptNumber}
                        </span>
                      </Td>
                      <Td align="right">
                        <span className="tnum text-[13px]">
                          {formatDate(p.paymentDate)}
                        </span>
                      </Td>
                      <Td>
                        <span
                          className="text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ??
                            p.method}
                        </span>
                      </Td>
                      <Td align="right">
                        <Money className="text-[13px] font-medium" tone="ok">
                          {money(Number(p.amountCents))}
                        </Money>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          ) : null}

          {contact.ownerships.length === 0 &&
          tenantLeases.length === 0 &&
          contact.settlements.length === 0 &&
          contact.payments.length === 0 ? (
            <Card>
              <EmptyState
                title="Sin vinculos en la cartera"
                description="Este contacto todavia no esta asociado a ninguna unidad ni contrato."
              />
            </Card>
          ) : null}
        </div>

        {/* Datos de la ficha */}
        <div className="space-y-6">
          <Card>
            <CardHeader title="Datos" />
            <CardBody>
              <dl className="space-y-2 text-xs">
                <Row
                  label="Tipo"
                  value={contact.kind === "COMPANY" ? "Empresa" : "Persona fisica"}
                />
                {contact.docNumber ? (
                  <Row
                    label={
                      DOC_TYPE_LABELS[contact.docType as DocType] ??
                      contact.docType ??
                      "Documento"
                    }
                    value={contact.docNumber}
                  />
                ) : null}
                {contact.taxStatus ? (
                  <Row
                    label="Condicion IVA"
                    value={
                      TAX_STATUS_LABELS[contact.taxStatus as TaxStatus] ??
                      contact.taxStatus
                    }
                  />
                ) : null}
                {contact.email ? <Row label="Email" value={contact.email} /> : null}
                {contact.phone ? (
                  <Row label="Telefono" value={contact.phone} />
                ) : null}
                {contact.addressLine ? (
                  <Row label="Domicilio" value={contact.addressLine} />
                ) : null}
                {contact.city ? <Row label="Ciudad" value={contact.city} /> : null}
              </dl>
            </CardBody>
          </Card>

          {contact.isTenant || contact.isOwner ? (
            <Card>
              <CardHeader title="Acceso al portal" />
              <CardBody>
                <PortalAccessSection
                  contactId={contact.id}
                  email={contact.email}
                  isTenant={contact.isTenant}
                  isOwner={contact.isOwner}
                  canManage={session.role === "ADMIN" || session.role === "MANAGER"}
                  user={
                    contact.user
                      ? {
                          id: contact.user.id,
                          email: contact.user.email,
                          role: contact.user.role,
                          isActive: contact.user.isActive,
                          lastLoginLabel: contact.user.lastLoginAt
                            ? formatDate(contact.user.lastLoginAt)
                            : null,
                        }
                      : null
                  }
                />
              </CardBody>
            </Card>
          ) : null}

          {contact.bankCbu || contact.bankAlias ? (
            <Card>
              <CardHeader
                title="Datos bancarios"
                subtitle="Para transferir las liquidaciones"
              />
              <CardBody>
                <dl className="space-y-2 text-xs">
                  {contact.bankName ? (
                    <Row label="Banco" value={contact.bankName} />
                  ) : null}
                  {contact.bankHolder ? (
                    <Row label="Titular" value={contact.bankHolder} />
                  ) : null}
                  {contact.bankCbu ? (
                    <Row label="CBU" value={contact.bankCbu} />
                  ) : null}
                  {contact.bankAlias ? (
                    <Row label="Alias" value={contact.bankAlias} />
                  ) : null}
                </dl>
              </CardBody>
            </Card>
          ) : null}

          {guarantorLeases.length > 0 ? (
            <Card>
              <CardHeader title="Garantiza" />
              <CardBody>
                <ul className="space-y-2">
                  {guarantorLeases.map((p) => (
                    <li key={p.id}>
                      <Link
                        href={`/contratos/${p.lease.id}`}
                        className="tnum text-[13px] font-medium hover:underline"
                      >
                        {p.lease.number}
                      </Link>
                      <p
                        className="text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {p.lease.unit.property.name} {p.lease.unit.label} ·{" "}
                        {LEASE_PARTY_ROLE_LABELS[p.role as LeasePartyRole] ??
                          p.role}
                      </p>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}

          {settlementsPaid.length > 0 ? (
            <Card>
              <CardHeader title="Acumulado rendido" />
              <CardBody>
                <dl className="space-y-2 text-xs">
                  <Row
                    label="Bruto"
                    value={money(
                      sumBy(settlementsPaid, (s) => Number(s.grossCents)),
                    )}
                  />
                  <Row
                    label="Honorarios"
                    value={money(
                      sumBy(settlementsPaid, (s) => Number(s.commissionCents)),
                    )}
                  />
                  <Row
                    label="Neto girado"
                    value={money(
                      sumBy(settlementsPaid, (s) => Number(s.netCents)),
                    )}
                  />
                </dl>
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
      <dd className="tnum text-right font-medium break-all">{value}</dd>
    </div>
  );
}
