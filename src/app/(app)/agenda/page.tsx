import { appUrl } from "@/backend/utils/app-url";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { calendarToken } from "@/backend/services/sales/calendar";
import {
  formatArgDateTime,
  listAgenda,
  listDoneAgenda,
  listOpenLeadsForAgenda,
  listOpenListingsForAgenda,
  listStaffUsers,
  toArgDateTimeLocal,
  type AgendaBuckets,
  type AgendaItem,
} from "@/backend/services/sales/agenda";
import { ACTIVITY_KIND_LABELS, type ActivityKind } from "@/shared/domain/enums";
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, cn } from "@/frontend/components/ui";
import { QuickAddForm } from "./quick-add-form";
import { ItemActions } from "./item-actions";
import { ResponsibleFilter } from "./responsible-filter";

export const metadata: Metadata = { title: "Agenda" };

const EMPTY_BUCKETS: AgendaBuckets = { overdue: [], today: [], next7: [], later: [] };

export default async function AgendaPage({ searchParams }: PageProps<"/agenda">) {
  const session = await requireStaff();
  const params = await searchParams;

  const kind = typeof params.tipo === "string" ? params.tipo : "todos";
  const mine = params.mias === "1";
  const userId = mine ? session.userId : typeof params.responsable === "string" ? params.responsable : "todos";
  // "Hechas" es la unica forma de volver atras una actividad cerrada por error:
  // la lista normal solo muestra pendientes.
  const done = params.estado === "hechas";

  const [buckets, doneItems, users, leads, listings, me] = await Promise.all([
    done ? EMPTY_BUCKETS : listAgenda(session.orgId, { kind, userId }),
    done ? listDoneAgenda(session.orgId, { kind, userId }) : [],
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
    if (done) p.set("estado", "hechas");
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

        <span className="mx-1 w-px self-stretch" style={{ background: "var(--border)" }} />

        <FilterLink active={!done} href={query({ estado: "" })}>
          Pendientes
        </FilterLink>
        <FilterLink active={done} href={query({ estado: "hechas" })}>
          Hechas
        </FilterLink>
      </div>

      {done ? (
        doneItems.length === 0 ? (
          <Card>
            <EmptyState
              title="Todavia no hay actividades hechas con ese filtro"
              icon={<CalendarDays size={28} />}
            />
          </Card>
        ) : (
          <Card>
            <CardHeader
              title="Hechas"
              subtitle="Las ultimas 100. Deshace o corregi la que se cerro por error"
            />
            <CardBody className="space-y-3">
              {doneItems.map((item) => (
                <ItemRow key={item.id} item={item} users={users} tone="neutral" done />
              ))}
            </CardBody>
          </Card>
        )
      ) : total === 0 ? (
        <Card>
          <EmptyState
            title="No hay actividades pendientes con ese filtro"
            description="Agenda una visita, llamada o tarea arriba."
            icon={<CalendarDays size={28} />}
          />
        </Card>
      ) : (
        <div className="space-y-6">
          <Bucket title="Vencidas" items={buckets.overdue} tone="danger" users={users} />
          <Bucket title="Hoy" items={buckets.today} tone="warn" users={users} />
          <Bucket title="Proximos 7 dias" items={buckets.next7} tone="info" users={users} />
          <Bucket title="Mas adelante" items={buckets.later} tone="neutral" users={users} />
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

type BucketTone = "danger" | "warn" | "info" | "neutral";

const TONE_COLOR: Record<BucketTone, string> = {
  danger: "var(--danger)",
  warn: "var(--warn)",
  info: "var(--info)",
  neutral: "var(--text-muted)",
};

function Bucket({
  title,
  items,
  tone,
  users,
}: {
  title: string;
  items: AgendaItem[];
  tone: BucketTone;
  users: { id: string; fullName: string }[];
}) {
  if (items.length === 0) return null;

  return (
    <Card>
      <CardHeader
        title={<span style={{ color: TONE_COLOR[tone] }}>{title}</span>}
        subtitle={`${items.length} ${items.length === 1 ? "actividad" : "actividades"}`}
      />
      <CardBody className="space-y-3">
        {items.map((item) => (
          <ItemRow key={item.id} item={item} users={users} tone={tone} />
        ))}
      </CardBody>
    </Card>
  );
}

/**
 * Una actividad de la lista con sus acciones. El valor del campo fecha y hora
 * se arma aca (en el servidor) para que el formulario de edicion no tenga que
 * mirar el reloj del navegador.
 */
function ItemRow({
  item,
  users,
  tone,
  done = false,
}: {
  item: AgendaItem;
  users: { id: string; fullName: string }[];
  tone: BucketTone;
  done?: boolean;
}) {
  return (
    <div
      className="flex flex-wrap items-start justify-between gap-3 border-b pb-3 last:border-0 last:pb-0"
      style={{ borderColor: "var(--border)" }}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">{ACTIVITY_KIND_LABELS[item.kind]}</Badge>
          <span className="tnum text-xs" style={{ color: TONE_COLOR[tone] }}>
            {formatArgDateTime(item.dueAt)}
          </span>
          {item.userName ? (
            <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
              · {item.userName}
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-sm font-medium">{item.subject}</p>
        {item.body ? (
          <p className="mt-0.5 text-xs whitespace-pre-wrap" style={{ color: "var(--text-muted)" }}>
            {item.body}
          </p>
        ) : null}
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

      <ItemActions
        item={{
          id: item.id,
          kind: item.kind,
          subject: item.subject,
          body: item.body,
          dueAtLocal: toArgDateTimeLocal(item.dueAt),
          userId: item.userId,
        }}
        users={
          // El responsable actual puede estar desactivado y no estar en la
          // lista: sin el, el select mostraria a otro y guardar le pasaria la
          // actividad sin que nadie lo pida.
          item.userId && !users.some((u) => u.id === item.userId)
            ? [{ id: item.userId, fullName: item.userName ?? "Responsable actual" }, ...users]
            : users
        }
        done={done}
      />
    </div>
  );
}
