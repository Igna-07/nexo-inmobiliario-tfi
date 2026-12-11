import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FileText, Printer, Receipt, Wrench } from "lucide-react";
import { homeFor, requireSession } from "@/backend/auth/auth";
import { getTenantPortal } from "@/backend/services/rentals/portal";
import { findIntegration } from "@/backend/integrations/registry";
import { PayForm } from "./pay-form";
import { RequestForm } from "./request-form";
import { formatMoney } from "@/shared/utils/money";
import { formatDate, formatPeriod } from "@/shared/utils/dates";
import { invoiceDisplay, maintenanceDisplay } from "@/frontend/utils/display";
import {
  INDEX_KIND_LABELS,
  PAYMENT_METHOD_LABELS,
  type IndexKind,
  type PaymentMethod,
} from "@/shared/domain/enums";
import {
  Alert,
  Badge,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Money,
  PageHeader,
} from "@/frontend/components/ui";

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
 *
 * Todo el historial se lista como filas apiladas, no como tabla: casi todas las
 * visitas son desde un telefono de 360px, donde una tabla de cuatro columnas
 * obliga a un scroll horizontal que nadie descubre.
 */
export default async function PortalInquilinoPage() {
  const session = await requireSession();

  // Si no es el rol de este portal, se lo manda al suyo en vez de rechazarlo.
  if (session.role !== "TENANT") {
    redirect(session.role === "LANDLORD" ? "/portal/propietario" : homeFor(session.role));
  }

  // Las dos consultas son independientes: van juntas.
  const [data, mercadoPago] = await Promise.all([
    getTenantPortal(session.orgId, session.contactId!),
    findIntegration(session.orgId, "MERCADOPAGO"),
  ]);
  if (!data) notFound();

  const money = (c: number) => formatMoney(c);
  const activeLease = data.leases[0];
  // El boton de pago solo existe si la inmobiliaria conecto Mercado Pago: no
  // hay modo simulado para cobrar plata.
  const canPayOnline =
    activeLease !== undefined && data.balanceCents > 0 && mercadoPago !== null;

  // El numero grande de la tarjeta de arriba. Tres casos, incluido el saldo a
  // favor: un credito mostrado como "Tu saldo -$12.000" se lee como deuda.
  const balance =
    data.balanceCents === 0
      ? {
          caps: "Estas al dia",
          color: "var(--ok)",
          figure: "Sin deuda",
          hint: activeLease
            ? `Tu proxima cuota vence el dia ${activeLease.dueDay} y es de ${money(activeLease.monthlyTotalCents)}.`
            : null,
        }
      : data.balanceCents < 0
        ? {
            caps: "Saldo a favor",
            color: "var(--ok)",
            figure: money(-data.balanceCents),
            hint: "Tenes saldo a favor: se descuenta de tu proxima cuota.",
          }
        : {
            caps: "Tu saldo",
            color: data.overdueCents > 0 ? "var(--danger)" : "var(--text)",
            figure: money(data.balanceCents),
            hint: null,
          };

  return (
    <>
      <PageHeader
        title={`Hola ${firstName(data.contactName)}`}
        subtitle={
          activeLease
            ? `${activeLease.propertyName} · ${activeLease.unitLabel}`
            : "Tu cuenta"
        }
      />

      <div className="stagger space-y-6">
        {/* La respuesta a "cuanto debo", grande y arriba. */}
        <Card className="lift">
          <CardBody className="py-8 text-center">
            <p className="caps" style={{ color: "var(--text-muted)" }}>
              {balance.caps}
            </p>
            <p
              className="tnum mt-3 font-serif text-5xl leading-none font-normal tracking-tight"
              style={{ color: balance.color }}
            >
              {balance.figure}
            </p>
            {data.overdueCents > 0 ? (
              <p className="mt-3 flex flex-wrap items-center justify-center gap-2 text-sm">
                <Badge tone="danger">Vencido</Badge>
                <span style={{ color: "var(--text-muted)" }}>
                  {money(data.overdueCents)} ya pasaron su vencimiento
                </span>
              </p>
            ) : null}
            {balance.hint ? (
              <p className="mt-3 text-sm" style={{ color: "var(--text-muted)" }}>
                {balance.hint}
              </p>
            ) : null}
            {canPayOnline ? (
              <PayForm
                leaseId={activeLease.id}
                label={`Pagar ${money(data.balanceCents)} con Mercado Pago`}
              />
            ) : null}
          </CardBody>
        </Card>

        {data.openItems.length > 0 ? (
          <Card>
            <CardHeader
              title="Como se compone"
              subtitle="Cada concepto con su vencimiento"
            />
            <ul className="divide-y px-5" style={{ borderColor: "var(--border)" }}>
              {data.openItems.map((item, i) => (
                <li
                  // `openItems` no expone id propio: el numero de factura mas la
                  // posicion es lo unico estable que llega del servicio.
                  key={`${item.invoiceNumber}-${i}`}
                  className="flex items-start justify-between gap-3 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm">{item.label}</p>
                    <p
                      className="mt-1 flex flex-wrap items-center gap-2 text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <span className="tnum">
                        Vence {formatDate(item.dueDate)}
                      </span>
                      {item.isOverdue ? (
                        <Badge tone="danger">Vencido</Badge>
                      ) : null}
                    </p>
                  </div>
                  <Money
                    className="shrink-0 text-sm font-medium"
                    tone={item.isOverdue ? "danger" : undefined}
                  >
                    {money(item.balanceCents)}
                  </Money>
                </li>
              ))}
            </ul>
            <div
              className="border-t px-5 py-3 text-xs"
              style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
            >
              Si ya pagaste algo que figura aca, llamanos al telefono de arriba:
              puede ser una transferencia que todavia no se acredito.
            </div>
          </Card>
        ) : null}

        {/* Datos del contrato */}
        {activeLease ? (
          <Card>
            <CardHeader
              title="Tu contrato"
              subtitle={`${activeLease.number} · ${activeLease.address}`}
              action={
                <Link
                  href={`/estado-de-cuenta/${activeLease.id}`}
                  target="_blank"
                  rel="noreferrer"
                  title="Se abre en una pestana nueva, lista para imprimir"
                  className="inline-flex items-center gap-1.5 text-xs font-medium"
                  style={{ color: "var(--accent-text)" }}
                >
                  <Printer size={13} />
                  Imprimir estado de cuenta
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
                <Item label="Vence el dia" value={String(activeLease.dueDay)} />
              </dl>

              {activeLease.charges.length > 0 ? (
                <div
                  className="mt-5 border-t pt-4"
                  style={{ borderColor: "var(--border)" }}
                >
                  <p className="caps mb-2" style={{ color: "var(--text-muted)" }}>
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
                <div className="mt-5">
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

        {/* Recibos. Sin importes en verde: el color es estado, no decoracion. */}
        <Card>
          <CardHeader title="Tus pagos" subtitle="Podes descargar cada recibo" />
          {data.payments.length === 0 ? (
            <EmptyState
              title="Todavia no hay pagos registrados"
              description="Cuando registremos un pago tuyo, el recibo para imprimir te queda disponible aca."
              icon={<Receipt size={26} />}
            />
          ) : (
            <ul className="divide-y px-5" style={{ borderColor: "var(--border)" }}>
              {data.payments.map((p) => (
                <li
                  key={p.id}
                  className="flex items-start justify-between gap-3 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="tnum text-sm">{formatDate(p.paymentDate)}</p>
                    <p
                      className="tnum mt-1 text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ??
                        p.method}
                      {p.receiptNumber ? ` · Recibo ${p.receiptNumber}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Money className="text-sm font-medium">
                      {money(p.amountCents)}
                    </Money>
                    <Link
                      href={`/recibos/${p.id}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Se abre en una pestana nueva, lista para imprimir"
                      className="inline-flex items-center gap-1.5 text-xs font-medium"
                      style={{ color: "var(--accent-text)" }}
                    >
                      <Printer size={13} />
                      Ver recibo
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Cuotas */}
        <Card>
          <CardHeader title="Tus cuotas" subtitle="Historial de facturacion" />
          {data.invoices.length === 0 ? (
            <EmptyState
              title="Sin cuotas emitidas"
              description="Cada mes vas a ver aca la cuota del periodo, con su vencimiento y lo que lleva pagado."
              icon={<FileText size={26} />}
            />
          ) : (
            <ul className="divide-y px-5" style={{ borderColor: "var(--border)" }}>
              {data.invoices.map((inv) => {
                const d = invoiceDisplay(inv.status);
                return (
                  <li
                    key={inv.id}
                    className="flex items-start justify-between gap-3 py-3.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm">
                        {formatPeriod({
                          year: inv.periodYear,
                          month: inv.periodMonth,
                        })}
                      </p>
                      <p
                        className="tnum mt-1 text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Vence {formatDate(inv.dueDate)} · Pagado{" "}
                        {money(inv.paidCents)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <Money className="text-sm font-medium">
                        {money(inv.totalCents)}
                      </Money>
                      <Badge tone={d.tone}>{d.label}</Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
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
            <ul className="divide-y px-5" style={{ borderColor: "var(--border)" }}>
              {data.requests.map((r) => {
                const d = maintenanceDisplay(r.status);
                return (
                  <li
                    key={r.id}
                    className="flex items-start justify-between gap-3 py-3.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm">{r.title}</p>
                      <p
                        className="tnum mt-1 text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {r.number} · {formatDate(r.openedAt)}
                      </p>
                    </div>
                    <Badge tone={d.tone}>{d.label}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
          {activeLease ? <RequestForm leaseId={activeLease.id} /> : null}
        </Card>
      </div>
    </>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs" style={{ color: "var(--text-muted)" }}>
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
