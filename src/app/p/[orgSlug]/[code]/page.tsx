import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Bath, BedDouble, Car, DoorOpen, Home, Ruler } from "lucide-react";
import { InquiryForm } from "../inquiry-form";
import { getPublicListing, getPublicOrg, listPublicActiveListings } from "@/backend/services/sales/listings";
import { toE164Argentina } from "@/backend/integrations/whatsapp";
import { formatMoney } from "@/shared/utils/money";
import {
  LISTING_OPERATION_LABELS,
  UNIT_KIND_LABELS,
  type ListingOperation,
  type UnitKind,
} from "@/shared/domain/enums";
import { ListingCard, SiteFooter, SiteHeader, WhatsAppFab } from "../site-parts";
import { Slideshow } from "./slideshow";
import "../../site.css";

/**
 * Ficha publica de una publicacion, sin sesion.
 *
 * Vive fuera del grupo (app) a proposito: ese grupo exige sesion de staff en
 * su layout, y esta pagina la tiene que poder abrir cualquiera con el link.
 * `code` es unico por organizacion (no global), por eso la URL lleva el slug
 * de la inmobiliaria ademas del codigo del aviso.
 *
 * NUNCA se muestra: direccion exacta, nombre del propietario, ni datos
 * internos como honorarios. `getPublicListing` ya los deja afuera del select,
 * asi que ni siquiera estan disponibles para pintarlos por error.
 */

export async function generateMetadata({ params }: PageProps<"/p/[orgSlug]/[code]">): Promise<Metadata> {
  const { orgSlug, code } = await params;
  const listing = await getPublicListing(orgSlug, code);
  if (!listing) return { title: "Publicacion no encontrada" };

  const zone = listing.unit.property.neighborhood ?? listing.unit.property.city;
  const price = formatMoney(listing.priceCents, { hideDecimals: true, currency: listing.currency });

  return {
    title: listing.title,
    description: `${LISTING_OPERATION_LABELS[listing.operation as ListingOperation]} en ${zone} · ${price}`,
    openGraph: {
      title: listing.title,
      description: listing.description ?? undefined,
      images: listing.photoUrls?.split("\n").filter(Boolean).slice(0, 1),
    },
  };
}

export default async function PublicListingPage({ params }: PageProps<"/p/[orgSlug]/[code]">) {
  const { orgSlug, code } = await params;
  const [listing, org] = await Promise.all([getPublicListing(orgSlug, code), getPublicOrg(orgSlug)]);
  if (!listing || !org) notFound();

  const zone = listing.unit.property.neighborhood ?? listing.unit.property.city;
  const photos = (listing.photoUrls ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const phone = toE164Argentina(listing.org.phone);
  const reserved = listing.status === "RESERVED";

  // Otras de la misma operacion, para seguir mirando.
  const others = (await listPublicActiveListings(orgSlug))
    .filter((l) => l.code !== listing.code && l.operation === listing.operation)
    .slice(0, 3);

  const features = [
    { icon: <Home size={18} />, label: "Tipo", value: UNIT_KIND_LABELS[listing.unit.kind as UnitKind] ?? listing.unit.kind },
    listing.unit.rooms ? { icon: <DoorOpen size={18} />, label: "Ambientes", value: String(listing.unit.rooms) } : null,
    listing.unit.bedrooms !== null ? { icon: <BedDouble size={18} />, label: "Dormitorios", value: String(listing.unit.bedrooms) } : null,
    listing.unit.bathrooms ? { icon: <Bath size={18} />, label: "Baños", value: String(listing.unit.bathrooms) } : null,
    listing.unit.areaTotalM2 ? { icon: <Ruler size={18} />, label: "Superficie", value: `${listing.unit.areaTotalM2} m²` } : null,
    listing.unit.hasGarage ? { icon: <Car size={18} />, label: "Cochera", value: "Sí" } : null,
  ].filter((f): f is { icon: React.ReactElement; label: string; value: string } => f !== null);

  const amenities = (listing.unit.amenities ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  const whatsappText = `Hola, te escribo por "${listing.title}" (${listing.code}).`;

  return (
    <div className="rp-root">
      <SiteHeader orgSlug={orgSlug} orgName={org.name} phone={phone} />

      <main className="rp-wrap pt-8">
        <Link
          href={`/p/${orgSlug}#catalogo`}
          className="rp-focus mb-6 inline-flex items-center gap-1.5 text-sm font-medium"
          style={{ color: "var(--rp-muted)" }}
        >
          <ArrowLeft size={16} />
          Todas las propiedades
        </Link>

        <div className="grid gap-10 lg:grid-cols-[1.6fr_1fr]">
          <div className="rp-rise min-w-0">
            <Slideshow photos={photos} title={listing.title} />

            <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {features.map((f) => (
                <div key={f.label} className="rounded-2xl border px-4 py-3" style={{ borderColor: "var(--rp-line)", background: "var(--rp-paper)" }}>
                  <p className="flex items-center gap-2 text-xs" style={{ color: "var(--rp-muted)" }}>
                    <span style={{ color: "var(--rp-amber)" }}>{f.icon}</span>
                    {f.label}
                  </p>
                  <p className="mt-1 font-serif text-2xl">{f.value}</p>
                </div>
              ))}
            </div>

            {listing.description ? (
              <section className="mt-10">
                <h2 className="font-serif text-3xl font-normal">La propiedad</h2>
                <p className="mt-3 max-w-[65ch] text-[17px] leading-relaxed whitespace-pre-wrap" style={{ color: "#3a372f" }}>
                  {listing.description}
                </p>
              </section>
            ) : null}

            {amenities.length > 0 ? (
              <div className="mt-6 flex flex-wrap gap-2">
                {amenities.map((a) => (
                  <span key={a} className="rounded-full px-3 py-1.5 text-sm" style={{ background: "var(--rp-sand)" }}>
                    {a}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          {/* Tarjeta fija: precio y consulta a la vista mientras se baja. */}
          <aside className="rp-rise lg:sticky lg:top-24 lg:self-start" style={{ animationDelay: "120ms" }}>
            <div className="rounded-[28px] border p-7" style={{ borderColor: "var(--rp-line)", background: "var(--rp-paper)" }}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full px-3 py-1 text-[11px] font-bold tracking-[0.08em] uppercase" style={{ background: "var(--rp-sand)" }}>
                  {LISTING_OPERATION_LABELS[listing.operation as ListingOperation]}
                </span>
                <span className="text-xs font-semibold tracking-[0.14em] uppercase" style={{ color: "var(--rp-muted)" }}>
                  {zone}
                </span>
                {reserved ? <span className="rp-badge reserved static">Reservada</span> : null}
              </div>
              <h1 className="mt-4 font-serif text-[clamp(30px,3.4vw,40px)] leading-[1.08] font-normal tracking-tight text-balance">
                {listing.title}
              </h1>
              <p className="tnum mt-4 font-serif text-5xl leading-none" style={{ color: "var(--rp-green)" }}>
                {formatMoney(listing.priceCents, { hideDecimals: true, currency: listing.currency })}
                {listing.operation === "RENT" ? (
                  <span className="ml-1 font-sans text-sm" style={{ color: "var(--rp-muted)" }}>
                    / mes
                  </span>
                ) : null}
              </p>
              {listing.expensesCents !== null ? (
                <p className="mt-2 text-sm" style={{ color: "var(--rp-muted)" }}>
                  + {formatMoney(listing.expensesCents, { hideDecimals: true })} de expensas
                </p>
              ) : null}

              {reserved ? (
                <p className="mt-5 rounded-2xl px-4 py-3 text-sm" style={{ background: "var(--rp-amber-soft)" }}>
                  Esta propiedad ya tiene una reserva. Dejanos tus datos y te avisamos si se libera o te mostramos una parecida.
                </p>
              ) : null}

              <div className="mt-6 border-t pt-6" style={{ borderColor: "var(--rp-line)" }}>
                <h2 className="mb-3 font-serif text-2xl font-normal">Coordinar una visita</h2>
                <InquiryForm orgSlug={orgSlug} code={listing.code} />
              </div>
            </div>
            <p className="mt-3 px-2 text-xs" style={{ color: "var(--rp-muted)" }}>
              Publicado por {listing.org.name} · {listing.code}
            </p>
          </aside>
        </div>

        {others.length > 0 ? (
          <section className="pt-20">
            <h2 className="mb-8 font-serif text-[clamp(28px,3.5vw,40px)] font-normal tracking-tight">
              Otras que te pueden <em>interesar</em>
            </h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {others.map((l, i) => (
                <ListingCard key={l.code} orgSlug={orgSlug} listing={l} delayMs={i * 80} />
              ))}
            </div>
          </section>
        ) : null}
      </main>

      <SiteFooter orgName={org.name} phone={phone} email={org.email} />
      <WhatsAppFab phone={phone} text={whatsappText} />
    </div>
  );
}
