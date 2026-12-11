import type { Metadata } from "next";
import Link from "next/link";
import { Globe, Plus, Search, Megaphone } from "lucide-react";
import { db } from "@/backend/database/db";
import { requireStaff } from "@/backend/auth/auth";
import { getListingStats, listListings } from "@/backend/services/sales/listings";
import { formatMoney } from "@/shared/utils/money";
import { formatDate, today, daysBetween } from "@/shared/utils/dates";
import { listingDisplay, dueTone } from "@/frontend/utils/display";
import {
  LISTING_OPERATIONS,
  LISTING_OPERATION_LABELS,
  LISTING_STATUSES,
  LISTING_STATUS_LABELS,
  type ListingOperation,
} from "@/shared/domain/enums";
import {
  Badge,
  Card,
  EmptyState,
  LinkButton,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
  cn,
} from "@/frontend/components/ui";

export const metadata: Metadata = { title: "Publicaciones" };

export default async function PublicacionesPage({
  searchParams,
}: PageProps<"/publicaciones">) {
  const session = await requireStaff();
  const org = await db.organization.findUnique({
    where: { id: session.orgId },
    select: { slug: true },
  });
  const params = await searchParams;

  const operation = typeof params.operacion === "string" ? params.operacion : "todas";
  const status = typeof params.estado === "string" ? params.estado : "todos";
  const search = typeof params.q === "string" ? params.q : "";

  const [listings, stats] = await Promise.all([
    listListings(session.orgId, { operation, status, search }),
    getListingStats(session.orgId),
  ]);

  const money = (c: number, currency: string) =>
    formatMoney(c, { hideDecimals: true, currency });
  const now = today();

  return (
    <>
      <PageHeader
        title="Publicaciones"
        subtitle="Captaciones en venta y alquiler"
        action={
          <div className="flex gap-2">
            {org ? (
              <LinkButton href={`/p/${org.slug}`} variant="secondary">
                <Globe size={15} />
                Ver sitio publico
              </LinkButton>
            ) : null}
            <LinkButton href="/publicaciones/nueva" variant="primary">
              <Plus size={15} />
              Nueva publicacion
            </LinkButton>
          </div>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="En venta" value={stats.forSale} tone="accent" />
        <Stat label="En alquiler" value={stats.forRent} tone="info" />
        <Stat label="Reservadas" value={stats.reserved} tone="warn" />
        <Stat
          label="Autorizaciones por vencer"
          value={stats.expiringSoon}
          hint="Vencidas o dentro de 15 dias"
          tone={stats.expiringSoon > 0 ? "danger" : "ok"}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1.5">
          {[{ key: "todas", label: "Todas" }, ...LISTING_OPERATIONS.map((o) => ({ key: o, label: LISTING_OPERATION_LABELS[o] }))].map(
            (f) => {
              const active = operation === f.key;
              return (
                <Link
                  key={f.key}
                  href={`/publicaciones?operacion=${f.key}&estado=${status}`}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                    !active && "hover:bg-[var(--surface-2)]",
                  )}
                  style={
                    active
                      ? { background: "var(--accent-soft)", color: "var(--accent-text)" }
                      : { color: "var(--text-muted)" }
                  }
                >
                  {f.label}
                </Link>
              );
            },
          )}

          <span className="mx-1 w-px" style={{ background: "var(--border)" }} />

          {[{ key: "todos", label: "Todos" }, ...LISTING_STATUSES.map((s) => ({ key: s, label: LISTING_STATUS_LABELS[s] }))].map(
            (f) => {
              const active = status === f.key;
              return (
                <Link
                  key={f.key}
                  href={`/publicaciones?operacion=${operation}&estado=${f.key}`}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                    !active && "hover:bg-[var(--surface-2)]",
                  )}
                  style={
                    active
                      ? { background: "var(--info-soft)", color: "var(--info)" }
                      : { color: "var(--text-muted)" }
                  }
                >
                  {f.label}
                </Link>
              );
            },
          )}
        </nav>

        <form className="relative">
          <input type="hidden" name="operacion" value={operation} />
          <input type="hidden" name="estado" value={status} />
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: "var(--text-subtle)" }}
          />
          <input
            name="q"
            defaultValue={search}
            placeholder="Buscar por codigo o titulo"
            className="h-9 w-64 rounded-lg border bg-[var(--surface)] pl-9 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
            style={{ borderColor: "var(--border-strong)" }}
          />
        </form>
      </div>

      <Card>
        {listings.length === 0 ? (
          <EmptyState
            title="No hay publicaciones que coincidan"
            description="Cargá la primera captacion o cambiá el filtro."
            icon={<Megaphone size={28} />}
            action={
              <LinkButton href="/publicaciones/nueva" variant="primary">
                <Plus size={15} />
                Nueva publicacion
              </LinkButton>
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Publicacion</Th>
                <Th>Operacion</Th>
                <Th>Ubicacion</Th>
                <Th align="right">Precio</Th>
                <Th align="center">Interesados</Th>
                <Th align="center">Autorizacion</Th>
                <Th>Estado</Th>
              </tr>
            </thead>
            <tbody>
              {listings.map((l) => {
                const d = listingDisplay(l.status);
                const daysUntil = l.authorizationUntil
                  ? daysBetween(now, l.authorizationUntil)
                  : null;

                return (
                  <Tr key={l.id}>
                    <Td>
                      <Link
                        href={`/publicaciones/${l.id}`}
                        className="text-[13px] font-medium hover:underline"
                      >
                        {l.title}
                      </Link>
                      <p className="tnum text-xs" style={{ color: "var(--text-subtle)" }}>
                        {l.code} · {l.unitLabel}
                        {l.bedrooms !== null ? ` · ${l.bedrooms} dorm.` : ""}
                        {l.areaTotalM2 !== null ? ` · ${l.areaTotalM2} m²` : ""}
                      </p>
                    </Td>

                    <Td>
                      <Badge tone={l.operation === "SALE" ? "accent" : "info"}>
                        {LISTING_OPERATION_LABELS[l.operation as ListingOperation]}
                      </Badge>
                    </Td>

                    <Td>
                      <span className="text-[13px]">
                        {l.neighborhood ?? l.city}
                      </span>
                      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {l.propertyName}
                      </p>
                    </Td>

                    <Td align="right">
                      <Money className="text-[13px] font-medium">
                        {money(l.priceCents, l.currency)}
                      </Money>
                    </Td>

                    <Td align="center">
                      <span className="tnum text-[13px]">{l.matchCount}</span>
                    </Td>

                    <Td align="center">
                      {l.authorizationUntil ? (
                        <Money
                          className="text-xs"
                          tone={daysUntil !== null ? dueTone(daysUntil) : undefined}
                        >
                          {formatDate(l.authorizationUntil)}
                        </Money>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                          —
                        </span>
                      )}
                    </Td>

                    <Td>
                      <Badge tone={d.tone}>{d.label}</Badge>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
