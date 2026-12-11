import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, MapPin } from "lucide-react";
import { getPublicOrg, listPublicActiveListings } from "@/backend/services/sales/listings";
import { toE164Argentina } from "@/backend/integrations/whatsapp";
import { ListingCard, SiteFooter, SiteHeader, WhatsAppFab, firstPhoto } from "./site-parts";
import "../site.css";

/**
 * Sitio publico de la inmobiliaria (ROADMAP 5.2): el catalogo de todo lo que
 * tiene publicado, sin sesion. Sale de los mismos avisos que el feed de
 * portales; el sitio muestra ademas los reservados, marcados como tales.
 *
 * Mismas reglas que la ficha: sin direccion exacta ni datos internos.
 */

const FILTERS = [
  { key: "", label: "Todo" },
  { key: "venta", label: "Venta", op: "SALE" },
  { key: "alquiler", label: "Alquiler", op: "RENT" },
] as const;

const PHRASES = ["tu próximo hogar", "la casa con patio", "tu primera inversión", "el depto cerca del subte"];

export async function generateMetadata({ params }: PageProps<"/p/[orgSlug]">): Promise<Metadata> {
  const { orgSlug } = await params;
  const org = await getPublicOrg(orgSlug);
  if (!org) return { title: "Inmobiliaria no encontrada" };
  return {
    title: `Propiedades de ${org.name}`,
    description: `Propiedades en venta y alquiler publicadas por ${org.name}.`,
  };
}

export default async function PublicCatalogPage({ params, searchParams }: PageProps<"/p/[orgSlug]">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const org = await getPublicOrg(orgSlug);
  if (!org) notFound();

  const all = await listPublicActiveListings(orgSlug, { includeReserved: true });
  const filterKey = typeof sp.op === "string" ? sp.op : "";
  const filter = FILTERS.find((f) => f.key === filterKey) ?? FILTERS[0];
  const barrio = typeof sp.barrio === "string" ? sp.barrio : "";
  const zoneOf = (l: (typeof all)[number]) => l.unit.property.neighborhood ?? l.unit.property.city;

  const listings = all
    .filter((l) => !("op" in filter) || l.operation === filter.op)
    .filter((l) => !barrio || zoneOf(l) === barrio);
  const phone = toE164Argentina(org.phone);

  const withPhoto = all.filter((l) => firstPhoto(l.photoUrls));
  const featured = withPhoto.filter((l) => l.status === "ACTIVE").slice(0, 10);
  const collage = withPhoto.slice(0, 3).map((l) => ({ src: firstPhoto(l.photoUrls)!, alt: l.title }));

  const byZone = new Map<string, number>();
  for (const l of all) byZone.set(zoneOf(l), (byZone.get(zoneOf(l)) ?? 0) + 1);
  const zones = [...byZone.entries()].sort((a, b) => b[1] - a[1]);

  const stats = [
    { value: all.length, label: "propiedades publicadas" },
    { value: all.filter((l) => l.operation === "SALE").length, label: "en venta" },
    { value: all.filter((l) => l.operation === "RENT").length, label: "en alquiler" },
    { value: zones.length, label: "barrios" },
  ];

  const query = (op: string, z: string) => {
    const p = new URLSearchParams();
    if (op) p.set("op", op);
    if (z) p.set("barrio", z);
    const s = p.toString();
    return `/p/${orgSlug}${s ? `?${s}` : ""}#catalogo`;
  };

  return (
    <div className="rp-root">
      <SiteHeader orgSlug={orgSlug} orgName={org.name} phone={phone} />

      {/* Hero */}
      <section className="rp-hero">
        <span className="rp-blob a" aria-hidden />
        <span className="rp-blob b" aria-hidden />
        <span className="rp-blob c" aria-hidden />
        <div className="rp-wrap grid items-center gap-12 pt-14 pb-16 lg:grid-cols-[1.1fr_1fr] lg:pt-20">
          <div className="rp-rise">
            <p className="text-xs font-semibold tracking-[0.18em] uppercase" style={{ color: "var(--rp-muted)" }}>
              Venta · Alquiler · Administración
            </p>
            <h1 className="mt-4 font-serif text-[clamp(44px,7vw,84px)] leading-[1.02] font-normal tracking-tight">
              Encontrá
              <br />
              <span className="rp-ticker italic" aria-label={PHRASES[0]}>
                <span aria-hidden>
                  {[...PHRASES, PHRASES[0]].map((p, i) => (
                    <span key={i}>{p}</span>
                  ))}
                </span>
              </span>
            </h1>
            <p className="mt-6 max-w-md text-lg" style={{ color: "var(--rp-muted)" }}>
              {org.name} te acompaña desde la primera visita hasta la escritura o la firma del contrato.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href={`/p/${orgSlug}#catalogo`}
                className="rp-focus inline-flex h-12 items-center gap-2 rounded-full px-6 text-sm font-semibold text-white"
                style={{ background: "var(--rp-green)" }}
              >
                Ver propiedades
                <ArrowRight size={16} />
              </Link>
              {phone ? (
                <a
                  href={`https://wa.me/${phone}?text=${encodeURIComponent("Hola, quiero consultar por una propiedad.")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rp-focus inline-flex h-12 items-center rounded-full border px-6 text-sm font-semibold"
                  style={{ borderColor: "var(--rp-ink)" }}
                >
                  Hablar con un asesor
                </a>
              ) : null}
            </div>
            <dl className="mt-12 grid max-w-lg grid-cols-4 gap-4">
              {stats.map((s) => (
                <div key={s.label}>
                  <dt className="sr-only">{s.label}</dt>
                  <dd className="tnum font-serif text-4xl leading-none">{s.value}</dd>
                  <dd className="mt-1 text-[11px] leading-tight" style={{ color: "var(--rp-muted)" }}>
                    {s.label}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Collage que flota */}
          {collage.length > 0 ? (
            <div className="relative mx-auto hidden h-[520px] w-full max-w-[480px] lg:block" aria-hidden>
              {collage[0] ? (
                <div className="rp-float absolute top-0 right-0 w-[68%] overflow-hidden rounded-[28px] shadow-2xl" style={{ ["--rot" as string]: "3deg" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- fotos externas */}
                  <img src={collage[0].src} alt="" className="aspect-[4/5] w-full object-cover" />
                </div>
              ) : null}
              {collage[1] ? (
                <div className="rp-float slow absolute bottom-6 left-0 w-[56%] overflow-hidden rounded-[24px] border-[6px] shadow-2xl" style={{ borderColor: "var(--rp-paper)", ["--rot" as string]: "-4deg" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- fotos externas */}
                  <img src={collage[1].src} alt="" className="aspect-[4/3] w-full object-cover" />
                </div>
              ) : null}
              {collage[2] ? (
                <div className="rp-float slower absolute right-4 bottom-0 w-[38%] overflow-hidden rounded-[20px] border-[5px] shadow-xl" style={{ borderColor: "var(--rp-paper)", ["--rot" as string]: "5deg" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- fotos externas */}
                  <img src={collage[2].src} alt="" className="aspect-square w-full object-cover" />
                </div>
              ) : null}
              <svg viewBox="0 0 120 120" className="rp-spin absolute top-[42%] left-[6%] w-28" aria-hidden>
                <defs>
                  <path id="rp-circle" d="M60,60 m-44,0 a44,44 0 1,1 88,0 a44,44 0 1,1 -88,0" />
                </defs>
                <circle cx="60" cy="60" r="58" fill="var(--rp-amber)" />
                <text fontSize="10.5" fontWeight="700" letterSpacing="2.4" fill="#fff">
                  <textPath href="#rp-circle">VENTA · ALQUILER · ADMINISTRACIÓN ·</textPath>
                </text>
              </svg>
            </div>
          ) : null}
        </div>
      </section>

      {/* Cinta de barrios */}
      {zones.length > 0 ? (
        <div className="rp-marquee border-y py-4" style={{ borderColor: "var(--rp-line)", background: "var(--rp-paper)", ["--rp-speed" as string]: "45s" }}>
          <div className="rp-marquee-track" aria-hidden>
            {[0, 1].map((copy) => (
              <div key={copy} className="flex shrink-0 items-center">
                {[...zones, ...zones].map(([z], i) => (
                  <span key={`${copy}-${i}`} className="flex items-center font-serif text-2xl whitespace-nowrap italic">
                    <span className="px-6">{z}</span>
                    <span style={{ color: "var(--rp-amber)" }}>✦</span>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Destacadas en carrusel infinito */}
      {featured.length >= 3 ? (
        <section className="pt-20">
          <div className="rp-wrap mb-8 flex items-end justify-between gap-4">
            <h2 className="font-serif text-[clamp(32px,4vw,48px)] leading-tight font-normal tracking-tight">
              Recién <em>publicadas</em>
            </h2>
            <p className="hidden text-sm md:block" style={{ color: "var(--rp-muted)" }}>
              Pasá el mouse para frenar
            </p>
          </div>
          <div className="rp-marquee" style={{ ["--rp-speed" as string]: `${featured.length * 7}s` }}>
            <div className="rp-marquee-track gap-6 pr-6">
              {[...featured, ...featured].map((l, i) => (
                <div key={`${l.code}-${i}`} aria-hidden={i >= featured.length ? true : undefined}>
                  <ListingCard orgSlug={orgSlug} listing={l} compact />
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* Catalogo */}
      <section id="catalogo" className="rp-wrap scroll-mt-20 pt-20">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-serif text-[clamp(32px,4vw,48px)] leading-tight font-normal tracking-tight">
            {barrio ? (
              <>
                Propiedades en <em>{barrio}</em>
              </>
            ) : (
              <>
                Todas las <em>propiedades</em>
              </>
            )}
          </h2>
          <nav className="flex flex-wrap gap-2">
            {FILTERS.map((f) => {
              const active = f.key === filter.key;
              return (
                <Link
                  key={f.key}
                  href={query(f.key, barrio)}
                  className="rp-focus rounded-full px-4 py-2 text-sm font-medium transition-colors"
                  style={active ? { background: "var(--rp-ink)", color: "#fff" } : { background: "var(--rp-sand)", color: "var(--rp-ink)" }}
                >
                  {f.label}
                </Link>
              );
            })}
            {barrio ? (
              <Link href={query(filter.key, "")} className="rp-focus rounded-full px-4 py-2 text-sm font-medium" style={{ background: "var(--rp-amber-soft)" }}>
                {barrio} ✕
              </Link>
            ) : null}
          </nav>
        </div>

        {listings.length === 0 ? (
          <p className="rounded-2xl border py-16 text-center text-sm" style={{ borderColor: "var(--rp-line)", color: "var(--rp-muted)" }}>
            No hay propiedades publicadas con ese filtro por ahora.
          </p>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {listings.map((l, i) => (
              <ListingCard key={l.code} orgSlug={orgSlug} listing={l} delayMs={Math.min(i, 8) * 70} />
            ))}
          </div>
        )}
      </section>

      {/* Barrios */}
      {zones.length > 1 ? (
        <section id="barrios" className="rp-wrap scroll-mt-20 pt-24">
          <h2 className="mb-8 font-serif text-[clamp(32px,4vw,48px)] leading-tight font-normal tracking-tight">
            Por <em>barrio</em>
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {zones.map(([z, count]) => (
              <Link
                key={z}
                href={query(filter.key, z)}
                className="rp-card rp-focus flex items-center justify-between gap-3 px-5 py-4"
              >
                <span className="flex items-center gap-2 font-serif text-xl">
                  <MapPin size={16} style={{ color: "var(--rp-amber)" }} />
                  {z}
                </span>
                <span className="tnum text-sm" style={{ color: "var(--rp-muted)" }}>
                  {count}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Llamado a propietarios */}
      <section className="rp-wrap pt-24">
        <div className="rp-cta">
          <div className="grid items-center gap-6 rounded-[26px] px-8 py-10 md:grid-cols-[1fr_auto]" style={{ background: "var(--rp-paper)" }}>
            <div>
              <h2 className="font-serif text-[clamp(28px,3.5vw,42px)] leading-tight font-normal tracking-tight">
                ¿Tenés una propiedad para <em>vender o alquilar</em>?
              </h2>
              <p className="mt-2" style={{ color: "var(--rp-muted)" }}>
                La publicamos, la mostramos y, si es un alquiler, nos ocupamos de cobrar y rendirte todos los meses.
              </p>
            </div>
            {phone ? (
              <a
                href={`https://wa.me/${phone}?text=${encodeURIComponent("Hola, quiero publicar mi propiedad.")}`}
                target="_blank"
                rel="noreferrer"
                className="rp-focus inline-flex h-12 items-center gap-2 justify-self-start rounded-full px-6 text-sm font-semibold text-white"
                style={{ background: "var(--rp-green)" }}
              >
                Quiero publicar
                <ArrowRight size={16} />
              </a>
            ) : null}
          </div>
        </div>
      </section>

      <SiteFooter orgName={org.name} phone={phone} email={org.email} />
      <WhatsAppFab phone={phone} text="Hola, quiero consultar por una propiedad." />
    </div>
  );
}
