import Link from "next/link";
import { Card, CardHeader } from "@/frontend/components/ui";
import { formatWait } from "@/shared/utils/dates";
import type { AgentInboxStats } from "@/backend/services/messaging/inbox";
import { buildHref } from "./query";

/** "4 min" / "1 h 10 min". Duracion, no un instante: `formatWait` es para eso. */
function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

/**
 * Como viene cada vendedor hoy en WhatsApp, para gerentes y dueños. Tocar una
 * tarjeta filtra la bandeja por esa persona.
 */
export function TeamStrip({ stats, now }: { stats: AgentInboxStats[]; now: Date }) {
  if (stats.length === 0) return null;

  return (
    <Card className="mb-6">
      <CardHeader title="Equipo en vivo" subtitle="Toca a alguien para ver sus chats" />
      <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <Link
            key={s.id}
            href={buildHref("/conversaciones", { filtro: "todas", agente: s.id })}
            className="rounded-xl border p-3 transition-colors hover:bg-[var(--surface-2)]"
            style={{ borderColor: "var(--border)" }}
          >
            <p className="truncate text-[13px] font-medium">{s.fullName}</p>
            <dl className="mt-2 space-y-1 text-xs">
              <Row label="Abiertos" value={String(s.open)} />
              <Row
                label="Esperando"
                value={s.waiting > 0 ? `${s.waiting} · ${formatWait(s.oldestWaiting!, now)}` : "0"}
                danger={s.waiting > 0}
              />
              <Row label="Respondio hoy" value={String(s.repliesToday)} />
              <Row
                label="Tiempo prom."
                value={s.avgResponseMs !== null ? formatDuration(s.avgResponseMs) : "—"}
              />
            </dl>
          </Link>
        ))}
      </div>
    </Card>
  );
}

function Row({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt style={{ color: "var(--text-muted)" }}>{label}</dt>
      <dd className="tnum font-medium" style={danger ? { color: "var(--danger)" } : undefined}>
        {value}
      </dd>
    </div>
  );
}
