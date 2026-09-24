import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FileText, Printer, Wrench } from "lucide-react";
import { homeFor, requireSession } from "@/lib/auth";
import { getTenantPortal } from "@/lib/services/portal";
import { findIntegration } from "@/lib/integrations/registry";
import { payOnlineAction } from "./actions";
import { RequestForm } from "./request-form";
import { formatMoney } from "@/lib/money";
import { formatDate, formatPeriod } from "@/lib/dates";
import { invoiceDisplay, maintenanceDisplay } from "@/lib/domain/display";
import {
  INDEX_KIND_LABELS,
  PAYMENT_METHOD_LABELS,
  type IndexKind,
  type PaymentMethod,
} from "@/lib/domain/enums";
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

export const metadata: Metadata = { title: "Mi cuenta" };

/**
 * Portal del inquilino.
 *
 * Responde en una pantalla las tres preguntas por las que alguien entra:
 * cuanto debo, cuando vence, y como bajo el recibo. Todo lo demas va abajo.
 *
 * El saldo sale del MISMO motor que usa el panel interno (`getOpenItems`), asi
 * que el inquilino ve exactamente el numero que ve la inmobiliaria. Dos
 * calculos distintos del mismo saldo es la forma mas rapida de perder una
 * discusion por escrito.
 */
export default async function PortalInquilinoPage() {
  const session = await requireSession();

  // Si no es el rol de este portal, se lo manda al suyo en vez de rechazarlo.
  if (session.role !== "TENANT") {
    redirect(session.role === "LANDLORD" ? "/portal/propietario" : homeFor(session.role));
  }
  const data = await getTenantPortal(session.orgId, session.contactId!);
  if (!data) notFound();

  const money = (c: number) => formatMoney(c);
  const activeLease = data.leases[0];
  // El boton de pago solo existe si la inmobiliaria conecto Mercado Pago: no
  // hay modo simulado para cobrar plata.
  const canPayOnline =
    activeLease !== undefined &&
    data.balanceCents > 0 &&
    (await findIntegration(session.orgId, "MERCADOPAGO")) !== null;

  return (
    <>
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">
          Hola {firstName(data.contactName)}
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
          {activeLease
            ? `${activeLease.propertyName} · ${activeLease.unitLabel}`
            : "Tu cuenta"}
        </p>
      </div>

      {/* La respuesta a "cuanto debo", grande y arriba. */}
      <Card className="mb-6">
        <CardBody className="text-center">
          {data.balanceCents === 0 ? (
            <>
              <p
                className="text-xs font-medium tracking-wide uppercase"
                style={{ color: "var(--ok)" }}
              >
                Estas al dia
              </p>
              <p
                className="tnum mt-2 text-3xl font-semibold tracking-tight"
                style={{ color: "var(--ok)" }}
              >
                Sin deuda
              </p>
              {activeLease ? (
                <p
                  className="mt-2 text-sm"
                  style={{ color: "var(--text-muted)" }}
                >
                  Tu proxima cuota vence el dia {activeLease.dueDay} y es de{" "}
                  {money(activeLease.monthlyTotalCents)}.
                </p>
              ) : null}
            </>
          ) : (
            <>
              <p
                className="text-xs font-medium tracking-wide uppercase"
                style={{ color: "var(--text-subtle)" }}
              >
                Tu saldo
              </p>
              <p
                className="tnum mt-2 text-4xl font-semibold tracking-tight"
                style={{
                  color:
                    data.overdueCents > 0 ? "var(--danger)" : "var(--text)",
                }}
              >
                {money(data.balanceCents)}
              </p>
              {data.overdueCents > 0 ? (
                <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
                  {money(data.overdueCents)} ya estan vencidos
                </p>
              ) : null}
              {canPayOnline ? (
                <form action={payOnlineAction} className="mt-4">
                  <input type="hidden" name="leaseId" value={activeLease.id} />
                  <button
                    type="submit"
                    className="h-11 rounded-lg px-6 text-sm font-semibold text-white"
                    style={{ background: "#009ee3" }}
                  >
                    Pagar {money(data.balanceCents)} con Mercado Pago
                  </button>
                </form>
              ) : null}
            </>
          )}
        </CardBody>
      </Card>

      {data.openItems.length > 0 ? (
        <Card className="mb-6">
          <CardHeader
            title="Como se compone"
            subtitle="Cada concepto con su vencimiento"
          />
          <Table>
            <thead>
              <tr>
                <Th>Concepto</Th>
                <Th align="right">Vence</Th>
                <Th align="right">Importe</Th>
              </tr>
            </thead>
            <tbody>
              {data.openItems.map((item, i) => (
                <Tr key={`${item.invoiceNumber}-${i}`}>
                  <Td>
                    <span className="text-[13px]">{item.label}</span>
                  </Td>
                  <Td align="right">
                    <span
                      className="tnum text-[13px]"
                      style={{
                        color: item.isOverdue ? "var(--danger)" : undefined,
                      }}
                    >
                      {formatDate(item.dueDate)}
                    </span>
                  </Td>
                  <Td align="right">
                    <Money
                      className="text-[13px] font-medium"
                      tone={item.isOverdue ? "danger" : undefined}
                    >
                      {money(item.balanceCents)}
                    </Money>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div
            className="border-t px-5 py-3 text-xs"
            style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
          >
            Si ya pagaste algo que figura aca, escribinos: puede ser una
            transferencia que todavia no se acredito.
          </div>
        </Card>
      ) : null}

      {/* Datos del contrato */}
      {activeLease ? (
        <Card className="mb-6">
          <CardHeader
            title="Tu contrato"
            subtitle={`${activeLease.number} · ${activeLease.address}`}
            action={
              <Link
                href={`/estado-de-cuenta/${activeLease.id}`}
                className="inline-flex items-center gap-1 text-xs font-medium"
                style={{ color: "var(--accent-text)" }}
              >
                <Printer size={12} />
                Estado de cuenta
              </Link>
            }
          />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Item
                label="Alquiler vigente"
                value={money(activeLease.currentRentCents)}
              />
              <Item
                label="Total mensual"
                value={money(activeLease.monthlyTotalCents)}
              />
              <Item
                label="Vigencia"
                value={`${formatDate(activeLease.startDate)} al ${formatDate(activeLease.endDate)}`}
              />
              <Item
                label="Vence el dia"
                value={String(activeLease.dueDay)}
              />
            </dl>

            {activeLease.charges.length > 0 ? (
              <div
                className="mt-4 border-t pt-4"
                style={{ borderColor: "var(--border)" }}
              >
                <p
                  className="mb-2 text-xs font-medium tracking-wide uppercase"
                  style={{ color: "var(--text-subtle)" }}
                >
                  Ademas del alquiler
                </p>
                <ul className="space-y-1.5">
                  {activeLease.charges.map((c) => (
                    <li
                      key={c.label}
                      className="flex items-baseline justify-between gap-3 text-sm"
                    >
                      <span>{c.label}</span>
                      <Money className="font-medium">
                        {money(c.amountCents)}
                      </Money>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {activeLease.adjustmentIndex !== "NONE" &&
            activeLease.nextAdjustmentDate ? (
              <div className="mt-4">
                <Alert tone="info">
                  El alquiler se actualiza por{" "}
                  {INDEX_KIND_LABELS[
                    activeLease.adjustmentIndex as IndexKind
                  ] ?? activeLease.adjustmentIndex}
                  . El proximo ajuste es el{" "}
                  {formatDate(activeLease.nextAdjustmentDate)}. El importe
                  depende del indice publicado a esa fecha.
                </Alert>
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {/* Recibos */}
      <Card className="mb-6">
        <CardHeader title="Tus pagos" subtitle="Podes descargar cada recibo" />
        {data.payments.length === 0 ? (
          <EmptyState title="Todavia no hay pagos registrados" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Fecha</Th>
                <Th>Recibo</Th>
                <Th>Medio</Th>
                <Th align="right">Importe</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.payments.map((p) => (
                <Tr key={p.id}>
                  <Td>
                    <span className="tnum text-[13px]">
                      {formatDate(p.paymentDate)}
                    </span>
                  </Td>
                  <Td>
                    <span className="tnum text-xs" style={{ color: "var(--text-muted)" }}>
                      {p.receiptNumber ?? "—"}
                    </span>
                  </Td>
                  <Td>
                    <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ?? p.method}
                    </span>
                  </Td>
                  <Td align="right">
                    <Money className="text-[13px] font-medium" tone="ok">
                      {money(p.amountCents)}
                    </Money>
                  </Td>
                  <Td align="right">
                    <Link
                      href={`/recibos/${p.id}`}
                      className="inline-flex items-center gap-1 text-xs font-medium"
                      style={{ color: "var(--accent-text)" }}
                    >
                      <Printer size={12} />
                      Ver
                    </Link>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Cuotas */}
      <Card className="mb-6">
        <CardHeader title="Tus cuotas" subtitle="Historial de facturacion" />
        {data.invoices.length === 0 ? (
          <EmptyState title="Sin cuotas emitidas" icon={<FileText size={26} />} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Periodo</Th>
                <Th align="right">Vence</Th>
                <Th align="right">Total</Th>
                <Th align="right">Pagado</Th>
                <Th>Estado</Th>
              </tr>
            </thead>
            <tbody>
              {data.invoices.map((inv) => {
                const d = invoiceDisplay(inv.status);
                return (
                  <Tr key={inv.id}>
                    <Td>
                      <span className="text-[13px]">
                        {formatPeriod({
                          year: inv.periodYear,
                          month: inv.periodMonth,
                        })}
                      </span>
                    </Td>
                    <Td align="right">
                      <span className="tnum text-[13px]">
                        {formatDate(inv.dueDate)}
                      </span>
                    </Td>
                    <Td align="right">
                      <Money className="text-[13px]">{money(inv.totalCents)}</Money>
                    </Td>
                    <Td align="right">
                      <Money className="text-[13px]">{money(inv.paidCents)}</Money>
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

      {/* Reclamos */}
      <Card>
        <CardHeader
          title="Reclamos"
          subtitle="Lo que reportaste y en que quedo"
        />
        {data.requests.length === 0 ? (
          <EmptyState
            title="Sin reclamos"
            description="Si se rompe algo, reportalo aca abajo o por WhatsApp."
            icon={<Wrench size={26} />}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Reclamo</Th>
                <Th align="right">Abierto</Th>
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
                      <p className="tnum text-xs" style={{ color: "var(--text-subtle)" }}>
                        {r.number}
                      </p>
                    </Td>
                    <Td align="right">
                      <span className="tnum text-[13px]">
                        {formatDate(r.openedAt)}
                      </span>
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
        {activeLease ? <RequestForm leaseId={activeLease.id} /> : null}
      </Card>
    </>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs" style={{ color: "var(--text-subtle)" }}>
        {label}
      </dt>
      <dd className="tnum mt-0.5 text-sm font-medium">{value}</dd>
    </div>
  );
}

/** "Medina, Lucia" -> "Lucia". Un portal que saluda con el apellido suena a carta de banco. */
function firstName(displayName: string): string {
  if (displayName.includes(",")) {
    const given = displayName.split(",")[1]?.trim();
    if (given) return given.split(" ")[0]!;
  }
  return displayName.split(" ")[0] ?? displayName;
}
