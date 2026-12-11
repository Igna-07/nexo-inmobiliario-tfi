import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageRole } from "@/backend/auth/auth";
import { STAFF_ROLES } from "@/shared/domain/enums";
import { db } from "@/backend/database/db";
import { formatMoney, formatRate, toCents } from "@/shared/utils/money";
import { formatDate, formatDateLong, monthsBetween } from "@/shared/utils/dates";
import { CURRENT_OWNERSHIP } from "@/backend/services/properties/ownership";
import {
  ADJUSTMENT_FREQUENCY_LABELS,
  GUARANTEE_KIND_LABELS,
  INDEX_KIND_LABELS,
  type GuaranteeKind,
  type IndexKind,
} from "@/shared/domain/enums";
import { DocumentBlock, DocumentFooter, DocumentHeader, PrintBar } from "@/frontend/components/print/print";

export const metadata: Metadata = { title: "Contrato de locacion" };

/**
 * Contrato de locacion generado a partir del contrato cargado (ROADMAP 5.6).
 *
 * Cada clausula variable (plazo, precio, ajuste, mora, deposito, garantia,
 * gastos) sale de los mismos campos con los que el sistema factura y ajusta:
 * lo que se firma y lo que se cobra no pueden diferir. El texto fijo es un
 * modelo general; desde el DNU 70/2023 plazo, moneda y ajuste son de libre
 * pacto, y cada inmobiliaria tiene que validarlo con su asesor legal.
 */
export default async function ContratoPage({ params }: PageProps<"/contrato/[leaseId]">) {
  const session = await requirePageRole(...STAFF_ROLES);
  const { leaseId } = await params;

  const lease = await db.lease.findFirst({
    where: { id: leaseId, orgId: session.orgId },
    include: {
      org: true,
      unit: {
        include: {
          property: true,
          ownerships: { where: CURRENT_OWNERSHIP, include: { owner: true } },
        },
      },
      parties: { include: { contact: true }, orderBy: { isPrimary: "desc" } },
      recurringCharges: true,
    },
  });
  if (!lease) notFound();

  const owners = lease.unit.ownerships.map((o) => o.owner);
  const tenants = lease.parties.filter((p) => p.role === "TENANT").map((p) => p.contact);
  const guarantors = lease.parties.filter((p) => p.role === "GUARANTOR").map((p) => p.contact);
  const money = (c: bigint | number) => formatMoney(toCents(c), { currency: lease.currency });
  const p = lease.unit.property;
  const address = `${p.addressLine} ${p.addressNumber ?? ""}, unidad ${lease.unit.label}${p.neighborhood ? `, ${p.neighborhood}` : ""}, ${p.city}`;
  const months = monthsBetween(lease.startDate, lease.endDate);
  const residential = ["APARTMENT", "HOUSE"].includes(lease.unit.kind);
  const index = lease.adjustmentIndex as IndexKind;
  const tenantCharges = lease.recurringCharges.filter((c) => c.payableTo !== "OWNER");

  const person = (c: { displayName: string; docType: string | null; docNumber: string | null }) =>
    `${c.displayName}${c.docNumber ? ` (${c.docType ?? "DNI"} ${c.docNumber})` : ""}`;
  const list = (items: string[]) => (items.length > 0 ? items.join(", ") : "—");

  let n = 0;
  const clause = (title: string) => `${++n}. ${title}.`;

  return (
    <>
      <PrintBar backHref={`/contratos/${lease.id}`} backLabel="Volver al contrato" />

      <article className="sheet">
        <DocumentHeader
          org={lease.org}
          title="Contrato de locacion"
          number={lease.number}
          date={formatDateLong(lease.startDate)}
          subtitle={residential ? "Destino vivienda" : "Destino comercial"}
        />

        <div className="mb-6 grid grid-cols-2 gap-8">
          <DocumentBlock label={owners.length > 1 ? "Locadores" : "Locador"}>
            <p className="text-sm">{list(owners.map(person))}</p>
          </DocumentBlock>
          <DocumentBlock label={tenants.length > 1 ? "Locatarios" : "Locatario"}>
            <p className="text-sm">{list(tenants.map(person))}</p>
          </DocumentBlock>
        </div>

        <div className="space-y-3 text-sm leading-relaxed">
          <p>
            <strong>{clause("Objeto")}</strong> La parte locadora da en locacion a la
            parte locataria el inmueble ubicado en {address}, que esta declara conocer y
            recibir en buen estado de conservacion.
          </p>
          <p>
            <strong>{clause("Destino")}</strong> El inmueble se destinara exclusivamente
            a {residential ? "vivienda de la parte locataria y su grupo familiar" : "la actividad comercial de la parte locataria"}
            , sin poder cambiar su destino ni cederlo o sublocarlo sin
            conformidad escrita de la parte locadora.
          </p>
          <p>
            <strong>{clause("Plazo")}</strong> El plazo es de {months} meses, desde el{" "}
            {formatDate(lease.startDate)} hasta el {formatDate(lease.endDate)}, fecha en
            que la parte locataria restituira el inmueble libre de ocupantes.
          </p>
          <p>
            <strong>{clause("Precio")}</strong> El alquiler inicial es de{" "}
            <strong>{money(lease.baseRentCents)}</strong> mensuales, pagaderos por mes
            adelantado del 1 al {lease.dueDay} de cada mes en el domicilio de{" "}
            {lease.org.name} o por los medios de pago que esta indique.
          </p>
          <p>
            <strong>{clause("Actualizacion")}</strong>{" "}
            {index === "NONE" ? (
              <>El precio no se actualizara durante la vigencia del contrato.</>
            ) : index === "FIXED_PCT" ? (
              <>
                El precio se incrementara un{" "}
                {formatRate(lease.adjustmentFixedPct ?? 0)} en forma{" "}
                {(ADJUSTMENT_FREQUENCY_LABELS[String(lease.adjustmentMonths)] ?? `cada ${lease.adjustmentMonths} meses`).toLowerCase()}.
              </>
            ) : (
              <>
                El precio se actualizara en forma{" "}
                {(ADJUSTMENT_FREQUENCY_LABELS[String(lease.adjustmentMonths)] ?? `cada ${lease.adjustmentMonths} meses`).toLowerCase()}{" "}
                segun la variacion del {INDEX_KIND_LABELS[index]}, tomando el valor
                publicado a la fecha de cada ajuste respecto del de la fecha del ajuste
                anterior (o del inicio, para el primero).
              </>
            )}
          </p>
          <p>
            <strong>{clause("Mora")}</strong> La mora es automatica.
            {lease.graceDays > 0 ? ` Vencidos ${lease.graceDays} dias de gracia, el` : " El"}{" "}
            pago fuera de termino devengara un interes punitorio del{" "}
            {formatRate(lease.punitiveRate, 2)} diario sobre lo adeudado.
          </p>
          <p>
            <strong>{clause("Gastos y servicios")}</strong> Son a cargo de la parte
            locataria{" "}
            {tenantCharges.length > 0
              ? `los siguientes conceptos, que se facturan junto con el alquiler: ${tenantCharges.map((c) => c.label.toLowerCase()).join(", ")}; y `
              : ""}
            los consumos de servicios del inmueble. Las expensas extraordinarias son a
            cargo de la parte locadora.
          </p>
          <p>
            <strong>{clause("Deposito en garantia")}</strong>{" "}
            {toCents(lease.depositCents) > 0 ? (
              <>
                La parte locataria entrega en este acto{" "}
                <strong>{money(lease.depositCents)}</strong> en garantia, que se
                devolvera al restituirse el inmueble, deducidas las sumas que se
                adeuden.
              </>
            ) : (
              <>No se pacta deposito en garantia.</>
            )}
          </p>
          <p>
            <strong>{clause("Garantia")}</strong>{" "}
            {lease.guaranteeKind
              ? `${GUARANTEE_KIND_LABELS[lease.guaranteeKind as GuaranteeKind] ?? lease.guaranteeKind}.`
              : "Sin garantia adicional."}{" "}
            {guarantors.length > 0
              ? `Se constituye${guarantors.length > 1 ? "n" : ""} en fiador${guarantors.length > 1 ? "es" : ""} solidario${guarantors.length > 1 ? "s" : ""}, liso${guarantors.length > 1 ? "s" : ""} y llano${guarantors.length > 1 ? "s" : ""} pagador${guarantors.length > 1 ? "es" : ""}: ${list(guarantors.map(person))}.`
              : ""}
            {lease.guaranteeNotes ? ` ${lease.guaranteeNotes}` : ""}
          </p>
          <p>
            <strong>{clause("Resolucion anticipada")}</strong> La parte locataria podra
            resolver anticipadamente el contrato conforme el articulo 1221 del Codigo
            Civil y Comercial, notificando en forma fehaciente con treinta (30) dias de
            anticipacion.
          </p>
          <p>
            <strong>{clause("Administracion")}</strong> {lease.org.name} actua como
            administradora por cuenta de la parte locadora: percibe los alquileres,
            emite los recibos y atiende los reclamos de mantenimiento.
          </p>
          <p>
            <strong>{clause("Domicilios y jurisdiccion")}</strong> Las partes constituyen
            domicilio en los indicados en este contrato, donde seran validas las
            notificaciones, y se someten a los tribunales ordinarios con jurisdiccion en{" "}
            {p.city}.
          </p>
          {lease.notes ? (
            <p>
              <strong>{clause("Clausulas particulares")}</strong> {lease.notes}
            </p>
          ) : null}
        </div>

        <div className="mt-14 grid grid-cols-2 gap-x-12 gap-y-10">
          {[
            ...owners.map((o) => ({ who: "Locador", name: o.displayName })),
            ...tenants.map((t) => ({ who: "Locatario", name: t.displayName })),
            ...guarantors.map((g) => ({ who: "Garante", name: g.displayName })),
          ].map((s, i) => (
            <div key={i} className="avoid-break text-center">
              <div className="mb-2 border-t" style={{ borderColor: "var(--rule-strong)" }} />
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                {s.who} — {s.name}
              </p>
            </div>
          ))}
        </div>

        <DocumentFooter
          signatureLabel={`Por ${lease.org.name}`}
          legend="Modelo orientativo generado por el sistema con los datos del contrato. Las clausulas deben ser revisadas por el asesor legal de la inmobiliaria antes de su uso."
        />
      </article>
    </>
  );
}
