import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireSession } from "@/backend/auth/auth";
import { isStaffRole } from "@/shared/domain/enums";
import { tenantOwnsPayment } from "@/backend/services/rentals/portal";
import { db } from "@/backend/database/db";
import { formatMoney, sumBy } from "@/shared/utils/money";
import { formatDate, formatDateLong, formatPeriod } from "@/shared/utils/dates";
import {
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
} from "@/shared/domain/enums";
import {
  DocumentBlock,
  DocumentCell,
  DocumentFooter,
  DocumentHeader,
  DocumentRow,
  DocumentTable,
  DocumentTotal,
  PrintBar,
} from "@/frontend/components/print/print";

export const metadata: Metadata = { title: "Recibo" };

/**
 * Recibo de cobro.
 *
 * Detalla la imputacion concepto por concepto, no solo el total. Es lo que le
 * permite al inquilino verificar que su pago parcial se aplico donde
 * corresponde, y a la inmobiliaria defender el criterio si lo discute.
 */
export default async function ReciboPage({
  params,
}: PageProps<"/recibos/[id]">) {
  const session = await requireSession();
  const { id } = await params;

  /**
   * Un inquilino puede ver SU recibo, y solo el suyo.
   *
   * El id del comprobante viaja en la URL, asi que sin esta verificacion
   * cualquier inquilino leeria el recibo de otro cambiando un caracter. El
   * staff ve todos los de su organizacion; un tercero no ve ninguno.
   */
  if (!isStaffRole(session.role)) {
    const allowed =
      session.contactId !== null &&
      (await tenantOwnsPayment(session.orgId, session.contactId, id));
    if (!allowed) notFound();
  }

  const payment = await db.payment.findFirst({
    where: { id, orgId: session.orgId },
    include: {
      org: true,
      payer: true,
      lease: {
        include: {
          unit: { include: { property: true } },
          parties: {
            where: { role: "TENANT" },
            orderBy: { isPrimary: "desc" },
            include: { contact: true },
          },
        },
      },
      allocations: {
        include: {
          invoice: {
            select: { number: true, periodYear: true, periodMonth: true },
          },
          invoiceItem: { select: { label: true, kind: true } },
        },
      },
    },
  });

  if (!payment) notFound();

  const tenant = payment.payer ?? payment.lease?.parties[0]?.contact ?? null;
  const unit = payment.lease?.unit;
  const allocated = sumBy(payment.allocations, (a) => Number(a.amountCents));
  const unallocated = Number(payment.unallocatedCents);
  const isVoid = payment.status === "VOID";

  return (
    <>
      {/* El enlace de vuelta depende del rol: un inquilino no puede entrar al
          panel interno, y mandarlo ahi seria devolverlo a una pantalla que le
          rebota. */}
      <PrintBar
        backHref={
          isStaffRole(session.role)
            ? payment.lease
              ? `/contratos/${payment.lease.id}`
              : "/cobranzas"
            : "/portal/inquilino"
        }
        backLabel={isStaffRole(session.role) ? "Volver al sistema" : "Volver a mi cuenta"}
      />

      <article className="sheet">
        <DocumentHeader
          org={payment.org}
          title="Recibo de cobro"
          number={payment.receiptNumber ?? "—"}
          date={formatDateLong(payment.paymentDate)}
          subtitle={
            PAYMENT_METHOD_LABELS[payment.method as PaymentMethod] ??
            payment.method
          }
        />

        {isVoid ? (
          <div
            className="mb-6 rounded-lg px-4 py-3 text-sm font-semibold"
            style={{ background: "#fef2f2", color: "#b91c1c" }}
          >
            COMPROBANTE ANULADO — sin validez
          </div>
        ) : null}

        <div className="mb-8 grid grid-cols-2 gap-8">
          <DocumentBlock label="Recibimos de">
            <p className="font-medium">{tenant?.displayName ?? "—"}</p>
            {tenant?.docNumber ? (
              <p className="tnum text-xs" style={{ color: "var(--ink-soft)" }}>
                {tenant.docType} {tenant.docNumber}
              </p>
            ) : null}
          </DocumentBlock>

          <DocumentBlock label="En concepto de">
            {unit ? (
              <>
                <p className="font-medium">
                  {unit.property.name} — {unit.label}
                </p>
                <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                  {unit.property.addressLine} {unit.property.addressNumber ?? ""}
                  {unit.property.neighborhood
                    ? `, ${unit.property.neighborhood}`
                    : ""}
                </p>
                <p className="tnum text-xs" style={{ color: "var(--ink-soft)" }}>
                  Contrato {payment.lease?.number}
                </p>
              </>
            ) : (
              <p style={{ color: "var(--ink-soft)" }}>Pago sin contrato asociado</p>
            )}
          </DocumentBlock>
        </div>

        {payment.allocations.length > 0 ? (
          <DocumentTable
            columns={[
              { label: "Periodo" },
              { label: "Cuota" },
              { label: "Concepto" },
              { label: "Importe", align: "right" },
            ]}
          >
            {payment.allocations.map((a) => (
              <DocumentRow key={a.id}>
                <DocumentCell>
                  {formatPeriod({
                    year: a.invoice.periodYear,
                    month: a.invoice.periodMonth,
                  })}
                </DocumentCell>
                <DocumentCell muted>
                  <span className="tnum text-xs">{a.invoice.number}</span>
                </DocumentCell>
                <DocumentCell>
                  {a.invoiceItem?.label ?? "Intereses punitorios"}
                </DocumentCell>
                <DocumentCell align="right">
                  {formatMoney(Number(a.amountCents))}
                </DocumentCell>
              </DocumentRow>
            ))}

            {unallocated > 0 ? (
              <DocumentRow>
                <DocumentCell colSpan={3} muted>
                  Saldo a cuenta (queda disponible para futuras cuotas)
                </DocumentCell>
                <DocumentCell align="right">
                  {formatMoney(unallocated)}
                </DocumentCell>
              </DocumentRow>
            ) : null}
          </DocumentTable>
        ) : (
          <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
            Este cobro no tiene imputaciones registradas.
          </p>
        )}

        <DocumentTotal
          label="Total recibido"
          value={formatMoney(Number(payment.amountCents))}
          note={
            unallocated > 0
              ? `${formatMoney(allocated)} imputados y ${formatMoney(unallocated)} a cuenta`
              : payment.reference
                ? `Referencia: ${payment.reference}`
                : undefined
          }
        />

        <DocumentFooter
          signatureLabel={payment.org.name}
          legend={
            "Este recibo acredita el pago de los conceptos detallados y por los importes indicados. " +
            "La imputacion se realiza en el orden pactado: primero expensas e impuestos, luego el alquiler y por " +
            "ultimo los intereses punitorios. " +
            `Emitido el ${formatDate(payment.createdAt)}.`
          }
        />
      </article>
    </>
  );
}
