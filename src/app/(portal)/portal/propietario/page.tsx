import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Building2, Printer, Wrench } from "lucide-react";
import { homeFor, requireSession } from "@/lib/auth";
import { getOwnerPortal } from "@/lib/services/portal";
import { getOwnerExpensas } from "@/lib/services/consortium";
import { formatMoney } from "@/lib/money";
import { formatDate, formatPeriod } from "@/lib/dates";
import {
  maintenanceDisplay,
  settlementDisplay,
  unitDisplay,
} from "@/lib/domain/display";
import {
  Alert,
  Badge,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Money,
  Table,
  Td,
  Th,
  Tr,
} from "@/components/ui";

export const metadata: Metadata = { title: "Mis propiedades" };

/**
 * Portal del propietario.
 *
 * Responde las dos preguntas por las que entra: cuanto voy a cobrar este mes, y
 * el detalle de lo que ya me liquidaron. La cuenta de cada liquidacion se
 * muestra completa —bruto, honorarios, descuentos, neto— porque un propietario
 * que no puede rehacer la cuenta desconfia del total.
 */
export default async function PortalPropietarioPage() {
  const session = await requireSession();

  // Si no es el rol de este portal, se lo manda al suyo en vez de rechazarlo.
  if (session.role !== "LANDLORD") {
    redirect(
      session.role === "TENANT" ? "/portal/inquilino" : homeFor(session.role),
    );
  }
  const [data, expensas] = await Promise.all([
    getOwnerPortal(session.orgId, session.contactId!),
    getOwnerExpensas(session.orgId, session.contactId!),
  ]);
  if (!data) notFound();
  // Un propietario puede tener solo unidades en un consorcio, sin nada en
  // alquiler: en ese caso no se le muestran tarjetas de renta en cero.
  const hasRentals = data.units.length > 0 || data.settlements.length > 0;

  const money = (c: number) => formatMoney(c);
  const moneyShort = (c: number) => formatMoney(c, { hideDecimals: true });

  const lastSettlement = data.settlements[0];
  const pendingRepairs = data.requests.filter(
    (r) => r.status !== "RESOLVED" && r.status !== "CLOSED" && r.costCents > 0,
  );

  return (
    <>
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">
          Hola {firstName(data.contactName)}
        </h1>
        {hasRentals ? (
          <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
            {data.units.length}{" "}
            {data.units.length === 1 ? "unidad" : "unidades"} ·{" "}
            {data.occupiedCount} alquiladas
          </p>
        ) : null}
      </div>

      {expensas.length > 0 ? <ExpensasCard units={expensas} /> : null}

      {hasRentals ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2">
            <Card>
              <CardBody className="text-center">
                <p
                  className="text-xs font-medium tracking-wide uppercase"
                  style={{ color: "var(--text-subtle)" }}
                >
                  Genera por mes
                </p>
                <p className="tnum mt-2 text-3xl font-semibold tracking-tight">
                  {money(data.monthlyCents)}
                </p>
                <p
                  className="mt-1 text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  Antes de honorarios y descuentos
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="text-center">
                <p
                  className="text-xs font-medium tracking-wide uppercase"
                  style={{ color: "var(--text-subtle)" }}
                >
                  Ultima liquidacion
                </p>
                {lastSettlement ? (
                  <>
                    <p
                      className="tnum mt-2 text-3xl font-semibold tracking-tight"
                      style={{ color: "var(--accent-text)" }}
                    >
                      {money(lastSettlement.netCents)}
                    </p>
                    <p
                      className="mt-1 text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {formatPeriod({
                        year: lastSettlement.periodYear,
                        month: lastSettlement.periodMonth,
                      })}
                      {lastSettlement.paidAt
                        ? ` · transferida el ${formatDate(lastSettlement.paidAt)}`
                        : " · pendiente de transferir"}
                    </p>
                  </>
                ) : (
                  <p
                    className="mt-2 text-sm"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Todavia no hay liquidaciones emitidas.
                  </p>
                )}
              </CardBody>
            </Card>
          </div>

          {pendingRepairs.length > 0 ? (
            <div className="mb-6">
              <Alert tone="warn" title="Reparaciones en curso">
                Hay {pendingRepairs.length} reparacion(es) en marcha por{" "}
                {moneyShort(
                  pendingRepairs.reduce((a, r) => a + r.costCents, 0),
                )}
                . Cuando se terminen, el costo se descuenta de tu proxima
                liquidacion.
              </Alert>
            </div>
          ) : null}

          {/* Unidades */}
          <Card className="mb-6">
            <CardHeader
              title="Tus unidades"
              subtitle="Estado y renta de cada una"
            />
            {data.units.length === 0 ? (
              <EmptyState
                title="No hay unidades a tu nombre"
                icon={<Building2 size={26} />}
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Unidad</Th>
                    <Th>Inquilino</Th>
                    <Th align="right">Alquiler</Th>
                    <Th align="right">Te corresponde</Th>
                    <Th>Estado</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.units.map((u) => {
                    const st = unitDisplay(u.status);
                    return (
                      <Tr key={u.id}>
                        <Td>
                          <p className="text-[13px] font-medium">
                            {u.propertyName} {u.label}
                          </p>
                          <p
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {u.address}
                            {u.share < 1
                              ? ` · ${(u.share * 100).toFixed(0)}% tuyo`
                              : ""}
                          </p>
                        </Td>

                        <Td>
                          {u.tenantName ? (
                            <>
                              <p className="text-[13px]">{u.tenantName}</p>
                              {u.leaseEndDate ? (
                                <p
                                  className="tnum text-xs"
                                  style={{ color: "var(--text-subtle)" }}
                                >
                                  hasta {formatDate(u.leaseEndDate)}
                                </p>
                              ) : null}
                            </>
                          ) : (
                            <span
                              className="text-xs"
                              style={{ color: "var(--text-muted)" }}
                            >
                              sin alquilar
                            </span>
                          )}
                        </Td>

                        <Td align="right">
                          {u.currentRentCents > 0 ? (
                            <Money className="text-[13px]">
                              {money(u.currentRentCents)}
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
                          {u.ownerShareCents > 0 ? (
                            <Money className="text-[13px] font-medium">
                              {money(u.ownerShareCents)}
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
                          <Badge tone={st.tone}>{st.label}</Badge>
                          {u.balanceCents > 0 ? (
                            <p
                              className="tnum mt-0.5 text-xs"
                              style={{ color: "var(--warn)" }}
                            >
                              {moneyShort(u.balanceCents)} por cobrar
                            </p>
                          ) : null}
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
            <div
              className="border-t px-5 py-3 text-xs"
              style={{
                borderColor: "var(--border)",
                color: "var(--text-muted)",
              }}
            >
              Lo que figura &quot;por cobrar&quot; es deuda del inquilino
              todavia no percibida. Solo se te liquida lo efectivamente cobrado.
            </div>
          </Card>

          {/* Liquidaciones */}
          <Card className="mb-6">
            <CardHeader
              title="Tus liquidaciones"
              subtitle={
                data.totalNetCents > 0
                  ? `${moneyShort(data.totalNetCents)} girados en total`
                  : "Rendicion mensual"
              }
            />
            {data.settlements.length === 0 ? (
              <EmptyState title="Todavia no hay liquidaciones" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Periodo</Th>
                    <Th align="right">Cobrado</Th>
                    <Th align="right">Honorarios</Th>
                    <Th align="right">Descuentos</Th>
                    <Th align="right">Neto</Th>
                    <Th>Estado</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {data.settlements.map((s) => {
                    const d = settlementDisplay(s.status);
                    return (
                      <Tr key={s.id}>
                        <Td>
                          <p className="text-[13px] font-medium">
                            {formatPeriod({
                              year: s.periodYear,
                              month: s.periodMonth,
                            })}
                          </p>
                          <p
                            className="tnum text-xs"
                            style={{ color: "var(--text-subtle)" }}
                          >
                            {s.number}
                          </p>
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]">
                            {money(s.grossCents)}
                          </Money>
                        </Td>
                        <Td align="right">
                          <Money className="text-[13px]" tone="accent">
                            −{money(s.commissionCents)}
                          </Money>
                        </Td>
                        <Td align="right">
                          {s.deductionCents > 0 ? (
                            <Money className="text-[13px]" tone="warn">
                              −{money(s.deductionCents)}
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
                            {money(s.netCents)}
                          </Money>
                        </Td>
                        <Td>
                          <Badge tone={d.tone}>{d.label}</Badge>
                        </Td>
                        <Td align="right">
                          <Link
                            href={`/liquidaciones/${s.id}`}
                            className="inline-flex items-center gap-1 text-xs font-medium"
                            style={{ color: "var(--accent-text)" }}
                          >
                            <Printer size={12} />
                            Ver
                          </Link>
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
        </>
      ) : null}

      {/* Mantenimiento */}
      <Card>
        <CardHeader
          title="Mantenimiento"
          subtitle="Reparaciones en tus unidades"
        />
        {data.requests.length === 0 ? (
          <EmptyState
            title="Sin reclamos"
            description="No hay nada reportado en tus unidades."
            icon={<Wrench size={26} />}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Reclamo</Th>
                <Th>Unidad</Th>
                <Th align="right">Abierto</Th>
                <Th align="right">Costo</Th>
                <Th>Estado</Th>
              </tr>
            </thead>
            <tbody>
              {data.requests.map((r) => {
                const d = maintenanceDisplay(r.status);
                return (
                  <Tr key={r.id}>
                    <Td>
                      <p className="text-[13px]">{r.title}</p>
                      <p
                        className="tnum text-xs"
                        style={{ color: "var(--text-subtle)" }}
                      >
                        {r.number}
                      </p>
                    </Td>
                    <Td>
                      <span
                        className="text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {r.unitLabel ?? "—"}
                      </span>
                    </Td>
                    <Td align="right">
                      <span className="tnum text-[13px]">
                        {formatDate(r.openedAt)}
                      </span>
                    </Td>
                    <Td align="right">
                      {r.costCents > 0 ? (
                        <Money className="text-[13px]">
                          {moneyShort(r.costCents)}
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
      </Card>
    </>
  );
}

/**
 * Expensas de las unidades que el propietario tiene en consorcios que
 * administra la inmobiliaria: cuanto debe, cuando vence y cada liquidacion.
 */
function ExpensasCard({
  units,
}: {
  units: Awaited<ReturnType<typeof getOwnerExpensas>>;
}) {
  return (
    <Card className="mb-6">
      <CardHeader
        title="Expensas"
        subtitle="Tus unidades en consorcios administrados"
      />
      <CardBody className="space-y-5">
        {units.map((u) => {
          const last = u.liquidations[0];
          return (
            <div key={u.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-[13px] font-medium">
                    {u.consortium.name} · {u.label}
                  </p>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {u.consortium.addressLine} · coeficiente{" "}
                    {u.coefficientPct.toLocaleString("es-AR", {
                      maximumFractionDigits: 4,
                    })}
                    %
                  </p>
                </div>
                <div className="text-right">
                  <Money
                    className="text-lg font-semibold"
                    tone={u.overdueCents > 0 ? "danger" : undefined}
                  >
                    {u.balanceCents > 0
                      ? formatMoney(u.balanceCents)
                      : "Al dia"}
                  </Money>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {u.overdueCents > 0
                      ? `${formatMoney(u.overdueCents)} vencido`
                      : u.balanceCents > 0 && last
                        ? `vence el ${formatDate(last.dueDate)}`
                        : u.balanceCents < 0
                          ? "saldo a favor"
                          : ""}
                  </p>
                </div>
              </div>

              {u.balanceCents > 0 &&
              (u.consortium.bankAlias || u.consortium.bankCbu) ? (
                <p
                  className="mt-1 text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  Transferi a la cuenta del consorcio
                  {u.consortium.bankAlias
                    ? `, alias ${u.consortium.bankAlias}`
                    : ""}
                  {u.consortium.bankCbu ? `, CBU ${u.consortium.bankCbu}` : ""}.
                </p>
              ) : null}

              {u.liquidations.length > 0 ? (
                <ul
                  className="mt-3 divide-y text-[13px]"
                  style={{ borderColor: "var(--border)" }}
                >
                  {u.liquidations.map((l) => (
                    <li
                      key={l.id}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <span>
                        {formatPeriod({
                          year: l.periodYear,
                          month: l.periodMonth,
                        })}
                        <span
                          className="tnum ml-2 text-xs"
                          style={{ color: "var(--text-subtle)" }}
                        >
                          {l.number}
                        </span>
                      </span>
                      <span className="flex items-center gap-4">
                        <Money className="text-[13px]">
                          {formatMoney(l.monthCents)}
                        </Money>
                        <Link
                          href={`/expensas/${l.id}`}
                          className="inline-flex items-center gap-1 text-xs font-medium"
                          style={{ color: "var(--accent-text)" }}
                        >
                          <Printer size={12} />
                          Ver
                        </Link>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p
                  className="mt-2 text-xs"
                  style={{ color: "var(--text-subtle)" }}
                >
                  Todavia no hay liquidaciones emitidas.
                </p>
              )}
            </div>
          );
        })}
      </CardBody>
    </Card>
  );
}

function firstName(displayName: string): string {
  if (displayName.includes(",")) {
    const given = displayName.split(",")[1]?.trim();
    if (given) return given.split(" ")[0]!;
  }
  return displayName.split(" ")[0] ?? displayName;
}
