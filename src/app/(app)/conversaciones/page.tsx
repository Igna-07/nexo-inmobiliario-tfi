import type { Metadata } from "next";
import { MessagesSquare } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { canSuperviseChats } from "@/shared/domain/automation-enums";
import { getTeamInboxStats } from "@/backend/services/messaging/inbox";
import { EmptyState, PageHeader } from "@/frontend/components/ui";
import { InboxList } from "./inbox-list";
import { TeamStrip } from "./team-strip";
import { LiveRefresh } from "./live-refresh";
import { parseFiltro, str } from "./query";

export const metadata: Metadata = { title: "Conversaciones" };

/**
 * Bandeja de WhatsApp, estilo WhatsApp Web: lista a la izquierda, chat a la
 * derecha. Sin conversacion elegida, el panel derecho solo aparece en
 * pantallas grandes (en el celular la lista ocupa todo).
 */
export default async function ConversacionesPage({
  searchParams,
}: PageProps<"/conversaciones">) {
  const session = await requireStaff();
  const sp = await searchParams;
  const filtro = parseFiltro(sp.filtro, session.role);
  const agente = str(sp.agente);
  const q = str(sp.q);
  const now = new Date();

  const supervisor = canSuperviseChats(session.role);
  const stats = supervisor ? await getTeamInboxStats(session.orgId, now) : [];

  return (
    <>
      <PageHeader
        title="Conversaciones"
        subtitle="Bandeja de WhatsApp del equipo"
        action={<LiveRefresh />}
      />

      {supervisor ? <TeamStrip stats={stats} now={now} /> : null}

      <div
        className="flex overflow-hidden rounded-2xl border"
        style={{ borderColor: "var(--border)", height: "calc(100dvh - 15rem)", minHeight: 480 }}
      >
        <div className="w-full lg:w-[320px] lg:shrink-0 lg:border-r" style={{ borderColor: "var(--border)" }}>
          <InboxList
            session={session}
            filtro={filtro}
            agente={agente}
            q={q}
            basePath="/conversaciones"
            now={now}
          />
        </div>

        <div className="hidden flex-1 items-center justify-center lg:flex">
          <EmptyState
            title="Elegi una conversacion"
            description="Selecciona un chat de la lista para verlo aca."
            icon={<MessagesSquare size={28} />}
          />
        </div>
      </div>
    </>
  );
}
