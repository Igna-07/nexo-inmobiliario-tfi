import { db } from "@/backend/database/db";
import { startOfTodayAR } from "@/shared/utils/dates";
import type { InboxFilter } from "@/shared/domain/automation-enums";

/**
 * Bandeja de WhatsApp del equipo.
 *
 * La inmobiliaria tiene un solo numero y todo el equipo responde desde el
 * panel: cada conversacion tiene un responsable (o esta en la cola sin
 * asignar) y cada mensaje del equipo queda firmado por quien lo escribio.
 * Eso es lo que permite a gerentes y dueños ver en vivo como trabaja cada uno.
 */

const ITEM_SELECT = {
  id: true,
  address: true,
  handledBy: true,
  lastMessageAt: true,
  awaitingSince: true,
  windowExpiresAt: true,
  escalationReason: true,
  contact: { select: { id: true, displayName: true } },
  lead: { select: { id: true, fullName: true, status: true } },
  assignedTo: { select: { id: true, fullName: true } },
  messages: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { role: true, body: true, user: { select: { fullName: true } } },
  },
} as const;

export interface InboxItem {
  id: string;
  name: string;
  address: string;
  handledBy: string;
  lastMessageAt: Date;
  /** Desde cuando espera a una persona. Null si nadie le debe respuesta. */
  waitingSince: Date | null;
  escalationReason: string | null;
  isContact: boolean;
  lead: { id: string; status: string } | null;
  assignedTo: { id: string; fullName: string } | null;
  last: { role: string; body: string; author: string | null } | null;
}

type Row = Awaited<ReturnType<typeof fetchRows>>[number];

function fetchRows(orgId: string, closed: boolean, take: number) {
  return db.conversation.findMany({
    where: { orgId, handledBy: closed ? "CLOSED" : { not: "CLOSED" } },
    orderBy: { lastMessageAt: "desc" },
    take,
    select: ITEM_SELECT,
  });
}

function toItem(r: Row): InboxItem {
  const last = r.messages[0];
  return {
    id: r.id,
    name: r.contact?.displayName ?? r.lead?.fullName ?? `+${r.address}`,
    address: r.address,
    handledBy: r.handledBy,
    lastMessageAt: r.lastMessageAt,
    waitingSince: r.handledBy === "HUMAN" ? r.awaitingSince : null,
    escalationReason: r.escalationReason,
    isContact: r.contact !== null,
    lead: r.lead ? { id: r.lead.id, status: r.lead.status } : null,
    assignedTo: r.assignedTo,
    last: last ? { role: last.role, body: last.body, author: last.user?.fullName ?? null } : null,
  };
}

const MATCHES: Record<Exclude<InboxFilter, "cerradas">, (i: InboxItem, viewerId: string) => boolean> = {
  mias: (i, me) => i.assignedTo?.id === me,
  "sin-asignar": (i) => i.assignedTo === null && i.handledBy === "HUMAN",
  esperando: (i) => i.waitingSince !== null,
  todas: () => true,
  bot: (i) => i.handledBy === "BOT",
};

export type InboxCounts = Record<Exclude<InboxFilter, "cerradas">, number>;

/**
 * Conversaciones abiertas filtradas, mas los contadores de cada filtro.
 *
 * ponytail: trae hasta 500 abiertas y filtra en memoria (los contadores salen
 * de la misma lectura). Con mas volumen, filtrar en la base y contar aparte.
 */
export async function getInbox(
  orgId: string,
  viewerId: string,
  opts: { filter: InboxFilter; agentId?: string; q?: string },
): Promise<{ items: InboxItem[]; counts: InboxCounts }> {
  const open = (await fetchRows(orgId, false, 500)).map(toItem);

  const counts = Object.fromEntries(
    Object.entries(MATCHES).map(([k, fn]) => [k, open.filter((i) => fn(i, viewerId)).length]),
  ) as InboxCounts;

  const filter = opts.filter;
  let items =
    filter === "cerradas"
      ? (await fetchRows(orgId, true, 100)).map(toItem)
      : open.filter((i) => MATCHES[filter](i, viewerId));

  if (opts.agentId) items = items.filter((i) => i.assignedTo?.id === opts.agentId);

  const q = normalize(opts.q ?? "");
  if (q) {
    const digits = q.replace(/\D/g, "");
    items = items.filter(
      (i) => normalize(i.name).includes(q) || (digits.length >= 3 && i.address.includes(digits)),
    );
  }

  // Lo que espera respuesta hace mas tiempo, primero: es lo urgente.
  if (opts.filter === "esperando") {
    items.sort((a, b) => a.waitingSince!.getTime() - b.waitingSince!.getTime());
  }

  return { items: items.slice(0, 100), counts };
}

function normalize(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/**
 * Huella de la bandeja: cambia con cada mensaje o cambio de estado. La
 * pantalla la consulta cada pocos segundos y solo se vuelve a dibujar si cambio.
 *
 * ponytail: sondeo corto. Con muchos usuarios a la vez, pasar a SSE con
 * LISTEN/NOTIFY de Postgres.
 */
export async function inboxVersion(orgId: string): Promise<string> {
  const [c, m] = await Promise.all([
    db.conversation.aggregate({
      where: { orgId },
      _max: { updatedAt: true },
      _count: { _all: true },
    }),
    db.chatMessage.aggregate({
      where: { conversation: { orgId } },
      _max: { createdAt: true },
    }),
  ]);
  return [c._count._all, c._max.updatedAt?.getTime() ?? 0, m._max.createdAt?.getTime() ?? 0].join(".");
}

// --- Supervision ---------------------------------------------------------------

export interface TimedMessage {
  conversationId: string;
  role: string;
  userId: string | null;
  createdAt: Date;
}

/**
 * Tiempos de primera respuesta humana, por usuario.
 *
 * El reloj arranca con el primer mensaje del cliente que nadie del equipo
 * contesto todavia y para con la siguiente respuesta de una persona (AGENT).
 * Las respuestas del bot no lo paran: se mide lo que tarda el equipo. Solo
 * cuentan las respuestas desde `since`. `messages` tiene que venir ordenado
 * por fecha.
 */
export function responseTimes(messages: TimedMessage[], since: Date): Map<string, number[]> {
  const pending = new Map<string, Date>();
  const out = new Map<string, number[]>();

  for (const m of messages) {
    if (m.role === "USER") {
      if (!pending.has(m.conversationId)) pending.set(m.conversationId, m.createdAt);
    } else if (m.role === "AGENT") {
      const from = pending.get(m.conversationId);
      pending.delete(m.conversationId);
      if (from && m.userId && m.createdAt >= since) {
        const list = out.get(m.userId) ?? [];
        list.push(m.createdAt.getTime() - from.getTime());
        out.set(m.userId, list);
      }
    }
  }
  return out;
}

export interface AgentInboxStats {
  id: string;
  fullName: string;
  role: string;
  open: number;
  waiting: number;
  oldestWaiting: Date | null;
  repliesToday: number;
  avgResponseMs: number | null;
}

/** Como viene cada integrante del equipo hoy en WhatsApp. Para gerentes. */
export async function getTeamInboxStats(orgId: string, now: Date = new Date()): Promise<AgentInboxStats[]> {
  const since = startOfTodayAR(now);
  // Un dia mas para atras: un mensaje de anoche contestado hoy tambien cuenta.
  const lookback = new Date(since.getTime() - 86_400_000);

  const [users, open, messages] = await Promise.all([
    db.user.findMany({
      where: { orgId, isActive: true, role: { in: ["ADMIN", "MANAGER", "AGENT"] } },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, role: true },
    }),
    db.conversation.findMany({
      where: { orgId, handledBy: { not: "CLOSED" }, assignedToId: { not: null } },
      select: { assignedToId: true, handledBy: true, awaitingSince: true },
    }),
    db.chatMessage.findMany({
      where: {
        conversation: { orgId },
        createdAt: { gte: lookback },
        role: { in: ["USER", "AGENT"] },
      },
      orderBy: { createdAt: "asc" },
      select: { conversationId: true, role: true, userId: true, createdAt: true },
    }),
  ]);

  const times = responseTimes(messages, since);

  const rows = users.map((u) => {
    const mine = open.filter((c) => c.assignedToId === u.id);
    const waiting = mine
      .filter((c) => c.handledBy === "HUMAN" && c.awaitingSince)
      .map((c) => c.awaitingSince!);
    const t = times.get(u.id) ?? [];
    return {
      id: u.id,
      fullName: u.fullName,
      role: u.role,
      open: mine.length,
      waiting: waiting.length,
      oldestWaiting: waiting.length ? new Date(Math.min(...waiting.map((d) => d.getTime()))) : null,
      repliesToday: messages.filter((m) => m.role === "AGENT" && m.userId === u.id && m.createdAt >= since).length,
      avgResponseMs: t.length ? Math.round(t.reduce((a, b) => a + b, 0) / t.length) : null,
    };
  });

  // Quien no tiene chats ni respondio hoy no aporta a la vista de supervision.
  return rows.filter((r) => r.open > 0 || r.repliesToday > 0 || r.role === "AGENT");
}

/**
 * Asigna el prospecto de la conversacion al mismo vendedor, si todavia no
 * tenia responsable: quien atiende el chat es quien sigue la venta.
 */
export async function syncLeadAssignee(leadId: string | null, userId: string | null): Promise<void> {
  if (!leadId || !userId) return;
  await db.lead.updateMany({ where: { id: leadId, assignedToId: null }, data: { assignedToId: userId } });
}
