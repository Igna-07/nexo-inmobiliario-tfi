import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search, Target } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { FUNNEL, getFunnel, listLeads } from "@/backend/services/sales/crm";
import { formatMoney } from "@/shared/utils/money";
import { formatDate } from "@/shared/utils/dates";
import { leadDisplay } from "@/frontend/utils/display";
import {
  LEAD_SOURCES,
  LEAD_SOURCE_LABELS,
  LEAD_STATUS_LABELS,
  type LeadSource,
} from "@/shared/domain/enums";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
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
import { LeadsBoard } from "./leads-board";

export const metadata: Metadata = { title: "Prospectos" };

export default async function ProspectosPage({
  searchParams,
}: PageProps<"/prospectos">) {
  const session = await requireStaff();
  const params = await searchParams;

  const status = typeof params.estado === "string" ? params.estado : "abiertos";
  const source = typeof params.origen === "string" ? params.origen : "todos";
  const search = typeof params.q === "string" ? params.q : "";
  const vista = params.vista === "tablero" ? "tablero" : "lista";
  const mine = params.mias === "1";
  const closing = params.cierre === "1";

  const [leads, funnel] = await Promise.all([
    listLeads(session.orgId, {
      // El tablero siempre muestra todo el embudo (mas Perdidos aparte): el
      // filtro de estado es cosa de la vista de lista.
      status: vista === "tablero" ? "todos" : status,
      source,
      search,
      assignedToId: mine ? session.userId : undefined,
      closerId: closing ? session.userId : undefined,
    }),
    getFunnel(session.orgId),
  ]);

  const money = (c: number) => formatMoney(c, { hideDecimals: true });
  const totalStale = funnel.stages.reduce((a, s) => a + s.stale, 0);

  // Conserva los filtros activos al cambiar de vista o de "solo mios".
  const withParam = (key: string, value: string | null) => {
    const p = new URLSearchParams();
    if (status !== "abiertos") p.set("estado", status);
    if (source !== "todos") p.set("origen", source);
    if (search) p.set("q", search);
    if (vista === "tablero") p.set("vista", "tablero");
    if (mine) p.set("mias", "1");
    if (closing) p.set("cierre", "1");
    if (value === null) p.delete(key);
    else p.set(key, value);
    return `/prospectos?${p.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="Prospectos"
        subtitle="Quien pregunto por una unidad y en que quedo"
        action={
          <LinkButton href="/prospectos/nuevo" variant="primary">
            <Plus size={15} />
            Nuevo prospecto
          </LinkButton>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Abiertos"
          value={funnel.total - funnel.won - funnel.lost}
          hint={`${funnel.total} en total`}
        />
        <Stat
          label="Sin movimiento"
          value={totalStale}
          hint="Mas de 7 dias parados"
          tone={totalStale > 0 ? "warn" : "ok"}
        />
        <Stat
          label="Conversion"
          value={`${(funnel.conversionRate * 100).toFixed(0)}%`}
          hint={`${funnel.won} ganados de ${funnel.won + funnel.lost} cerrados`}
          tone={funnel.conversionRate >= 0.3 ? "ok" : "warn"}
        />
        <Stat
          label="Potencial mensual"
          value={money(funnel.potentialCents)}
          hint="Presupuesto de los abiertos"
          tone="accent"
        />
      </div>

      {/* Embudo. Lo que importa no es cuantos entran sino donde se caen. */}
      <Card className="mb-6">
        <CardHeader
          title="Embudo"
          subtitle="Donde estan parados los prospectos"
        />
        <CardBody>
          <div className="flex flex-wrap gap-2">
            {FUNNEL.map((stage) => {
              const data = funnel.stages.find((s) => s.status === stage)!;
              const active = status === stage;

              return (
                <Link
                  key={stage}
                  href={`/prospectos?estado=${active ? "abiertos" : stage}`}
                  className={cn(
                    "min-w-28 flex-1 rounded-lg border px-3 py-2.5 transition-colors",
                    !active && "hover:bg-[var(--surface-2)]",
                  )}
                  style={{
                    borderColor: active ? "var(--accent)" : "var(--border)",
                    background: active ? "var(--accent-soft)" : undefined,
                  }}
                >
                  <p
                    className="text-[11px] font-medium"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {LEAD_STATUS_LABELS[stage]}
                  </p>
                  <p className="tnum mt-1 text-xl font-semibold">{data.count}</p>
                  {data.stale > 0 ? (
                    <p className="tnum text-[11px]" style={{ color: "var(--warn)" }}>
                      {data.stale} parados
                    </p>
                  ) : null}
                </Link>
              );
            })}

            <Link
              href={`/prospectos?estado=LOST`}
              className="min-w-28 flex-1 rounded-lg border px-3 py-2.5 hover:bg-[var(--surface-2)]"
              style={{ borderColor: "var(--border)" }}
            >
              <p
                className="text-[11px] font-medium"
                style={{ color: "var(--text-muted)" }}
              >
                Perdidos
              </p>
              <p
                className="tnum mt-1 text-xl font-semibold"
                style={{ color: "var(--text-subtle)" }}
              >
                {funnel.lost}
              </p>
            </Link>
          </div>
        </CardBody>
      </Card>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1.5">
          {vista === "lista"
            ? [
                { key: "abiertos", label: "Abiertos" },
                { key: "todos", label: "Todos" },
              ].map((f) => {
                const active = status === f.key;
                return (
                  <Link
                    key={f.key}
                    href={withParam("estado", f.key === "abiertos" ? null : f.key)}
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
              })
            : null}

          {vista === "lista" ? <span className="mx-1 w-px" style={{ background: "var(--border)" }} /> : null}

          {LEAD_SOURCES.slice(0, 5).map((s) => {
            const active = source === s;
            return (
              <Link
                key={s}
                href={withParam("origen", active ? null : s)}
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
                {LEAD_SOURCE_LABELS[s]}
              </Link>
            );
          })}

          <span className="mx-1 w-px" style={{ background: "var(--border)" }} />

          <Link
            href={withParam("mias", mine ? null : "1")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
              !mine && "hover:bg-[var(--surface-2)]",
            )}
            style={
              mine
                ? { background: "var(--accent-soft)", color: "var(--accent-text)" }
                : { color: "var(--text-muted)" }
            }
          >
            Solo mios
          </Link>

          <Link
            href={withParam("cierre", closing ? null : "1")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
              !closing && "hover:bg-[var(--surface-2)]",
            )}
            style={
              closing
                ? { background: "var(--accent-soft)", color: "var(--accent-text)" }
                : { color: "var(--text-muted)" }
            }
          >
            Para cerrar
          </Link>

          <span className="mx-1 w-px" style={{ background: "var(--border)" }} />

          {[
            { key: "lista", label: "Lista" },
            { key: "tablero", label: "Tablero" },
          ].map((v) => {
            const active = vista === v.key;
            return (
              <Link
                key={v.key}
                href={withParam("vista", v.key === "lista" ? null : "tablero")}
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
                {v.label}
              </Link>
            );
          })}
        </nav>

        <form className="relative">
          <input type="hidden" name="estado" value={status} />
          {vista === "tablero" ? <input type="hidden" name="vista" value="tablero" /> : null}
          {mine ? <input type="hidden" name="mias" value="1" /> : null}
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: "var(--text-subtle)" }}
          />
          <input
            name="q"
            defaultValue={search}
            placeholder="Buscar por nombre, email o telefono"
            className="h-9 w-72 rounded-lg border bg-[var(--surface)] pl-9 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
            style={{ borderColor: "var(--border-strong)" }}
          />
        </form>
      </div>

      {vista === "tablero" ? (
        leads.length === 0 ? (
          <Card>
            <EmptyState
              title="No hay prospectos que coincidan"
              description="Cargá el primero o cambiá el filtro."
              icon={<Target size={28} />}
              action={
                <LinkButton href="/prospectos/nuevo" variant="primary">
                  <Plus size={15} />
                  Nuevo prospecto
                </LinkButton>
              }
            />
          </Card>
        ) : (
          <LeadsBoard leads={leads} />
        )
      ) : (
      <Card>
        {leads.length === 0 ? (
          <EmptyState
            title="No hay prospectos que coincidan"
            description="Cargá el primero o cambiá el filtro."
            icon={<Target size={28} />}
            action={
              <LinkButton href="/prospectos/nuevo" variant="primary">
                <Plus size={15} />
                Nuevo prospecto
              </LinkButton>
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Prospecto</Th>
                <Th>Contacto</Th>
                <Th>Origen</Th>
                <Th>Interesado en</Th>
                <Th align="right">Presupuesto</Th>
                <Th align="center">Sin mover</Th>
                <Th>Estado</Th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => {
                const d = leadDisplay(l.status);
                return (
                  <Tr key={l.id}>
                    <Td>
                      <Link
                        href={`/prospectos/${l.id}`}
                        className="text-[13px] font-medium hover:underline"
                      >
                        {l.fullName}
                      </Link>
                      <p className="tnum text-xs" style={{ color: "var(--text-subtle)" }}>
                        {formatDate(l.createdAt)} · {l.activityCount} actividades
                      </p>
                    </Td>

                    <Td>
                      <p className="text-xs">{l.email ?? "—"}</p>
                      <p className="tnum text-xs" style={{ color: "var(--text-muted)" }}>
                        {l.phone ?? ""}
                      </p>
                    </Td>

                    <Td>
                      <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {LEAD_SOURCE_LABELS[l.source as LeadSource] ?? l.source}
                      </span>
                    </Td>

                    <Td>
                      {l.propertyName ? (
                        <span className="text-[13px]">
                          {l.propertyName}{" "}
                          <span style={{ color: "var(--text-muted)" }}>
                            {l.unitLabel}
                          </span>
                        </span>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                          sin unidad
                        </span>
                      )}
                    </Td>

                    <Td align="right">
                      {l.budgetCents ? (
                        <Money className="text-[13px]">{money(l.budgetCents)}</Money>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                          —
                        </span>
                      )}
                    </Td>

                    <Td align="center">
                      <span
                        className="tnum text-[13px]"
                        style={{
                          color:
                            l.staleDays > 7 ? "var(--warn)" : "var(--text-subtle)",
                        }}
                      >
                        {l.staleDays} d
                      </span>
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
      )}
    </>
  );
}
