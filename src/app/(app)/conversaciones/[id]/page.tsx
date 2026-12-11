import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Wrench } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { arDay, daysBetween, formatClock, formatDate } from "@/shared/utils/dates";
import {
  CONVERSATION_HANDLER_LABELS,
  WHATSAPP_WINDOW_HOURS,
  canUseChats,
  canWriteChat,
  type ConversationHandler,
} from "@/shared/domain/automation-enums";
import { Badge, Card, CardBody, CardHeader } from "@/frontend/components/ui";
import { getTeamUsers, InboxList } from "../inbox-list";
import { LiveRefresh } from "../live-refresh";
import { ChatScroll } from "../chat-scroll";
import { Composer } from "../composer";
import { buildHref, parseFiltro, str } from "../query";
import { LinkContactForm, ReplyPanel } from "./reply-panel";

export const metadata: Metadata = { title: "Conversacion" };

function dayLabel(day: Date, now: Date): string {
  const days = daysBetween(day, arDay(now));
  if (days === 0) return "Hoy";
  if (days === 1) return "Ayer";
  return formatDate(day);
}

/**
 * Marca el primer mensaje de cada dia argentino, para el separador ("Hoy" /
 * "Ayer" / fecha). Vive fuera del componente para que la variable que lleva
 * la cuenta quede en el scope de esta funcion y no en el del render.
 */
function withDaySeparators<T extends { createdAt: Date }>(
  messages: T[],
): { message: T; day: Date; showDay: boolean }[] {
  let lastKey: number | null = null;
  return messages.map((m) => {
    const day = arDay(m.createdAt);
    const key = day.getTime();
    const showDay = key !== lastKey;
    lastKey = key;
    return { message: m, day, showDay };
  });
}

export default async function ConversacionPage({
  params,
  searchParams,
}: PageProps<"/conversaciones/[id]">) {
  const session = await requireStaff();
  const { id } = await params;
  const sp = await searchParams;
  const filtro = parseFiltro(sp.filtro, session.role);
  const agente = str(sp.agente);
  const q = str(sp.q);
  const now = new Date();

  const conversation = await db.conversation.findFirst({
    where: { id, orgId: session.orgId },
    include: {
      contact: true,
      lead: { select: { id: true, fullName: true } },
      assignedTo: { select: { id: true, fullName: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        include: { user: { select: { fullName: true } } },
      },
    },
  });
  if (!conversation) notFound();

  const canWrite = canWriteChat(session, conversation.assignedToId);
  const needsLink = !conversation.contactId && !conversation.leadId;

  const [teamUsers, candidates] = await Promise.all([
    canUseChats(session.role) ? getTeamUsers(session.orgId) : Promise.resolve([]),
    needsLink
      ? db.contact.findMany({
          where: { orgId: session.orgId, isTenant: true },
          select: { id: true, displayName: true, phone: true },
          orderBy: { displayName: "asc" },
          take: 200,
        })
      : Promise.resolve([]),
  ]);

  const windowOpen = conversation.windowExpiresAt !== null && conversation.windowExpiresAt > now;
  const handler = conversation.handledBy as ConversationHandler;
  const name = conversation.contact?.displayName ?? conversation.lead?.fullName ?? `+${conversation.address}`;
  const profileHref = conversation.leadId
    ? `/prospectos/${conversation.leadId}`
    : conversation.contact
      ? `/contactos/${conversation.contact.id}`
      : null;

  const tokensIn = conversation.messages.reduce((acc, m) => acc + (m.tokensIn ?? 0), 0);
  const tokensOut = conversation.messages.reduce((acc, m) => acc + (m.tokensOut ?? 0), 0);
  const messagesWithDay = withDaySeparators(conversation.messages);

  return (
    <>
      <Link
        href={buildHref("/conversaciones", { filtro, agente, q })}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium lg:hidden"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Conversaciones
      </Link>

      <div
        className="flex overflow-hidden rounded-2xl border"
        style={{ borderColor: "var(--border)", height: "calc(100dvh - 11rem)", minHeight: 480 }}
      >
        <div className="hidden w-[320px] shrink-0 border-r lg:block" style={{ borderColor: "var(--border)" }}>
          <InboxList
            session={session}
            filtro={filtro}
            agente={agente}
            q={q}
            basePath={`/conversaciones/${id}`}
            selectedId={id}
            now={now}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-3 border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-medium">
                {profileHref ? (
                  <Link href={profileHref} className="hover:underline">
                    {name}
                  </Link>
                ) : (
                  name
                )}
              </p>
              <p className="tnum text-xs" style={{ color: "var(--text-muted)" }}>
                +{conversation.address}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <LiveRefresh />
              {conversation.assignedTo ? (
                <Badge tone="neutral">{conversation.assignedTo.fullName}</Badge>
              ) : (
                <Badge tone="warn">Sin asignar</Badge>
              )}
              <Badge tone={handler === "HUMAN" ? "danger" : handler === "CLOSED" ? "neutral" : "accent"}>
                {CONVERSATION_HANDLER_LABELS[handler] ?? handler}
              </Badge>
            </div>
          </div>

          <ReplyPanel
            conversationId={conversation.id}
            viewerId={session.userId}
            handledBy={handler}
            assignedTo={conversation.assignedTo}
            teamUsers={teamUsers}
            canWrite={canWrite}
            isAccountant={session.role === "ACCOUNTANT"}
          />

          <ChatScroll count={conversation.messages.length} className="flex-1 space-y-3 overflow-y-auto p-4">
            {conversation.messages.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                Sin mensajes.
              </p>
            ) : null}

            {messagesWithDay.map(({ message, day, showDay }) => (
              <div key={message.id}>
                {showDay ? (
                  <div className="my-3 text-center">
                    <span
                      className="rounded-full px-2.5 py-1 text-[11px] font-medium"
                      style={{ background: "var(--surface-2)", color: "var(--text-subtle)" }}
                    >
                      {dayLabel(day, now)}
                    </span>
                  </div>
                ) : null}
                <MessageBubble message={message} />
              </div>
            ))}
          </ChatScroll>

          {canWrite ? <Composer conversationId={conversation.id} windowOpen={windowOpen} /> : null}
        </div>

        <div className="hidden w-[280px] shrink-0 space-y-4 overflow-y-auto border-l p-4 xl:block" style={{ borderColor: "var(--border)" }}>
          <SideInfo
            windowOpen={windowOpen}
            lastMessageAt={conversation.lastMessageAt}
            escalationReason={conversation.escalationReason}
            tokens={tokensIn + tokensOut}
          />
          {needsLink ? (
            <Card>
              <CardHeader title="Vincular a un contacto" subtitle="El bot no reconocio este numero" />
              <CardBody>
                <LinkContactForm
                  conversationId={conversation.id}
                  candidates={candidates.map((c) => ({
                    id: c.id,
                    label: c.phone ? `${c.displayName} · ${c.phone}` : c.displayName,
                  }))}
                />
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

function SideInfo({
  windowOpen,
  lastMessageAt,
  escalationReason,
  tokens,
}: {
  windowOpen: boolean;
  lastMessageAt: Date;
  escalationReason: string | null;
  tokens: number;
}) {
  return (
    <Card>
      <CardHeader title="Estado" />
      <CardBody>
        <dl className="space-y-2 text-xs">
          <Row label="Ventana de WhatsApp" value={windowOpen ? "Abierta" : "Cerrada"} />
          <Row label="Ultimo mensaje" value={`${formatDate(arDay(lastMessageAt))} ${formatClock(lastMessageAt)}`} />
          {tokens > 0 ? <Row label="Tokens consumidos" value={tokens.toLocaleString("es-AR")} /> : null}
        </dl>

        {escalationReason ? (
          <p className="mt-3 border-t pt-3 text-xs" style={{ borderColor: "var(--border)", color: "var(--danger)" }}>
            Motivo de derivacion: {escalationReason}
          </p>
        ) : null}

        {!windowOpen ? (
          <p className="mt-3 border-t pt-3 text-xs" style={{ borderColor: "var(--border)", color: "var(--text-subtle)" }}>
            Pasaron mas de {WHATSAPP_WINDOW_HOURS} horas desde el ultimo mensaje del cliente.
            WhatsApp solo permite retomar con una plantilla aprobada.
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt style={{ color: "var(--text-muted)" }}>{label}</dt>
      <dd className="tnum text-right font-medium">{value}</dd>
    </div>
  );
}

function MessageBubble({
  message,
}: {
  message: {
    id: string;
    role: string;
    body: string;
    createdAt: Date;
    toolName: string | null;
    user: { fullName: string } | null;
  };
}) {
  if (message.role === "TOOL") {
    return (
      <div
        className="mx-auto max-w-2xl rounded-lg border border-dashed px-3 py-2"
        style={{ borderColor: "var(--border-strong)" }}
      >
        <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: "var(--text-subtle)" }}>
          <Wrench size={11} />
          Consulto {message.toolName}
        </p>
        <p className="mt-1 text-xs whitespace-pre-wrap" style={{ color: "var(--text-muted)" }}>
          {message.body}
        </p>
      </div>
    );
  }

  const isUser = message.role === "USER";
  const isAgent = message.role === "AGENT";
  const footer = isAgent
    ? `${message.user?.fullName ?? "Equipo"} · ${formatClock(message.createdAt)}`
    : isUser
      ? formatClock(message.createdAt)
      : `Bot · ${formatClock(message.createdAt)}`;

  return (
    <div className={`flex ${isUser ? "justify-start" : "justify-end"}`}>
      <div
        className="max-w-[80%] rounded-2xl px-4 py-2.5"
        style={{ background: isUser ? "var(--surface-2)" : isAgent ? "var(--info-soft)" : "var(--accent-soft)" }}
      >
        <p className="text-sm whitespace-pre-wrap">{message.body}</p>
        <p className="tnum mt-1 text-[10px]" style={{ color: "var(--text-subtle)" }}>
          {footer}
        </p>
      </div>
    </div>
  );
}
