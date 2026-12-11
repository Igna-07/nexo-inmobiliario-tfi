import Link from "next/link";
import { Bath, BedDouble, Car, ImageOff, MessageSquare, Ruler } from "lucide-react";
import { formatMoney } from "@/shared/utils/money";
import { LISTING_OPERATION_LABELS, type ListingOperation } from "@/shared/domain/enums";
import type { listPublicActiveListings } from "@/backend/services/sales/listings";

/** Piezas del sitio publico compartidas por el catalogo y la ficha. */

export type SiteListing = Awaited<ReturnType<typeof listPublicActiveListings>>[number];

export function firstPhoto(photoUrls: string | null): string | null {
  return photoUrls?.split("\n").map((l) => l.trim()).find(Boolean) ?? null;
}

export function SiteHeader({
  orgSlug,
  orgName,
  phone,
}: {
  orgSlug: string;
  orgName: string;
  phone: string | null;
}) {
  return (
    <header className="rp-header">
      <div className="rp-wrap flex h-16 items-center justify-between gap-4">
        <Link href={`/p/${orgSlug}`} className="rp-focus font-serif text-2xl leading-none tracking-tight italic">
          {orgName}
        </Link>
        <nav className="rp-nav hidden items-center gap-7 text-sm font-medium md:flex">
          <Link href={`/p/${orgSlug}#catalogo`}>Propiedades</Link>
          <Link href={`/p/${orgSlug}?op=venta#catalogo`}>Venta</Link>
          <Link href={`/p/${orgSlug}?op=alquiler#catalogo`}>Alquiler</Link>
          <Link href={`/p/${orgSlug}#barrios`}>Barrios</Link>
        </nav>
        {phone ? (
          <a
            href={`https://wa.me/${phone}`}
            target="_blank"
            rel="noreferrer"
            className="rp-focus inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold text-white"
            style={{ background: "var(--rp-green)" }}
          >
            <MessageSquare size={16} />
            Escribinos
          </a>
        ) : null}
      </div>
    </header>
  );
}

export function ListingCard({
  orgSlug,
  listing,
  compact,
  delayMs = 0,
}: {
  orgSlug: string;
  listing: SiteListing;
  compact?: boolean;
  delayMs?: number;
}) {
  const photo = firstPhoto(listing.photoUrls);
  const zone = listing.unit.property.neighborhood ?? listing.unit.property.city;
  const specs = [
    listing.unit.bedrooms ? { icon: <BedDouble size={14} />, text: `${listing.unit.bedrooms} dorm.` } : null,
    listing.unit.bathrooms ? { icon: <Bath size={14} />, text: `${listing.unit.bathrooms} baño${listing.unit.bathrooms > 1 ? "s" : ""}` } : null,
    listing.unit.areaTotalM2 ? { icon: <Ruler size={14} />, text: `${listing.unit.areaTotalM2} m²` } : null,
    listing.unit.hasGarage ? { icon: <Car size={14} />, text: "Cochera" } : null,
  ].filter((s): s is { icon: React.ReactElement; text: string } => s !== null);

  return (
    <Link
      href={`/p/${orgSlug}/${listing.code}`}
      className={`rp-card rp-focus ${compact ? "w-[300px] shrink-0" : "rp-rise"}`}
      style={compact ? undefined : { animationDelay: `${delayMs}ms` }}
    >
      <div className={`rp-photo ${compact ? "aspect-[4/3]" : "aspect-[5/4]"}`}>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- fotos externas o subidas
          <img src={photo} alt={listing.title} loading="lazy" />
        ) : (
          <div className="flex h-full items-center justify-center text-[var(--rp-muted)]">
            <ImageOff size={28} />
          </div>
        )}
        <span className="rp-badge op">{LISTING_OPERATION_LABELS[listing.operation as ListingOperation]}</span>
        {listing.status === "RESERVED" ? <span className="rp-badge reserved">Reservada</span> : null}
      </div>
      <div className="p-5">
        <p className="text-xs font-semibold tracking-[0.14em] uppercase" style={{ color: "var(--rp-muted)" }}>
          {zone}
        </p>
        <p className="mt-1 line-clamp-2 font-serif text-[21px] leading-snug">{listing.title}</p>
        <p className="tnum mt-3 font-serif text-[26px] leading-none" style={{ color: "var(--rp-green)" }}>
          {formatMoney(listing.priceCents, { hideDecimals: true, currency: listing.currency })}
          {listing.operation === "RENT" ? (
            <span className="ml-1 font-sans text-xs" style={{ color: "var(--rp-muted)" }}>
              / mes
            </span>
          ) : null}
        </p>
        {specs.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs" style={{ color: "var(--rp-muted)" }}>
            {specs.map((s) => (
              <span key={s.text} className="inline-flex items-center gap-1.5">
                {s.icon}
                {s.text}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </Link>
  );
}

export function WhatsAppFab({ phone, text }: { phone: string | null; text?: string }) {
  if (!phone) return null;
  const href = `https://wa.me/${phone}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="rp-wa rp-focus" aria-label="Escribinos por WhatsApp">
      <MessageSquare size={24} />
    </a>
  );
}

export function SiteFooter({
  orgName,
  phone,
  email,
}: {
  orgName: string;
  phone: string | null;
  email: string | null;
}) {
  return (
    <footer className="mt-24 border-t" style={{ borderColor: "var(--rp-line)", background: "var(--rp-paper)" }}>
      <div className="rp-wrap flex flex-wrap items-end justify-between gap-6 py-10">
        <div>
          <p className="font-serif text-3xl italic">{orgName}</p>
          <p className="mt-1 text-sm" style={{ color: "var(--rp-muted)" }}>
            Venta, alquiler y administración de propiedades.
          </p>
        </div>
        <div className="text-sm" style={{ color: "var(--rp-muted)" }}>
          {phone ? <p>WhatsApp +{phone}</p> : null}
          {email ? <p>{email}</p> : null}
        </div>
      </div>
    </footer>
  );
}
