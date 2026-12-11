import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil, Plus, Wrench } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { balanceOf, getProperty } from "@/backend/services/properties/portfolio";
import { formatMoney, sumBy } from "@/shared/utils/money";
import { daysBetween, formatDate, today } from "@/shared/utils/dates";
import {
  PROPERTY_KIND_LABELS,
  UNIT_KIND_LABELS,
  type PropertyKind,
  type UnitKind,
} from "@/shared/domain/enums";
import {
  maintenanceDisplay,
  priorityDisplay,
  unitDisplay,
} from "@/frontend/utils/display";
import {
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

export const metadata: Metadata = { title: "Inmueble" };

export default async function InmueblePage({
  params,
}: PageProps<"/inmuebles/[id]">) {
  const session = await requireStaff();
  const { id } = await params;

  const property = await getProperty(session.orgId, id);
  if (!property) notFound();

  const now = today();
  const money = (c: number) => formatMoney(c, { hideDecimals: true });

  const occupied = property.units.filter((u) => u.status === "OCCUPIED").length;
  const occupancy =
    property.units.length > 0 ? occupied / property.units.length : 0;

  const monthlyRent = sumBy(property.units, (u) =>
    sumBy(u.leases, (l) => Number(l.currentRentCents)),
  );

  const totalDebt = sumBy(property.units, (u) =>
    sumBy(u.leases, (l) => balanceOf(l.invoices).balanceCents),
  );

  // Titulares distintos de todo el inmueble, con la cantidad de unidades de
  // cada uno: es lo primero que pregunta cualquiera que abre la ficha.
  const ownerMap = new Map<string, { name: string; units: number }>();
  for (const unit of property.units) {
    for (const o of unit.ownerships) {
      const entry = ownerMap.get(o.owner.id) ?? {
        name: o.owner.displayName,
        units: 0,
      };
      entry.units += 1;
      ownerMap.set(o.owner.id, entry);
    }
  }
  const owners = [...ownerMap.entries()].sort((a, b) =>
    a[1].name.localeCompare(b[1].name),
  );

  return (
    <>
      <Link
        href="/inmuebles"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Inmuebles
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">
              {property.name}
            </h1>
            <Badge tone="neutral">
              {PROPERTY_KIND_LABELS[property.kind as PropertyKind] ??
                property.kind}
            </Badge>
            <LinkButton href={`/inmuebles/${property.id}/editar`} size="sm">
              <Pencil size={13} />
              Editar
            </LinkButton>
          </div>
          <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
            {property.addressLine} {property.addressNumber ?? ""}
            {property.neighborhood ? `, ${property.neighborhood}` : ""} ·{" "}
            {property.city}
            {property.postalCode ? ` (${property.postalCode})` : ""}
          </p>
        </div>

        <div className="text-right">
          <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
            Alquiler mensual del inmueble
          </p>
          <p className="tnum text-2xl font-semibold tracking-tight">
            {money(monthlyRent)}
          </p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            {occupied} de {property.units.length} unidades ocupadas
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="Unidades"
              subtitle={`${property.units.length} en el inmueble`}
              action={
                <LinkButton
                  href={`/inmuebles/${property.id}/unidades/nueva`}
                  size="sm"
                  variant="primary"
                >
                  <Plus size={13} />
                  Nueva unidad
                </LinkButton>
              }
            />
            {property.units.length === 0 ? (
              <EmptyState
                title="Este inmueble no tiene unidades cargadas"
                description="Una unidad es lo que se alquila y sobre lo que se firma un contrato."
                action={
                  <LinkButton
                    href={`/inmuebles/${property.id}/unidades/nueva`}
                    variant="primary"
                  >
                    <Plus size={15} />
                    Cargar la primera
                  </LinkButton>
                }
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Unidad</Th>
                    <Th>Tipo</Th>
                    <Th>Inquilino</Th>
                    <Th>Contrato</Th>
                    <Th align="right">Alquiler</Th>
                    <Th align="right">Saldo</Th>
                    <Th>Estado</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {property.units.map((unit) => {
                    const lease = unit.leases[0];
                    const tenant = lease?.parties[0]?.contact;
                    const status = unitDisplay(unit.status);
                    const { balanceCents, overdueCents } = lease
                      ? balanceOf(lease.invoices)
                      : { balanceCents: 0, overdueCents: 0 };
                    const daysToEnd = lease
                      ? daysBetween(now, lease.endDate)
                      : null;

                    return (
                      <Tr key={unit.id}>
                        <Td>
                          <p className="text-[13px] font-medium">{unit.label}</p>
                          <p
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {[
                              unit.rooms ? `${unit.rooms} amb` : null,
                              unit.areaTotalM2 ? `${unit.areaTotalM2} m2` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </p>
                        </Td>

                        <Td>
                          <span
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {UNIT_KIND_LABELS[unit.kind as UnitKind] ?? unit.kind}
                          </span>
                        </Td>

                        <Td>
                          {tenant ? (
                            <Link
                              href={`/contactos/${tenant.id}`}
                              className="text-[13px] hover:underline"
                            >
                              {tenant.displayName}
                            </Link>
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
                          {lease ? (
                            <>
                              <Link
                                href={`/contratos/${lease.id}`}
                                className="tnum text-xs font-medium hover:underline"
                              >
                                {lease.number}
                              </Link>
                              {daysToEnd !== null ? (
                                <p
                                  className="tnum text-xs"
                                  style={{
                                    color:
                                      daysToEnd < 90
                                        ? "var(--warn)"
                                        : "var(--text-subtle)",
                                  }}
                                >
                                  vence {formatDate(lease.endDate)}
                                </p>
                              ) : null}
                            </>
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
                          {lease ? (
                            <Money className="text-[13px] font-medium">
                              {money(Number(lease.currentRentCents))}
                            </Money>
                          ) : unit.listPriceCents ? (
                            <>
                              <Money
                                className="text-[13px]"
                                tone="info"
                              >
                                {money(Number(unit.listPriceCents))}
                              </Money>
                              <p
                                className="text-xs"
                                style={{ color: "var(--text-subtle)" }}
                              >
                                precio de lista
                              </p>
                            </>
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
                          {balanceCents > 0 ? (
                            <Money
                              className="text-[13px] font-medium"
                              tone={overdueCents > 0 ? "danger" : "warn"}
                            >
                              {money(balanceCents)}
                            </Money>
                          ) : lease ? (
                            <span className="text-xs" style={{ color: "var(--ok)" }}>
                              al dia
                            </span>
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
                          <Badge tone={status.tone}>{status.label}</Badge>
                        </Td>

                        <Td align="right">
                          <div className="flex justify-end gap-3">
                            {!lease ? (
                              <Link
                                href={`/contratos/nuevo?unidad=${unit.id}`}
                                className="text-xs font-medium"
                                style={{ color: "var(--accent-text)" }}
                              >
                                Alquilar
                              </Link>
                            ) : null}
                            <Link
                              href={`/inmuebles/${property.id}/unidades/${unit.id}/editar`}
                              className="text-xs font-medium"
                              style={{ color: "var(--text-muted)" }}
                            >
                              Editar
                            </Link>
                          </div>
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Mantenimiento abierto"
              subtitle="Reclamos sin resolver en este inmueble"
            />
            {property.maintenance.length === 0 ? (
              <EmptyState
                title="Sin reclamos abiertos"
                description="No hay pedidos de mantenimiento pendientes."
                icon={<Wrench size={26} />}
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Numero</Th>
                    <Th>Reclamo</Th>
                    <Th>Unidad</Th>
                    <Th>Prioridad</Th>
                    <Th align="right">Abierto</Th>
                    <Th>Estado</Th>
                  </tr>
                </thead>
                <tbody>
                  {property.maintenance.map((m) => {
                    const s = maintenanceDisplay(m.status);
                    const p = priorityDisplay(m.priority);
                    return (
                      <Tr key={m.id}>
                        <Td>
                          <span className="tnum text-xs font-medium">
                            {m.number}
                          </span>
                        </Td>
                        <Td>
                          <span className="text-[13px]">{m.title}</span>
                        </Td>
                        <Td>
                          <span
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {m.unit?.label ?? "—"}
                          </span>
                        </Td>
                        <Td>
                          <Badge tone={p.tone}>{p.label}</Badge>
                        </Td>
                        <Td align="right">
                          <span className="tnum text-xs">
                            {formatDate(m.openedAt)}
                          </span>
                        </Td>
                        <Td>
                          <Badge tone={s.tone}>{s.label}</Badge>
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Ocupacion" />
            <CardBody className="space-y-4">
              <p className="tnum text-3xl font-semibold tracking-tight">
                {(occupancy * 100).toFixed(0)}%
              </p>
              <Meter
                value={occupancy}
                tone={occupancy >= 0.9 ? "ok" : occupancy >= 0.5 ? "warn" : "danger"}
              />
              <dl className="grid grid-cols-2 gap-3 pt-1 text-xs">
                <Metric label="Ocupadas" value={occupied} />
                <Metric
                  label="Libres"
                  value={
                    property.units.filter((u) => u.status === "AVAILABLE").length
                  }
                />
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={owners.length > 1 ? "Propietarios" : "Propietario"}
            />
            <CardBody>
              {owners.length === 0 ? (
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  Ninguna unidad tiene titular cargado.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {owners.map(([ownerId, o]) => (
                    <li key={ownerId}>
                      <Link
                        href={`/contactos/${ownerId}`}
                        className="text-[13px] font-medium hover:underline"
                      >
                        {o.name}
                      </Link>
                      <p
                        className="text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {o.units} {o.units === 1 ? "unidad" : "unidades"}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Resumen" />
            <CardBody>
              <dl className="space-y-2 text-xs">
                <Row label="Alquiler mensual" value={money(monthlyRent)} />
                <Row
                  label="Saldo por cobrar"
                  value={money(totalDebt)}
                />
                <Row label="Ciudad" value={property.city} />
                {property.hoaName ? (
                  <Row label="Consorcio" value={property.hoaName} />
                ) : null}
                {property.hoaContact ? (
                  <Row label="Contacto" value={property.hoaContact} />
                ) : null}
              </dl>
            </CardBody>
          </Card>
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

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt style={{ color: "var(--text-muted)" }}>{label}</dt>
      <dd className="tnum mt-0.5 text-lg font-semibold">{value}</dd>
    </div>
  );
}
