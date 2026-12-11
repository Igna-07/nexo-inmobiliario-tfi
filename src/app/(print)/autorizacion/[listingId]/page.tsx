import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageRole } from "@/backend/auth/auth";
import { STAFF_ROLES } from "@/shared/domain/enums";
import { db } from "@/backend/database/db";
import { formatMoney, toCents } from "@/shared/utils/money";
import { formatDate, formatDateLong, today } from "@/shared/utils/dates";
import { CURRENT_OWNERSHIP } from "@/backend/services/properties/ownership";
import { LISTING_OPERATION_LABELS, type ListingOperation } from "@/shared/domain/enums";
import { DocumentBlock, DocumentFooter, DocumentHeader, PrintBar } from "@/frontend/components/print/print";

export const metadata: Metadata = { title: "Autorizacion" };

/**
 * Autorizacion de venta o alquiler firmada por el propietario (ROADMAP 5.6).
 *
 * Es el papel que respalda la publicacion: precio, exclusividad, vigencia y
 * honorarios. Los titulares salen del reparto de titularidad VIGENTE, que es
 * quien puede autorizar hoy. Modelo orientativo, igual que la reserva.
 */
export default async function AutorizacionPage({
  params,
}: PageProps<"/autorizacion/[listingId]">) {
  const session = await requirePageRole(...STAFF_ROLES);
  const { listingId } = await params;

  const listing = await db.listing.findFirst({
    where: { id: listingId, orgId: session.orgId },
    include: {
      org: true,
      unit: {
        include: {
          property: true,
          ownerships: { where: CURRENT_OWNERSHIP, include: { owner: true } },
        },
      },
    },
  });
  if (!listing) notFound();

  const operation = listing.operation as ListingOperation;
  const verb = operation === "SALE" ? "vender" : "alquilar";
  const price = formatMoney(toCents(listing.priceCents), { currency: listing.currency });
  const p = listing.unit.property;
  const owners = listing.unit.ownerships;

  return (
    <>
      <PrintBar backHref={`/publicaciones/${listing.id}`} backLabel="Volver a la publicacion" />

      <article className="sheet">
        <DocumentHeader
          org={listing.org}
          title={`Autorizacion de ${operation === "SALE" ? "venta" : "alquiler"}`}
          number={listing.code}
          date={formatDateLong(listing.publishedAt ?? today())}
          subtitle={listing.exclusive ? "Con exclusividad" : "Sin exclusividad"}
        />

        <div className="mb-8 grid grid-cols-2 gap-8">
          <DocumentBlock label={owners.length > 1 ? "Propietarios" : "Propietario"}>
            {owners.length === 0 ? (
              <p className="text-sm" style={{ color: "#b91c1c" }}>
                La unidad no tiene titulares cargados.
              </p>
            ) : (
              owners.map((o) => (
                <div key={o.id} className="mb-1">
                  <p className="font-medium">
                    {o.owner.displayName}
                    {owners.length > 1 ? ` (${(o.share * 100).toFixed(2)}%)` : ""}
                  </p>
                  {o.owner.docNumber ? (
                    <p className="tnum text-xs" style={{ color: "var(--ink-soft)" }}>
                      {o.owner.docType ?? "DNI"} {o.owner.docNumber}
                    </p>
                  ) : null}
                </div>
              ))
            )}
          </DocumentBlock>
          <DocumentBlock label="Inmueble">
            <p className="font-medium">
              {p.addressLine} {p.addressNumber ?? ""} — {listing.unit.label}
            </p>
            <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
              {[p.neighborhood, p.city].filter(Boolean).join(", ")}
            </p>
            {listing.unit.cadastralId ? (
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                Partida {listing.unit.cadastralId}
              </p>
            ) : null}
          </DocumentBlock>
        </div>

        <div className="space-y-3 text-sm leading-relaxed">
          <p>
            {owners.length > 1 ? "Los propietarios autorizan" : "El propietario autoriza"} a{" "}
            {listing.org.name} a ofrecer para {LISTING_OPERATION_LABELS[operation].toLowerCase()}{" "}
            el inmueble arriba indicado, por un precio de <strong>{price}</strong>, y a
            publicarlo en su sitio, en portales inmobiliarios y en redes.
          </p>
          <p>
            {listing.exclusive ? (
              <>
                La autorizacion se otorga <strong>con exclusividad</strong>: durante su
                vigencia el propietario no podra {verb} el inmueble por si ni por
                intermedio de otra inmobiliaria.
              </>
            ) : (
              <>La autorizacion se otorga sin exclusividad.</>
            )}{" "}
            {listing.authorizationUntil ? (
              <>
                Rige hasta el <strong>{formatDate(listing.authorizationUntil)}</strong>.
              </>
            ) : (
              <>Rige hasta que cualquiera de las partes la revoque por escrito.</>
            )}
          </p>
          <p>
            Honorarios a cargo del propietario al concretarse la operacion:{" "}
            <strong>
              {listing.commissionPct !== null
                ? `${(listing.commissionPct * 100).toFixed(2)}% del precio`
                : "segun lo convenido"}
            </strong>
            , mas IVA si correspondiera.
          </p>
          <p>
            El propietario declara que el inmueble no tiene impedimentos para su{" "}
            {operation === "SALE" ? "venta" : "locacion"} y se compromete a facilitar
            las visitas coordinadas por la inmobiliaria.
          </p>
        </div>

        <div className="mt-16 grid grid-cols-2 gap-12">
          {(owners.length > 0 ? owners : [null]).map((o, i) => (
            <div key={o?.id ?? i} className="text-center">
              <div className="mb-2 border-t" style={{ borderColor: "var(--rule-strong)" }} />
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                {o ? o.owner.displayName : "Propietario"}
              </p>
            </div>
          ))}
        </div>

        <DocumentFooter
          signatureLabel={`Por ${listing.org.name}`}
          legend="Modelo orientativo generado por el sistema. Las clausulas deben ser revisadas por el asesor legal de la inmobiliaria antes de su uso."
        />
      </article>
    </>
  );
}
