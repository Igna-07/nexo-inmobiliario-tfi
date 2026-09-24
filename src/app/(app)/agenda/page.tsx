import { appUrl } from "@/lib/app-url";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { calendarToken } from "@/lib/services/calendar";
import {
  formatArgDateTime,
  listAgenda,
  listOpenLeadsForAgenda,
  listOpenListingsForAgenda,
  listStaffUsers,
  type AgendaItem,
} from "@/lib/services/agenda";
import { ACTIVITY_KIND_LABELS, type ActivityKind } from "@/lib/domain/enums";
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, cn } from "@/components/ui";
import { QuickAddForm } from "./quick-add-form";
import { MarkDoneButton } from "./mark-done-button";
import { ResponsibleFilter } from "./responsible-filter";

export const metadata: Metadata = { title: "Agenda" };

export default async function AgendaPage({ searchParams }: PageProps<"/agenda">) {
  const session = await requireStaff();
  const params = await searchParams;

  const kind = typeof params.tipo === "string" ? params.tipo : "todos";
  const mine = params.mias === "1";
  const userId = mine ? session.userId : typeof params.responsable === "string" ? params.responsable : "todos";

  const [buckets, users, leads, listings, me] = await Promise.all([
    listAgenda(session.orgId, { kind, userId }),
    listStaffUsers(session.orgId),
    listOpenLeadsForAgenda(session.orgId),
    listOpenListingsForAgenda(session.orgId),
    db.user.findUnique({ where: { id: session.userId }, select: { sessionsRevokedAt: true } }),
  ]);

  // Link de suscripcion para el calendario del celular (Google, Outlook, iPhone).
  const feedUrl = `${await appUrl()}/api/agenda/${calendarToken(session.userId, me?.sessionsRevokedAt ?? null)}.ics`;

  const total =
    buckets.overdue.length + buckets.today.length + buckets.next7.length + buckets.later.length;

  const query = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    if (kind !== "todos") p.set("tipo", kind);
    if (mine) p.set("mias", "1");
    else if (userId !== "todos") p.set("responsable", userId);
    for (const [k, v] of Object.entries(extra)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    return `/agenda?${p.toString()}`;
  };

  return (
    <>
      <PageHeader title="Agenda" subtitle="Visitas, llamadas y tareas del equipo" />

      <Card className="mb-6">
        <CardHeader title="Agendar" />
        <CardBody>
          <QuickAddForm users={users} leads={leads} listings={listings} defaultUserId={session.userId} />
        </CardBody>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <FilterLink active={kind === "todos"} href={query({ tipo: "" })}>
          Todos los tipos
        </FilterLink>
        {(["VISIT", "CALL", "TASK", "MEETING", "WHATSAPP", "EMAIL", "NOTE"] as ActivityKind[]).map((k) => (
          <FilterLink key={k} active={kind === k} href={query({ tipo: k })}>
            {ACTIVITY_KIND_LABELS[k]}
          </FilterLink>
        ))}

        <span className="mx-1 w-px self-stretch" style={{ background: "var(--border)" }} />

        <FilterLink active={mine} href={mine ? query({ mias: "" }) : "/agenda?mias=1"}>
          Solo mias
        </FilterLink>
        {!mine ? (
          <ResponsibleFilter
            users={users}
            userId={userId}
            baseHref={query({ responsable: "" }).replace(/&?responsable=[^&]*/, "")}
          />
        ) : null}
      </div>

      {total === 0 ? (
        <Card>
          <EmptyState
            title="No hay actividades pendientes con ese filtro"
            description="Agenda una visita, llamada o tarea arriba."
            icon={<CalendarDays size={28} />}
          />
        </Card>
      ) : (
        <div className="space-y-6">
          <Bucket title="Vencidas" items={buckets.overdue} tone="danger" />
          <Bucket title="Hoy" items={buckets.today} tone="warn" />
          <Bucket title="Proximos 7 dias" items={buckets.next7} tone="info" />
          <Bucket title="Mas adelante" items={buckets.later} tone="neutral" />
        </div>
      )}

      <Card className="mt-6">
        <CardHeader
          title="Tu agenda en el celular"
          subtitle="Tus pendientes aparecen solos en Google Calendar, Outlook o el iPhone"
        />
        <CardBody className="space-y-2 text-xs" >
          <input
            readOnly
            value={feedUrl}
            aria-label="Link de suscripcion al calendario"
            className="w-full rounded-lg border bg-transparent px-3 py-2 font-mono text-[11px]"
            style={{ borderColor: "var(--border-strong)" }}
          />
          <p style={{ color: "var(--text-muted)" }}>
            En Google Calendar: Otros calendarios, +, Desde URL, y pega este link. Es personal: quien
            lo tenga ve tu agenda. Si se filtra, restablecer tu contrasena lo invalida.
          </p>
        </CardBody>
      </Card>
    </>
  );
}

function FilterLink({
  active,
  href,
  children,
}: {
  active: boolean;
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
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
      {children}
    </Link>
  );
}

function Bucket({
  title,
  items,
  tone,
}: {
  title: string;
  items: AgendaItem[];
  tone: "danger" | "warn" | "info" | "neutral";
}) {
  if (items.length === 0) return null;

  const toneColor = {
    danger: "var(--danger)",
    warn: "var(--warn)",
    info: "var(--info)",
    neutral: "var(--text-muted)",
  }[tone];

  return (
    <Card>
      <CardHeader
        title={<span style={{ color: toneColor }}>{title}</span>}
        subtitle={`${items.length} ${items.length === 1 ? "actividad" : "actividades"}`}
      />
      <CardBody className="space-y-3">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-3 border-b pb-3 last:border-0 last:pb-0"
            style={{ borderColor: "var(--border)" }}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="neutral">{ACTIVITY_KIND_LABELS[item.kind]}</Badge>
                <span className="tnum text-xs" style={{ color: toneColor }}>
                  {formatArgDateTime(item.dueAt)}
                </span>
                {item.userName ? (
                  <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                    · {item.userName}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm font-medium">{item.subject}</p>
              <div className="mt-0.5 flex flex-wrap gap-3 text-xs" style={{ color: "var(--text-muted)" }}>
                {item.leadId ? (
                  <Link href={`/prospectos/${item.leadId}`} className="hover:underline">
                    Prospecto: {item.leadName}
                  </Link>
                ) : null}
                {item.contactId ? (
                  <Link href={`/contactos/${item.contactId}`} className="hover:underline">
                    Contacto: {item.contactName}
                  </Link>
                ) : null}
                {item.listingId ? (
                  <Link href={`/publicaciones/${item.listingId}`} className="hover:underline">
                    Publicacion: {item.listingLabel}
                  </Link>
                ) : null}
              </div>
            </div>

            <MarkDoneButton activityId={item.id} />
          </div>
        ))}
      </CardBody>
    </Card>
  );
}
