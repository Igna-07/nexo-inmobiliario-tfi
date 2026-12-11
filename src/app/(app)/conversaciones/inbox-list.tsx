import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { db } from "@/backend/database/db";
import { getInbox } from "@/backend/services/messaging/inbox";
import { formatChatStamp, formatWait } from "@/shared/utils/dates";
import { INBOX_FILTERS, canSuperviseChats, type InboxFilter } from "@/shared/domain/automation-enums";
import { Badge, EmptyState, cn } from "@/frontend/components/ui";
import { FilterBar } from "./filter-bar";
import { buildHref } from "./query";

/** Vendedores activos de la organizacion: para el selector y para "Pasar a...". */
export function getTeamUsers(orgId: string) {
  return db.user.findMany({
    where: { orgId, isActive: true, role: { in: ["ADMIN", "MANAGER", "AGENT"] } },
    select: { id: true, fullName: true },
    orderBy: { fullName: "asc" },
  });
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/** "Vos:", "Lucas:", "Bot:" o nada, segun quien escribio el ultimo mensaje. */
function previewPrefix(
  last: { role: string; author: string | null } | null,
  viewerFullName: string,
): string {
  if (!last) return "";
  if (last.role === "AGENT") {
    if (!last.author) return "";
    return last.author === viewerFullName ? "Vos: " : `${firstName(last.author)}: `;
  }
  if (last.role === "ASSISTANT") return "Bot: ";
  return "";
}

/**
 * Lista de conversaciones, con los filtros y la busqueda arriba.
 *
 * Server component: recibe el filtro ya resuelto desde la pagina (que lee
 * `searchParams`) y hace la unica consulta a la bandeja. Se usa igual desde
 * `/conversaciones` y desde `/conversaciones/[id]`, cambiando solo `basePath`
 * y `selectedId`.
 */
export async function InboxList({
  session,
  filtro,
  agente,
  q,
  basePath,
  selectedId,
  now,
}: {
  session: { userId: string; orgId: string; role: string; fullName: string };
  filtro: InboxFilter;
  agente?: string;
  q?: string;
  basePath: string;
  selectedId?: string;
  now: Date;
}) {
  const [{ items, counts }, teamUsers] = await Promise.all([
    getInbox(session.orgId, session.userId, { filter: filtro, agentId: agente, q }),
    canSuperviseChats(session.role) ? getTeamUsers(session.orgId) : Promise.resolve([]),
  ]);

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b p-3" style={{ borderColor: "var(--border)" }}>
        <FilterBar basePath={basePath} filtro={filtro} agente={agente} q={q} teamUsers={teamUsers} />

        <nav className="flex flex-wrap gap-1.5">
          {INBOX_FILTERS.map((f) => {
            const active = f.key === filtro;
            const count = f.key !== "cerradas" ? counts[f.key] : null;
            return (
              <Link
                key={f.key}
                href={buildHref(basePath, { filtro: f.key, agente, q })}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                  !active && "hover:bg-[var(--surface-2)]",
                )}
                style={
                  active
                    ? { background: "var(--accent-soft)", color: "var(--accent-text)" }
                    : { color: "var(--text-muted)" }
                }
              >
                {f.label}
                {count !== null ? <span className="tnum ml-1">{count}</span> : null}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <EmptyState
            title="No hay conversaciones"
            description="No hay nada en este filtro."
            icon={<MessagesSquare size={24} />}
          />
        ) : (
          <ul>
            {items.map((item) => {
              const active = item.id === selectedId;
              const waitMinutes = item.waitingSince
                ? Math.floor((now.getTime() - item.waitingSince.getTime()) / 60_000)
                : null;
              return (
                <li key={item.id} className="border-b" style={{ borderColor: "var(--border)" }}>
                  <Link
                    href={buildHref(`/conversaciones/${item.id}`, { filtro, agente, q })}
                    className="block px-4 py-3 hover:bg-[var(--surface-2)]"
                    style={active ? { background: "var(--surface-2)" } : undefined}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[13px] font-medium">{item.name}</p>
                      <span className="tnum shrink-0 text-[11px]" style={{ color: "var(--text-subtle)" }}>
                        {formatChatStamp(item.lastMessageAt, now)}
                      </span>
                    </div>

                    {item.last ? (
                      <p className="mt-0.5 truncate text-xs" style={{ color: "var(--text-muted)" }}>
                        <span style={{ color: "var(--text-subtle)" }}>
                          {previewPrefix(item.last, session.fullName)}
                        </span>
                        {item.last.body}
                      </p>
                    ) : null}

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {item.assignedTo ? (
                        <Badge tone="neutral">{firstName(item.assignedTo.fullName)}</Badge>
                      ) : (
                        <Badge tone="warn">Sin asignar</Badge>
                      )}
                      {waitMinutes !== null ? (
                        <Badge tone={waitMinutes > 15 ? "danger" : "warn"}>
                          Espera hace {formatWait(item.waitingSince!, now)}
                        </Badge>
                      ) : null}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
