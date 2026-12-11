import { appUrl } from "@/backend/utils/app-url";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MessageSquare, Pencil, Home } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { getLead } from "@/backend/services/sales/crm";
import { matchListingsForLead } from "@/backend/services/sales/listings";
import { toE164Argentina } from "@/backend/integrations/whatsapp";
import { formatMoney } from "@/shared/utils/money";
import { formatDate } from "@/shared/utils/dates";
import { leadDisplay } from "@/frontend/utils/display";
import {
  ACTIVITY_KIND_LABELS,
  LEAD_SOURCE_LABELS,
  LISTING_OPERATION_LABELS,
  HANDOFF_LEAD_STATUSES,
  type LeadStatus,
  type ActivityKind,
  type LeadSource,
  type ListingOperation,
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
} from "@/frontend/components/ui";
import { ActivityForm, ConvertPanel, StatusForm } from "./panels";
import { HandOffForm, ReturnForm } from "./closer-forms";

export const metadata: Metadata = { title: "Prospecto" };

export default async function ProspectoPage({
  params,
}: PageProps<"/prospectos/[id]">) {
  const session = await requireStaff();
  const { id } = await params;

  const lead = await getLead(session.orgId, id);
  if (!lead) notFound();

  const [matches, org, closing, conversation] = await Promise.all([
    matchListingsForLead(session.orgId, lead.id),
    db.organization.findUnique({ where: { id: session.orgId }, select: { slug: true } }),
    getClosingContext(session.orgId, lead.id),
    db.conversation.findFirst({
      where: { orgId: session.orgId, leadId: lead.id },
      select: { id: true },
    }),
  ]);
  const baseUrl = await appUrl();

  const d = leadDisplay(lead.status);
  const isClosed = lead.status === "WON" || lead.status === "LOST";
  const leadPhone = toE164Argentina(lead.phone);

  return (
    <>
      <Link
        href="/prospectos"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Prospectos
      </Link>

      <PageHeader
        title={lead.fullName}
        subtitle={`Consulto el ${formatDate(lead.createdAt)} por ${
          LEAD_SOURCE_LABELS[lead.source as LeadSource] ?? lead.source
        }`}
        action={
          <div className="flex items-center gap-2">
            <Badge tone={d.tone}>{d.label}</Badge>
            {conversation ? (
              <LinkButton href={`/conversaciones/${conversation.id}`} variant="secondary">
                <MessageSquare size={14} />
                Ver chat de WhatsApp
              </LinkButton>
            ) : null}
            <LinkButton href={`/prospectos/${lead.id}/editar`}>
              <Pencil size={14} />
              Editar
            </LinkButton>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="La consulta" />
            <CardBody className="space-y-4">
              {lead.message ? (
                <p className="text-sm whitespace-pre-wrap">{lead.message}</p>
              ) : (
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  Sin mensaje.
                </p>
              )}

              <dl
                className="grid grid-cols-2 gap-3 border-t pt-4 text-xs sm:grid-cols-3"
                style={{ borderColor: "var(--border)" }}
              >
                <Item label="Email" value={lead.email ?? "—"} />
                <Item label="Telefono" value={lead.phone ?? "—"} />
                <Item
                  label="Interes"
                  value={lead.interest === "RENT" ? "Alquiler" : "Compra"}
                />
                <Item
                  label="Presupuesto"
                  value={
                    lead.budgetCents
                      ? formatMoney(Number(lead.budgetCents), { hideDecimals: true })
                      : "—"
                  }
                />
                <Item
                  label="Unidad"
                  value={
                    lead.unit
                      ? `${lead.unit.property.name} ${lead.unit.label}`
                      : "sin asignar"
                  }
                />
                <Item
                  label="Contacto"
                  value={lead.contact?.displayName ?? "todavia no convertido"}
                />
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Bitacora"
              subtitle={`${lead.activities.length} registros`}
            />
            {lead.activities.length === 0 ? (
              <EmptyState
                title="Sin actividad registrada"
                description="Cada llamada y cada visita que quede anotada es lo que despues explica por que se gano o se perdio."
                icon={<MessageSquare size={26} />}
              />
            ) : (
              <CardBody className="space-y-4">
                {lead.activities.map((a) => (
                  <div
                    key={a.id}
                    className="border-b pb-4 last:border-0 last:pb-0"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-[13px] font-medium">{a.subject}</p>
                      <p className="tnum text-xs" style={{ color: "var(--text-subtle)" }}>
                        {formatDate(a.createdAt)}
                        {a.user ? ` · ${a.user.fullName}` : ""}
                      </p>
                    </div>
                    {a.body ? (
                      <p
                        className="mt-1 text-sm whitespace-pre-wrap"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {a.body}
                      </p>
                    ) : null}
                    <Badge tone="neutral">
                      {ACTIVITY_KIND_LABELS[a.kind as ActivityKind] ?? a.kind}
                    </Badge>
                  </div>
                ))}
              </CardBody>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <StatusForm leadId={lead.id} status={lead.status} />

          {lead.status !== "LOST" ? <CloserCard leadId={lead.id} ctx={closing} viewer={session} /> : null}

          {!isClosed || lead.status === "WON" ? (
            <ConvertPanel
              leadId={lead.id}
              alreadyConverted={lead.contactId !== null}
              contactName={lead.contact?.displayName ?? null}
              contactId={lead.contactId}
              unitId={lead.unitId}
            />
          ) : null}

          <Card>
            <CardHeader
              title="Propiedades sugeridas"
              subtitle={`${matches.length} publicaciones activas cruzan con la busqueda`}
            />
            {matches.length === 0 ? (
              <EmptyState
                title="Todavia no hay sugerencias"
                description="Cuando se publique algo compatible con lo que busca, aparece aca."
                icon={<Home size={24} />}
              />
            ) : (
              <CardBody className="space-y-3">
                {matches.map((m) => {
                  const publicUrl = `${baseUrl}/p/${org?.slug ?? ""}/${m.code}`;
                  return (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-xs last:border-0 last:pb-0"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <div>
                        <Link
                          href={`/publicaciones/${m.id}`}
                          className="text-[13px] font-medium hover:underline"
                        >
                          {m.title}
                        </Link>
                        <p style={{ color: "var(--text-muted)" }}>
                          {LISTING_OPERATION_LABELS[m.operation as ListingOperation]} ·{" "}
                          {m.neighborhood ?? m.city} ·{" "}
                          <Money>
                            {formatMoney(m.priceCents, { hideDecimals: true, currency: m.currency })}
                          </Money>
                        </p>
                      </div>
                      {leadPhone ? (
                        <a
                          href={`https://wa.me/${leadPhone}?text=${encodeURIComponent(
                            `Hola ${lead.fullName}, te paso esta propiedad que puede interesarte: ${m.title} - ${publicUrl}`,
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium text-white"
                          style={{ background: "var(--ok)" }}
                        >
                          <MessageSquare size={12} />
                          Enviar
                        </a>
                      ) : null}
                    </div>
                  );
                })}
              </CardBody>
            )}
          </Card>

          <ActivityForm leadId={lead.id} />
        </div>
      </div>
    </>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt style={{ color: "var(--text-subtle)" }}>{label}</dt>
      <dd className="tnum mt-0.5 font-medium">{value}</dd>
    </div>
  );
}

/** Quien participa del cierre de este prospecto, y si ya hay una operacion. */
async function getClosingContext(orgId: string, leadId: string) {
  const [lead, team, deal] = await Promise.all([
    db.lead.findFirst({
      where: { id: leadId, orgId },
      select: {
        status: true,
        handedOffAt: true,
        assignedTo: { select: { id: true, fullName: true } },
        closer: { select: { id: true, fullName: true } },
        listing: { select: { code: true, title: true, agent: { select: { fullName: true } } } },
      },
    }),
    db.user.findMany({
      where: { orgId, isActive: true, role: { in: ["AGENT", "MANAGER", "ADMIN"] } },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true },
    }),
    db.deal.findFirst({
      where: { orgId, leadId, status: { not: "FALLEN" } },
      orderBy: { createdAt: "desc" },
      select: { id: true, number: true, status: true, agent: { select: { fullName: true } } },
    }),
  ]);
  return { lead, team, deal };
}

const DEAL_STAGE: Record<string, string> = {
  RESERVED: "Reservada",
  SIGNED: "Boleto firmado",
  CLOSED: "Escriturada",
};

/**
 * El momento del closer, en dos pasos:
 *   1. El setter lleva al prospecto hasta calificarlo (visita u oferta) y se lo
 *      pasa a un closer con una nota. El closer recibe el aviso en su tablero.
 *   2. El closer negocia y registra la reserva: se abre la operacion con el
 *      prospecto, la publicacion, el captador y el closer ya cargados.
 * Si no esta para cerrar, el closer se lo devuelve al setter con el motivo.
 */
function CloserCard({
  leadId,
  ctx,
  viewer,
}: {
  leadId: string;
  ctx: Awaited<ReturnType<typeof getClosingContext>>;
  viewer: { userId: string; role: string };
}) {
  const lead = ctx.lead;
  const supervisor = viewer.role === "ADMIN" || viewer.role === "MANAGER";
  const isSetter = lead?.assignedTo?.id === viewer.userId;
  const isCloser = lead?.closer?.id === viewer.userId;
  const advanced = lead ? HANDOFF_LEAD_STATUSES.includes(lead.status as LeadStatus) : false;

  const people = [
    { role: "Setter", who: lead?.assignedTo?.fullName ?? "Sin asignar" },
    {
      role: "Closer",
      who: lead?.closer
        ? `${lead.closer.fullName}${lead.handedOffAt ? ` · desde el ${formatDate(lead.handedOffAt)}` : ""}`
        : "Todavia no",
    },
    {
      role: "Captador de la propiedad",
      who: lead?.listing
        ? `${lead.listing.agent?.fullName ?? "Sin agente"} (${lead.listing.code})`
        : "Se define al elegir la publicacion",
    },
  ];

  return (
    <Card>
      <CardHeader title="Cierre" subtitle="Setter → closer → reserva" />
      <CardBody className="space-y-4">
        <dl className="space-y-2 text-xs">
          {people.map((p) => (
            <div key={p.role} className="flex items-baseline justify-between gap-3">
              <dt style={{ color: "var(--text-muted)" }}>{p.role}</dt>
              <dd className="text-right font-medium">{p.who}</dd>
            </div>
          ))}
        </dl>

        {ctx.deal ? (
          <div className="rounded-lg border p-3 text-xs" style={{ borderColor: "var(--border)" }}>
            <p>
              Ya hay una operacion: <strong>{ctx.deal.number}</strong> ·{" "}
              {DEAL_STAGE[ctx.deal.status] ?? ctx.deal.status}
              {ctx.deal.agent ? ` · closer ${ctx.deal.agent.fullName}` : ""}
            </p>
            <Link
              href={`/operaciones/${ctx.deal.id}`}
              className="mt-1 inline-block font-semibold underline-offset-4 hover:underline"
              style={{ color: "var(--accent-text)" }}
            >
              Ver la operacion
            </Link>
          </div>
        ) : lead?.closer ? (
          isCloser || supervisor ? (
            <div className="space-y-3">
              <form action="/operaciones/nueva" method="get">
                <input type="hidden" name="leadId" value={leadId} />
                <input type="hidden" name="closer" value={lead.closer.id} />
                <button
                  type="submit"
                  className="w-full rounded-lg px-3 py-2 text-[13px] font-semibold text-white"
                  style={{ background: "var(--accent)" }}
                >
                  Registrar la reserva
                </button>
              </form>
              <ReturnForm leadId={leadId} />
              <p className="text-[11px] leading-relaxed" style={{ color: "var(--text-subtle)" }}>
                La operacion se abre con el prospecto, la publicacion, el captador y el closer ya
                cargados. El closer cobra su parte cuando se escritura.
              </p>
            </div>
          ) : (
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Esta en manos de {lead.closer.fullName} para el cierre.
            </p>
          )
        ) : isSetter || supervisor ? (
          advanced ? (
            <HandOffForm leadId={leadId} team={ctx.team.filter((u) => u.id !== lead?.assignedTo?.id)} />
          ) : (
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Cuando este calificado (con visita u oferta) se lo pasas a un closer desde aca.
            </p>
          )
        ) : (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Lo esta trabajando {lead?.assignedTo?.fullName ?? "el equipo"}.
          </p>
        )}
      </CardBody>
    </Card>
  );
}
