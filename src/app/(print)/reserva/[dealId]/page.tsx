import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageRole } from "@/backend/auth/auth";
import { STAFF_ROLES } from "@/shared/domain/enums";
import { db } from "@/backend/database/db";
import { formatMoney, toCents } from "@/shared/utils/money";
import { addDays, formatDate, formatDateLong } from "@/shared/utils/dates";
import { dealFees } from "@/backend/services/sales/deals";
import { LISTING_OPERATION_LABELS, type ListingOperation } from "@/shared/domain/enums";
import {
  DocumentBlock,
  DocumentFooter,
  DocumentHeader,
  DocumentTotal,
  PrintBar,
} from "@/frontend/components/print/print";

export const metadata: Metadata = { title: "Reserva" };

/**
 * Reserva y recibo de sena de una operacion (ROADMAP 5.6).
 *
 * Sale de los datos ya cargados: precio, sena, honorarios y partes. Es un
 * MODELO: el texto de las clausulas es el uso habitual en CABA y lo tiene que
 * revisar el asesor legal de cada inmobiliaria antes de usarlo. Por eso lo
 * dice el propio papel, abajo.
 */
export default async function ReservaPage({ params }: PageProps<"/reserva/[dealId]">) {
  const session = await requirePageRole(...STAFF_ROLES);
  const { dealId } = await params;

  const deal = await db.deal.findFirst({
    where: { id: dealId, orgId: session.orgId },
    include: {
      org: true,
      buyer: true,
      listing: { include: { unit: { include: { property: true } } } },
    },
  });
  if (!deal) notFound();

  const operation = deal.operation as ListingOperation;
  const price = toCents(deal.priceCents);
  const deposit = deal.depositCents !== null ? toCents(deal.depositCents) : 0;
  const fees = dealFees(price, deal.buyerCommissionPct, deal.sellerCommissionPct);
  const money = (c: number) => formatMoney(c, { currency: deal.currency });
  const p = deal.listing.unit.property;
  const reservedAt = deal.depositDate ?? deal.createdAt;
  // Plazo usual de aceptacion del propietario.
  const acceptBy = addDays(reservedAt, 5);

  return (
    <>
      <PrintBar backHref={`/operaciones/${deal.id}`} backLabel="Volver a la operacion" />

      <article className="sheet">
        <DocumentHeader
          org={deal.org}
          title={operation === "SALE" ? "Reserva de compra" : "Reserva de alquiler"}
          number={deal.number}
          date={formatDateLong(reservedAt)}
          subtitle={`Publicacion ${deal.listing.code}`}
        />

        <div className="mb-8 grid grid-cols-2 gap-8">
          <DocumentBlock label={operation === "SALE" ? "Oferente comprador" : "Oferente inquilino"}>
            <p className="font-medium">{deal.buyer.displayName}</p>
            {deal.buyer.docNumber ? (
              <p className="tnum text-xs" style={{ color: "var(--ink-soft)" }}>
                {deal.buyer.docType ?? "DNI"} {deal.buyer.docNumber}
              </p>
            ) : null}
            {deal.buyer.addressLine ? (
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                {deal.buyer.addressLine}
                {deal.buyer.city ? `, ${deal.buyer.city}` : ""}
              </p>
            ) : null}
          </DocumentBlock>
          <DocumentBlock label="Inmueble">
            <p className="font-medium">
              {p.addressLine} {p.addressNumber ?? ""} — {deal.listing.unit.label}
            </p>
            <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
              {[p.neighborhood, p.city].filter(Boolean).join(", ")}
            </p>
          </DocumentBlock>
        </div>

        <div className="space-y-3 text-sm leading-relaxed">
          <p>
            {deal.org.name} recibe de {deal.buyer.displayName} la suma de{" "}
            <strong>{money(deposit)}</strong> en concepto de reserva y a cuenta de
            precio, por la {LISTING_OPERATION_LABELS[operation].toLowerCase()} del
            inmueble arriba indicado, por un precio total de{" "}
            <strong>{money(price)}</strong>.
          </p>
          <p>
            La presente reserva se somete a la aceptacion del propietario, que
            debera expedirse hasta el <strong>{formatDate(acceptBy)}</strong>. Si
            no la acepta en ese plazo, la suma recibida se devolvera al oferente
            sin intereses ni actualizacion. Aceptada, la reserva se convierte en
            sena y rigen los efectos del articulo 1059 del Codigo Civil y
            Comercial.
          </p>
          {operation === "SALE" ? (
            <p>
              Las partes se comprometen a firmar el boleto de compraventa dentro
              de los treinta (30) dias corridos de aceptada la reserva, y la
              escritura traslativa de dominio ante el escribano que designe la
              parte compradora.
            </p>
          ) : (
            <p>
              Las partes se comprometen a firmar el contrato de locacion dentro
              de los diez (10) dias corridos de aceptada la reserva.
            </p>
          )}
          <p>
            Honorarios profesionales de la inmobiliaria: a cargo de la parte
            {operation === "SALE" ? " compradora" : " locataria"}{" "}
            {((deal.buyerCommissionPct ?? 0) * 100).toFixed(2)}% (
            {money(fees.buyerFeeCents)}) y de la parte
            {operation === "SALE" ? " vendedora" : " locadora"}{" "}
            {((deal.sellerCommissionPct ?? 0) * 100).toFixed(2)}% (
            {money(fees.sellerFeeCents)}), pagaderos al firmarse el{" "}
            {operation === "SALE" ? "boleto" : "contrato"}.
          </p>
        </div>

        <DocumentTotal
          label="Recibido en concepto de reserva"
          value={money(deposit)}
          note={`Saldo de precio: ${money(Math.max(price - deposit, 0))}`}
        />

        <div className="mt-12 grid grid-cols-2 gap-12">
          <div className="text-center">
            <div className="mb-2 border-t" style={{ borderColor: "var(--rule-strong)" }} />
            <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
              Oferente — {deal.buyer.displayName}
            </p>
          </div>
          <div className="text-center">
            <div className="mb-2 border-t" style={{ borderColor: "var(--rule-strong)" }} />
            <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
              Aceptacion del propietario
            </p>
          </div>
        </div>

        <DocumentFooter
          signatureLabel={`Por ${deal.org.name}`}
          legend="Modelo orientativo generado por el sistema. Las clausulas deben ser revisadas por el asesor legal de la inmobiliaria antes de su uso."
        />
      </article>
    </>
  );
}
