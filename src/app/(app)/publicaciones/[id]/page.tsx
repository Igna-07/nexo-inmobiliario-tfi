import { appUrl } from "@/backend/utils/app-url";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Calendar,
  ImageOff,
  MessageSquare,
  Pencil,
  Printer,
} from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { getListing, matchLeadsForListing } from "@/backend/services/sales/listings";
import { getPriceSuggestion } from "@/backend/services/sales/pricing";
import { toE164Argentina } from "@/backend/integrations/whatsapp";
import { formatMoney, toCents, formatRate } from "@/shared/utils/money";
import { formatDate, daysBetween, today } from "@/shared/utils/dates";
import { listingDisplay, dueTone, leadDisplay } from "@/frontend/utils/display";
import { UNIT_KIND_LABELS, type UnitKind, type ListingStatus } from "@/shared/domain/enums";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  LinkButton,
  Money,
  PageHeader,
} from "@/frontend/components/ui";
import { StatusPanel, CopyLinkButton } from "./panels";

export const metadata: Metadata = { title: "Publicacion" };

export default async function PublicacionPage({
  params,
}: PageProps<"/publicaciones/[id]">) {
  const session = await requireStaff();
  const { id } = await params;

  const [listing, pricing, org] = await Promise.all([
    getListing(session.orgId, id),
    getPriceSuggestion(session.orgId, id),
    db.organization.findUnique({
      where: { id: session.orgId },
      select: { slug: true, name: true },
    }),
  ]);
  if (!listing || !org) notFound();

  const matches = await matchLeadsForListing(session.orgId, listing.id);

  const publicUrl = `${await appUrl()}/p/${org.slug}/${listing.code}`;

  const d = listingDisplay(listing.status);
  const photos = (listing.photoUrls ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const daysUntilAuth = listing.authorizationUntil
    ? daysBetween(today(), listing.authorizationUntil)
    : null;

  const unit = listing.unit;
  const property = unit.property;
  const zone = property.neighborhood ?? property.city;

  const shareText = (name: string) =>
    `Hola ${name}, te paso esta propiedad que puede interesarte: ${listing.title} - ${publicUrl}`;

  return (
    <>
      <Link
        href="/publicaciones"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Publicaciones
      </Link>

      <PageHeader
        title={listing.title}
        subtitle={`${listing.code} · ${property.name} ${unit.label} · ${zone}`}
        action={
          <div className="flex items-center gap-2">
            <Badge tone={d.tone}>{d.label}</Badge>
            <LinkButton href={`/autorizacion/${listing.id}`} variant="secondary">
              <Printer size={14} />
              Autorizacion
            </LinkButton>
            <LinkButton href={`/publicaciones/${listing.id}/editar`}>
              <Pencil size={14} />
              Editar
            </LinkButton>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            {photos.length > 0 ? (
              <div className="grid grid-cols-2 gap-1 p-1 sm:grid-cols-3">
                {photos.map((url, i) => (
                  // eslint-disable-next-line @next/next/no-img-element -- fotos externas, sin dominio fijo
                  <img
                    key={i}
                    src={url}
                    alt={`Foto ${i + 1} de ${listing.title}`}
                    className="aspect-square w-full rounded-lg object-cover"
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                title="Sin fotos cargadas"
                description="Agregá URLs de fotos al editar la publicacion."
                icon={<ImageOff size={28} />}
              />
            )}
          </Card>

          <Card>
            <CardHeader title="Caracteristicas" />
            <CardBody className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              <Item label="Tipo" value={UNIT_KIND_LABELS[unit.kind as UnitKind] ?? unit.kind} />
              <Item label="Ambientes" value={unit.rooms?.toString() ?? "—"} />
              <Item label="Dormitorios" value={unit.bedrooms?.toString() ?? "—"} />
              <Item label="Banos" value={unit.bathrooms?.toString() ?? "—"} />
              <Item label="m² totales" value={unit.areaTotalM2?.toString() ?? "—"} />
              <Item label="m² cubiertos" value={unit.areaCoveredM2?.toString() ?? "—"} />
              <Item label="Cochera" value={unit.hasGarage ? "Si" : "No"} />
              <Item label="Amenities" value={unit.amenities || "—"} />
            </CardBody>
          </Card>

          {listing.description ? (
            <Card>
              <CardHeader title="Descripcion" />
              <CardBody>
                <p className="text-sm whitespace-pre-wrap">{listing.description}</p>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title="Interesados compatibles"
              subtitle={`${matches.length} prospectos abiertos cruzan con esta publicacion`}
            />
            {matches.length === 0 ? (
              <EmptyState
                title="Todavia no hay cruces"
                description="Cuando se cargue un prospecto que busque algo compatible, aparece aca."
                icon={<Building2 size={26} />}
              />
            ) : (
              <CardBody className="space-y-3">
                {matches.map((lead) => {
                  const phone = toE164Argentina(lead.phone);
                  const ld = leadDisplay(lead.status);
                  return (
                    <div
                      key={lead.id}
                      className="flex flex-wrap items-center justify-between gap-3 border-b pb-3 last:border-0 last:pb-0"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <div>
                        <Link
                          href={`/prospectos/${lead.id}`}
                          className="text-[13px] font-medium hover:underline"
                        >
                          {lead.fullName}
                        </Link>
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {lead.email ?? lead.phone ?? "sin contacto"}
                          {lead.budgetCents !== null
                            ? ` · presupuesto ${formatMoney(lead.budgetCents, { hideDecimals: true })}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={ld.tone}>{ld.label}</Badge>
                        {phone ? (
                          <a
                            href={`https://wa.me/${phone}?text=${encodeURIComponent(shareText(lead.fullName))}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-white"
                            style={{ background: "var(--ok)" }}
                          >
                            <MessageSquare size={13} />
                            WhatsApp
                          </a>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </CardBody>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Consultas"
              subtitle={`${listing.leads.length} prospectos consultaron por este aviso`}
            />
            {listing.leads.length === 0 ? (
              <EmptyState title="Sin consultas registradas" icon={<MessageSquare size={26} />} />
            ) : (
              <CardBody className="space-y-2">
                {listing.leads.map((lead) => (
                  <div key={lead.id} className="flex items-center justify-between text-sm">
                    <Link href={`/prospectos/${lead.id}`} className="hover:underline">
                      {lead.fullName}
                    </Link>
                    <span className="tnum text-xs" style={{ color: "var(--text-subtle)" }}>
                      {formatDate(lead.createdAt)}
                    </span>
                  </div>
                ))}
              </CardBody>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Visitas"
              subtitle={`${listing.activities.length} registros`}
            />
            {listing.activities.length === 0 ? (
              <EmptyState title="Sin visitas registradas" icon={<Calendar size={26} />} />
            ) : (
              <CardBody className="space-y-2">
                {listing.activities.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-sm">
                    <span>
                      {a.subject}
                      {a.user ? ` · ${a.user.fullName}` : ""}
                    </span>
                    <span className="tnum text-xs" style={{ color: "var(--text-subtle)" }}>
                      {a.doneAt
                        ? `hecha el ${formatDate(a.doneAt)}`
                        : a.dueAt
                          ? `agendada ${formatDate(a.dueAt)}`
                          : formatDate(a.createdAt)}
                    </span>
                  </div>
                ))}
              </CardBody>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Precio" />
            <CardBody className="space-y-3">
              <div>
                <Money className="text-2xl font-semibold">
                  {formatMoney(toCents(listing.priceCents), {
                    hideDecimals: true,
                    currency: listing.currency,
                  })}
                </Money>
                {listing.expensesCents !== null ? (
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    + {formatMoney(toCents(listing.expensesCents), { hideDecimals: true })} de expensas
                  </p>
                ) : null}
              </div>
              {listing.commissionPct !== null ? (
                <Item label="Honorarios" value={formatRate(listing.commissionPct)} />
              ) : null}
            </CardBody>
          </Card>

          {pricing ? <PriceSuggestionCard pricing={pricing} /> : null}

          <Card>
            <CardHeader title="Estado" />
            <CardBody>
              <StatusPanel listingId={listing.id} status={listing.status as ListingStatus} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Autorizacion" />
            <CardBody className="space-y-3 text-sm">
              <Item
                label="Exclusiva"
                value={listing.exclusive ? "Si" : "No"}
              />
              <Item
                label="Vigente hasta"
                value={
                  listing.authorizationUntil ? (
                    <Money tone={daysUntilAuth !== null ? dueTone(daysUntilAuth) : undefined}>
                      {formatDate(listing.authorizationUntil)}
                    </Money>
                  ) : (
                    "sin vencimiento cargado"
                  )
                }
              />
              <Item label="Agente" value={listing.agent?.fullName ?? "sin asignar"} />
              <Item label="Publicada" value={listing.publishedAt ? formatDate(listing.publishedAt) : "no publicada"} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Link publico" subtitle="Para compartir por WhatsApp o portales" />
            <CardBody className="space-y-3">
              {listing.isPublic ? (
                <>
                  <p className="text-xs break-all" style={{ color: "var(--text-muted)" }}>
                    {publicUrl}
                  </p>
                  <CopyLinkButton url={publicUrl} />
                </>
              ) : (
                <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                  Esta publicacion no es publica. Activá &quot;Visible en la ficha
                  publica&quot; al editarla para generar el link.
                </p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span style={{ color: "var(--text-subtle)" }}>{label}</span>
      <span className="tnum font-medium">{value}</span>
    </div>
  );
}

const BASIS_LABELS = {
  BARRIO_Y_TIPO: "del mismo barrio y tipo",
  TIPO: "del mismo tipo, de otros barrios",
  TODO: "de toda la cartera",
} as const;

/**
 * Precio sugerido por comparables (ROADMAP 6.6): cuanto se pide por m2 en lo
 * parecido que tiene la inmobiliaria, y donde queda este aviso respecto de eso.
 */
function PriceSuggestionCard({
  pricing,
}: {
  pricing: NonNullable<Awaited<ReturnType<typeof getPriceSuggestion>>>;
}) {
  const fmt = (c: number) => formatMoney(c, { hideDecimals: true, currency: pricing.currency });
  const s = pricing.suggestion;
  if (!s) {
    return (
      <Card>
        <CardHeader title="Precio sugerido" />
        <CardBody>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            {pricing.areaM2 > 0
              ? "Todavia no hay al menos tres comparables en la misma operacion y moneda."
              : "Cargale la superficie a la unidad para poder comparar."}
          </p>
        </CardBody>
      </Card>
    );
  }
  const diff = (pricing.currentCents - s.suggestedCents) / s.suggestedCents;
  const tone = Math.abs(diff) <= 0.1 ? "var(--ok)" : "var(--warn)";
  return (
    <Card>
      <CardHeader title="Precio sugerido" subtitle={`Con ${s.used.length} comparables ${BASIS_LABELS[s.basis]}`} />
      <CardBody className="space-y-3">
        <div>
          <Money className="text-xl font-semibold">{fmt(s.suggestedCents)}</Money>
          <p className="tnum text-xs" style={{ color: "var(--text-muted)" }}>
            Rango habitual {fmt(s.lowCents)} a {fmt(s.highCents)} · {fmt(s.pricePerM2Cents)} por m2
          </p>
        </div>
        <p className="text-xs font-medium" style={{ color: tone }}>
          {Math.abs(diff) < 0.005
            ? "El precio publicado esta en la mediana."
            : `El precio publicado esta ${Math.round(Math.abs(diff) * 100)}% ${diff > 0 ? "por encima" : "por debajo"} de la mediana.`}
        </p>
        <details className="text-xs">
          <summary className="cursor-pointer" style={{ color: "var(--text-muted)" }}>
            Ver comparables
          </summary>
          <ul className="mt-2 space-y-1">
            {s.used.map((c) => (
              <li key={c.label} className="tnum flex justify-between gap-2">
                <span>
                  {c.label} · {c.areaM2} m2{c.source === "LEASE" ? " · contrato vigente" : ""}
                </span>
                <span>{fmt(c.priceCents)}</span>
              </li>
            ))}
          </ul>
        </details>
      </CardBody>
    </Card>
  );
}
