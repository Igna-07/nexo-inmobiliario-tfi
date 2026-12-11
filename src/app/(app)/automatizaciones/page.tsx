import type { Metadata } from "next";
import Link from "next/link";
import { Zap } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { getQueueStats } from "@/backend/services/messaging/dispatcher";
import { formatDate } from "@/shared/utils/dates";
import {
  AUDIENCE_LABELS,
  AUTOMATION_EVENT_LABELS,
  MESSAGE_STATUS_LABELS,
  type Audience,
  type AutomationEvent,
  type MessageStatus,
} from "@/shared/domain/automation-enums";
import {
  Alert,
  Badge,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
  type Tone,
} from "@/frontend/components/ui";
import { RunPanel } from "./run-panel";
import { RuleChannel, RuleToggle, MessageActions } from "./row-actions";

export const metadata: Metadata = { title: "Automatizaciones" };

const STATUS_TONES: Record<MessageStatus, Tone> = {
  PENDING: "neutral",
  SENDING: "info",
  SENT: "info",
  DELIVERED: "ok",
  READ: "ok",
  FAILED: "danger",
  CANCELLED: "neutral",
  SKIPPED: "neutral",
};

export default async function AutomatizacionesPage() {
  const session = await requireStaff();

  const [rules, stats, recent, whatsappActive, emailActive] = await Promise.all([
    db.automationRule.findMany({
      where: { orgId: session.orgId },
      orderBy: [{ event: "asc" }, { offsetDays: "asc" }],
    }),
    getQueueStats(session.orgId),
    db.outboundMessage.findMany({
      where: { orgId: session.orgId },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: {
        id: true,
        channel: true,
        toAddress: true,
        status: true,
        body: true,
        templateName: true,
        dedupeKey: true,
        lastError: true,
        scheduledFor: true,
        sentAt: true,
      },
    }),
    db.integration.findFirst({
      where: { orgId: session.orgId, provider: "WHATSAPP", isActive: true },
      select: { id: true },
    }),
    db.integration.findFirst({
      where: { orgId: session.orgId, provider: "EMAIL", isActive: true },
      select: { id: true },
    }),
  ]);

  const activeRules = rules.filter((r) => r.isActive).length;
  const whatsappRules = rules.filter(
    (r) => r.isActive && r.channel === "WHATSAPP",
  ).length;
  const emailRules = rules.filter((r) => r.isActive && r.channel === "EMAIL").length;

  return (
    <>
      <PageHeader
        title="Automatizaciones"
        subtitle="Que avisa el sistema solo, y que salio efectivamente"
      />

      {!whatsappActive && whatsappRules > 0 ? (
        <div className="mb-6">
          <Alert tone="danger" title="WhatsApp no esta configurado">
            Hay {whatsappRules} reglas activas que envian por WhatsApp. Los
            avisos se van a encolar y a fallar hasta que cargues las credenciales
            en <a href="/configuracion" className="underline">Configuracion</a>.
          </Alert>
        </div>
      ) : null}

      {!emailActive && emailRules > 0 ? (
        <div className="mb-6">
          <Alert tone="danger" title="El email no esta configurado">
            Hay {emailRules} reglas activas que envian por email. Los avisos se
            van a encolar y a fallar hasta que cargues Resend en{" "}
            <a href="/configuracion" className="underline">Configuracion</a>.
          </Alert>
        </div>
      ) : null}

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Reglas activas"
          value={activeRules}
          hint={`${rules.length} configuradas`}
          tone="accent"
        />
        <Stat
          label="En cola"
          value={stats.pending}
          hint="Esperando despacho"
          tone={stats.pending > 0 ? "warn" : "ok"}
        />
        <Stat
          label="Entregados"
          value={stats.delivered + stats.read}
          hint={`${stats.sent} enviados en total`}
          tone="ok"
        />
        <Stat
          label="Fallidos"
          value={stats.failed}
          hint={stats.failed > 0 ? "Revisar el detalle" : "Sin problemas"}
          tone={stats.failed > 0 ? "danger" : "ok"}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader
              title="Reglas"
              subtitle="Cuando avisa el sistema, a quien y por que canal"
              action={
                <Link
                  href="/automatizaciones/nueva"
                  className="text-xs font-semibold"
                  style={{ color: "var(--accent-text)" }}
                >
                  Nueva regla
                </Link>
              }
            />
            {rules.length === 0 ? (
              <EmptyState
                title="No hay reglas cargadas"
                icon={<Zap size={28} />}
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Regla</Th>
                    <Th>Cuando</Th>
                    <Th>A quien</Th>
                    <Th>Canal</Th>
                    <Th align="center">Estado</Th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((rule) => (
                    <Tr key={rule.id}>
                      <Td>
                        <Link
                          href={`/automatizaciones/${rule.id}`}
                          className="text-[13px] font-medium underline-offset-4 hover:underline"
                        >
                          {rule.name}
                        </Link>
                        <p
                          className="text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {AUTOMATION_EVENT_LABELS[
                            rule.event as AutomationEvent
                          ] ?? rule.event}
                        </p>
                      </Td>

                      <Td>
                        <span className="text-xs">
                          {rule.offsetDays === 0
                            ? "el mismo dia"
                            : rule.offsetDays < 0
                              ? `${Math.abs(rule.offsetDays)} dias antes`
                              : `${rule.offsetDays} dias despues`}
                        </span>
                        {rule.repeatEveryDays > 0 ? (
                          <p
                            className="text-xs"
                            style={{ color: "var(--text-subtle)" }}
                          >
                            repite cada {rule.repeatEveryDays} d, hasta{" "}
                            {rule.maxRepeats}
                          </p>
                        ) : null}
                      </Td>

                      <Td>
                        <span className="text-xs">
                          {AUDIENCE_LABELS[rule.audience as Audience] ??
                            rule.audience}
                        </span>
                      </Td>

                      <Td>
                        <RuleChannel
                          key={rule.channel}
                          ruleId={rule.id}
                          channel={rule.channel}
                          audience={rule.audience}
                        />
                      </Td>

                      <Td align="center">
                        <RuleToggle ruleId={rule.id} isActive={rule.isActive} />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
            <div
              className="border-t px-5 py-3 text-xs"
              style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
            >
              Todas las reglas envian entre las 9 y las 20, dias habiles. Un aviso
              de deuda de madrugada baja la calificacion de calidad del numero de
              WhatsApp y encarece todos los envios.
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Ultimos mensajes"
              subtitle={`${recent.length} mas recientes`}
            />
            {recent.length === 0 ? (
              <EmptyState
                title="Todavia no se genero ningun mensaje"
                description="Corre el motor desde el panel de la derecha."
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Evento</Th>
                    <Th>Destinatario</Th>
                    <Th>Contenido</Th>
                    <Th>Estado</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {recent.map((m) => {
                    const event = m.dedupeKey.split(":")[0] ?? "";
                    const status = m.status as MessageStatus;
                    return (
                      <Tr key={m.id}>
                        <Td>
                          <span className="text-xs font-medium">
                            {AUTOMATION_EVENT_LABELS[
                              event as AutomationEvent
                            ] ?? event}
                          </span>
                          <p
                            className="tnum text-xs"
                            style={{ color: "var(--text-subtle)" }}
                          >
                            {formatDate(m.sentAt ?? m.scheduledFor)}
                          </p>
                        </Td>

                        <Td>
                          <span className="tnum text-xs">
                            {m.channel === "IN_APP"
                              ? "equipo interno"
                              : m.toAddress}
                          </span>
                        </Td>

                        <Td>
                          <p className="max-w-md truncate text-xs">
                            {m.body ?? `plantilla ${m.templateName}`}
                          </p>
                          {m.lastError ? (
                            <p
                              className="max-w-md truncate text-xs"
                              style={{ color: "var(--danger)" }}
                            >
                              {m.lastError}
                            </p>
                          ) : null}
                        </Td>

                        <Td>
                          <Badge tone={STATUS_TONES[status] ?? "neutral"}>
                            {MESSAGE_STATUS_LABELS[status] ?? status}
                          </Badge>
                        </Td>

                        <Td align="right">
                          <MessageActions messageId={m.id} status={status} />
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        <div>
          <RunPanel />
        </div>
      </div>
    </>
  );
}
