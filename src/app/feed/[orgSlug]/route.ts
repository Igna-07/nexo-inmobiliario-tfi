import { NextResponse } from "next/server";
import { listPublicActiveListings } from "@/backend/services/sales/listings";
import { LISTING_OPERATION_LABELS, UNIT_KIND_LABELS, type ListingOperation, type UnitKind } from "@/shared/domain/enums";

/**
 * Feed XML de publicaciones activas, para que un portal (Zonaprop, Argenprop,
 * MercadoLibre) las importe. (ROADMAP 5.1)
 *
 * Ruta fuera de (app): un portal externo no tiene sesion. Solo entran
 * publicaciones ACTIVE y publicas, las mismas que muestra la ficha publica.
 */

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function tag(name: string, value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return `<${name}/>`;
  return `<${name}>${escapeXml(String(value))}</${name}>`;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const listings = await listPublicActiveListings(orgSlug);

  const origin = new URL(request.url).origin;

  const items = listings
    .map((l) => {
      const photos = (l.photoUrls ?? "")
        .split("\n")
        .map((p) => p.trim())
        .filter(Boolean)
        // Los portales necesitan direcciones completas: las fotos subidas al
        // sistema se guardan como ruta relativa.
        .map((p) => (p.startsWith("/") ? `${origin}${p}` : p));
      const zone = l.unit.property.neighborhood ?? l.unit.property.city;

      return `  <property>
    ${tag("code", l.code)}
    ${tag("operation", LISTING_OPERATION_LABELS[l.operation as ListingOperation] ?? l.operation)}
    ${tag("type", UNIT_KIND_LABELS[l.unit.kind as UnitKind] ?? l.unit.kind)}
    ${tag("price", (l.priceCents / 100).toFixed(2))}
    ${tag("currency", l.currency)}
    ${tag("neighborhood", l.unit.property.neighborhood)}
    ${tag("city", l.unit.property.city)}
    ${tag("rooms", l.unit.rooms)}
    ${tag("bedrooms", l.unit.bedrooms)}
    ${tag("bathrooms", l.unit.bathrooms)}
    ${tag("area_total_m2", l.unit.areaTotalM2)}
    ${tag("title", l.title)}
    ${tag("description", l.description)}
    <photos>
${photos.map((p) => `      ${tag("photo", p)}`).join("\n")}
    </photos>
    ${tag("url", `${origin}/p/${orgSlug}/${l.code}`)}
    ${tag("zone", zone)}
  </property>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<properties count="${listings.length}">
${items}
</properties>`;

  return new NextResponse(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
