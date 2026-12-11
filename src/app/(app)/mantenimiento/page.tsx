import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search, Wrench } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import {
  getMaintenanceTotals,
  listRequests,
} from "@/backend/services/properties/maintenance";
import { formatMoney } from "@/shared/utils/money";
import { formatDate } from "@/shared/utils/dates";
import { maintenanceDisplay, priorityDisplay } from "@/frontend/utils/display";
import {
  COST_RESPONSIBILITY_LABELS,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_PRIORITY_LABELS,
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

export const metadata: Metadata = { title: "Mantenimiento" };

const STATUS_FILTERS = [
  { key: "abiertos", label: "Abiertos" },
  { key: "resueltos", label: "Resueltos" },
  { key: "todos", label: "Todos" },
] as const;

export default async function MantenimientoPage({
  searchParams,
}: PageProps<"/mantenimiento">) {
  const session = await requireStaff();
  const params = await searchParams;

  const status = typeof params.estado === "string" ? params.estado : "abiertos";
  const priority = typeof params.prioridad === "string" ? params.prioridad : "todas";
  const search = typeof params.q === "string" ? params.q : "";

  const [requests, totals] = await Promise.all([
    listRequests(session.orgId, { status, priority, search }),
    getMaintenanceTotals(session.orgId),
  ]);

  const money = (c: number) => formatMoney(c, { hideDecimals: true });

  return (
    <>
      <PageHeader
        title="Mantenimiento"
        subtitle="Reclamos de inquilinos y ordenes de trabajo"
        action={
          <LinkButton href="/mantenimiento/nuevo" variant="primary">
            <Plus size={15} />
            Nuevo reclamo
          </LinkButton>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Abiertos"
          value={totals.open}
          hint="Sin resolver"
          tone={totals.open > 0 ? "warn" : "ok"}
        />
        <Stat
          label="Urgencias"
          value={totals.emergencies}
          hint={totals.emergencies > 0 ? "Requieren atencion hoy" : "Ninguna"}
          tone={totals.emergencies > 0 ? "danger" : "ok"}
        />
        <Stat
          label="Antiguedad promedio"
          value={`${totals.avgAgeDays} d`}
          hint="De lo que sigue abierto"
          tone={totals.avgAgeDays > 15 ? "danger" : totals.avgAgeDays > 7 ? "warn" : "ok"}
        />
        <Stat
          label="Gastado en reparaciones"
          value={money(totals.spentCents)}
          hint={`${totals.completedOrders} ordenes terminadas`}
          tone="accent"
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((f) => {
            const active = status === f.key;
            return (
              <Link
                key={f.key}
                href={`/mantenimiento?estado=${f.key}`}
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
          })}

          <span className="mx-1 w-px" style={{ background: "var(--border)" }} />

          {MAINTENANCE_PRIORITIES.map((p) => {
            const active = priority === p;
            return (
              <Link
                key={p}
                href={`/mantenimiento?estado=${status}&prioridad=${active ? "todas" : p}`}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  !active && "hover:bg-[var(--surface-2)]",
                )}
                style={
                  active
                    ? { background: "var(--warn-soft)", color: "var(--warn)" }
                    : { color: "var(--text-muted)" }
                }
              >
                {MAINTENANCE_PRIORITY_LABELS[p]}
              </Link>
            );
          })}
        </nav>

        <form className="relative">
          <input type="hidden" name="estado" value={status} />
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: "var(--text-subtle)" }}
          />
          <input
            name="q"
            defaultValue={search}
            placeholder="Buscar por numero, problema o unidad"
            className="h-9 w-72 rounded-lg border bg-[var(--surface)] pl-9 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
            style={{ borderColor: "var(--border-strong)" }}
          />
        </form>
      </div>

      <Card>
        {requests.length === 0 ? (
          <EmptyState
            title="No hay reclamos que coincidan"
            description={
              status === "abiertos"
                ? "No hay nada pendiente de resolver."
                : "Proba con otro filtro."
            }
            icon={<Wrench size={28} />}
            action={
              <LinkButton href="/mantenimiento/nuevo" variant="primary">
                <Plus size={15} />
                Cargar un reclamo
              </LinkButton>
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Reclamo</Th>
                <Th>Unidad</Th>
                <Th>Prioridad</Th>
                <Th align="center">Antiguedad</Th>
                <Th align="center">Ordenes</Th>
                <Th align="right">Costo</Th>
                <Th>A cargo de</Th>
                <Th>Estado</Th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => {
                const st = maintenanceDisplay(r.status);
                const pr = priorityDisplay(r.priority);

                return (
                  <Tr key={r.id}>
                    <Td>
                      <Link
                        href={`/mantenimiento/${r.id}`}
                        className="text-[13px] font-medium hover:underline"
                      >
                        {r.title}
                      </Link>
                      <p className="tnum text-xs" style={{ color: "var(--text-subtle)" }}>
                        {r.number} · {formatDate(r.openedAt)}
                      </p>
                    </Td>

                    <Td>
                      <p className="text-[13px]">{r.propertyName ?? "—"}</p>
                      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {r.unitLabel ?? ""}
                      </p>
                    </Td>

                    <Td>
                      <Badge tone={pr.tone}>{pr.label}</Badge>
                    </Td>

                    <Td align="center">
                      {r.ageDays !== null ? (
                        <span
                          className="tnum text-[13px] font-medium"
                          style={{
                            color:
                              r.ageDays > 15
                                ? "var(--danger)"
                                : r.ageDays > 7
                                  ? "var(--warn)"
                                  : undefined,
                          }}
                        >
                          {r.ageDays} d
                        </span>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                          —
                        </span>
                      )}
                    </Td>

                    <Td align="center">
                      <span className="tnum text-[13px]">
                        {r.workOrderCount > 0 ? r.workOrderCount : "—"}
                      </span>
                    </Td>

                    <Td align="right">
                      {r.costCents > 0 ? (
                        <Money className="text-[13px] font-medium">
                          {money(r.costCents)}
                        </Money>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                          —
                        </span>
                      )}
                    </Td>

                    <Td>
                      <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {COST_RESPONSIBILITY_LABELS[r.costResponsibility] ??
                          r.costResponsibility}
                      </span>
                    </Td>

                    <Td>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <p className="mt-3 text-xs" style={{ color: "var(--text-subtle)" }}>
        {requests.length} {requests.length === 1 ? "reclamo" : "reclamos"} ·
        ordenados por urgencia y antiguedad
      </p>
    </>
  );
}
