import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireSession } from "@/backend/auth/auth";
import { isStaffRole } from "@/shared/domain/enums";
import { tenantOwnsLease } from "@/backend/services/rentals/portal";
import { getOpenItems, type OpenItem } from "@/backend/services/finance/collections";
import { db } from "@/backend/database/db";
import { formatMoney, sumBy } from "@/shared/utils/money";
import { formatDate, formatDateLong, startOfDayUTC, today } from "@/shared/utils/dates";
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

export const metadata: Metadata = { title: "Estado de cuenta" };

/**
 * Estado de cuenta del inquilino: el detalle de deuda que se le manda cuando
 * reclama cuanto debe.
 *
 * El saldo sale de `getOpenItems`, el MISMO motor que usa el panel interno y
 * el portal (decision 54): dos calculos distintos del mismo saldo es la forma
 * mas rapida de perder una discusion por escrito.
 */
export default async function EstadoDeCuentaPage({
  params,
}: PageProps<"/estado-de-cuenta/[leaseId]">) {
  const session = await requireSession();
  const { leaseId } = await params;

  // Un inquilino ve el estado de cuenta de SU contrato, y solo el suyo. Ver
  // la nota del recibo: el id viaja en la URL por necesidad, asi que hace
  // falta esta verificacion explicita.
  if (!isStaffRole(session.role)) {
    const allowed =
      session.contactId !== null &&
      (await tenantOwnsLease(session.orgId, session.contactId, leaseId));
    if (!allowed) notFound();
  }

  const lease = await db.lease.findFirst({
    where: { id: leaseId, orgId: session.orgId },
    include: {
      org: true,
      unit: { include: { property: true } },
      parties: {
        where: { role: "TENANT" },
        orderBy: { isPrimary: "desc" },
        include: { contact: true },
      },
    },
  });
  if (!lease) notFound();

  const openItems = await getOpenItems(lease.id);
  const now = today();

  // Agrupado por cuota, conservando el orden que ya trae getOpenItems (la
  // cuota mas vieja primero, y dentro de ella los renglones por prioridad).
  const invoices = new Map<
    string,
    { number: string; dueDate: Date; items: OpenItem[] }
  >();
  for (const item of openItems) {
    const group = invoices.get(item.invoiceId);
    if (group) group.items.push(item);
    else
      invoices.set(item.invoiceId, {
        number: item.invoiceNumber,
        dueDate: item.dueDate,
        items: [item],
      });
  }

  const totalOriginal = sumBy(openItems, (i) => i.amountCents);
  const totalPaid = sumBy(openItems, (i) => i.paidCents);
  const totalBalance = sumBy(openItems, (i) => i.balanceCents);
  const totalPunitive = sumBy(
    openItems.filter((i) => i.kind === "PUNITIVE"),
    (i) => i.balanceCents,
  );

  const tenant = lease.parties[0]?.contact ?? null;

  return (
    <>
      <PrintBar
        backHref={
          isStaffRole(session.role)
            ? `/contratos/${lease.id}`
            : "/portal/inquilino"
        }
        backLabel={
          isStaffRole(session.role) ? "Volver al sistema" : "Volver a mi cuenta"
        }
      />

      <article className="sheet">
        <DocumentHeader
          org={lease.org}
          title="Estado de cuenta"
          number={lease.number}
          date={formatDateLong(now)}
          subtitle={
            openItems.length === 0
              ? "Sin deuda a la fecha"
              : `${invoices.size} cuota(s) pendiente(s)`
          }
        />

        <div className="mb-8 grid grid-cols-2 gap-8">
          <DocumentBlock label="Inquilino">
            <p className="font-medium">{tenant?.displayName ?? "—"}</p>
            {tenant?.docNumber ? (
              <p className="tnum text-xs" style={{ color: "var(--ink-soft)" }}>
                {tenant.docType} {tenant.docNumber}
              </p>
            ) : null}
          </DocumentBlock>

          <DocumentBlock label="Inmueble">
            <p className="font-medium">
              {lease.unit.property.name} — {lease.unit.label}
            </p>
            <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
              {lease.unit.property.addressLine} {lease.unit.property.addressNumber ?? ""}
              {lease.unit.property.neighborhood
                ? `, ${lease.unit.property.neighborhood}`
                : ""}
            </p>
          </DocumentBlock>
        </div>

        {openItems.length === 0 ? (
          <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
            Este contrato no tiene cuotas pendientes de cobro a la fecha.
          </p>
        ) : (
          [...invoices.values()].map((inv) => {
            const overdue = startOfDayUTC(inv.dueDate) < now;
            const subtotal = sumBy(inv.items, (i) => i.balanceCents);
            return (
              <section key={inv.number} className="avoid-break mb-6">
                <h2
                  className="mb-2 text-[10px] font-semibold tracking-widest uppercase"
                  style={{ color: overdue ? "#b91c1c" : "var(--ink-faint)" }}
                >
                  Cuota {inv.number} — vence {formatDate(inv.dueDate)}
                  {overdue ? " (vencida)" : ""}
                </h2>
                <DocumentTable
                  columns={[
                    { label: "Concepto" },
                    { label: "Importe", align: "right" },
                    { label: "Pagado", align: "right" },
                    { label: "Saldo", align: "right" },
                  ]}
                >
                  {inv.items.map((item, i) => (
                    <DocumentRow key={`${item.invoiceItemId ?? "punit"}-${i}`}>
                      <DocumentCell>{item.label}</DocumentCell>
                      <DocumentCell align="right" muted>
                        {formatMoney(item.amountCents)}
                      </DocumentCell>
                      <DocumentCell align="right" muted>
                        {formatMoney(item.paidCents)}
                      </DocumentCell>
                      <DocumentCell align="right">
                        {formatMoney(item.balanceCents)}
                      </DocumentCell>
                    </DocumentRow>
                  ))}
                  <DocumentRow emphasis>
                    <DocumentCell colSpan={3}>Saldo de la cuota</DocumentCell>
                    <DocumentCell align="right">
                      {formatMoney(subtotal)}
                    </DocumentCell>
                  </DocumentRow>
                </DocumentTable>
              </section>
            );
          })
        )}

        {openItems.length > 0 ? (
          <DocumentTotal
            label="Total adeudado a la fecha"
            value={formatMoney(totalBalance)}
            note={
              `${formatMoney(totalOriginal)} facturado y ${formatMoney(totalPaid)} pagado a cuenta` +
              (totalPunitive > 0
                ? `. Incluye ${formatMoney(totalPunitive)} de intereses punitorios.`
                : ".")
            }
          />
        ) : null}

        <DocumentFooter
          signatureLabel={lease.org.name}
          legend={
            "Este estado de cuenta refleja la deuda pendiente al momento de generarse. Los intereses punitorios " +
            "se recalculan a diario, asi que el saldo puede aumentar si la deuda sigue impaga. " +
            `Generado el ${formatDate(now)}.`
          }
        />
      </article>
    </>
  );
}
