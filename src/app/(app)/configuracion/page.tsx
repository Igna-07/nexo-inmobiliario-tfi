import { appUrl } from "@/backend/utils/app-url";
import type { Metadata } from "next";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { listIntegrations } from "@/backend/integrations/registry";
import {
  INTEGRATION_PROVIDERS,
  type IntegrationProvider,
} from "@/shared/domain/automation-enums";
import { formatDate } from "@/shared/utils/dates";
import { Alert, Card, CardBody, CardHeader, PageHeader } from "@/frontend/components/ui";
import { IntegrationCard, type IntegrationState } from "./integration-card";
import { OrgDefaultsForm } from "./org-form";

export const metadata: Metadata = { title: "Configuracion" };

/** Integraciones que ya tienen formulario. El resto queda para fases siguientes. */
const CONFIGURABLE: IntegrationProvider[] = [
  "WHATSAPP",
  "OPENAI",
  "MERCADOPAGO",
  "ARCA",
  "EMAIL",
];

export default async function ConfiguracionPage() {
  const session = await requireStaff();
  const isAdmin = session.role === "ADMIN";

  const [org, integrations, series] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: session.orgId } }),
    listIntegrations(session.orgId),
    db.numberSeries.findMany({
      where: { orgId: session.orgId },
      orderBy: { kind: "asc" },
    }),
  ]);

  // Se necesita saber si hay secretos guardados, pero sin traerlos: se consulta
  // solo la presencia del campo cifrado.
  const withSecrets = await db.integration.findMany({
    where: { orgId: session.orgId },
    select: { provider: true, secretsEncrypted: true },
  });
  const hasSecrets = new Set(
    withSecrets.filter((i) => i.secretsEncrypted).map((i) => i.provider),
  );

  const byProvider = new Map(integrations.map((i) => [i.provider, i]));

  // La URL del webhook se arma con el host real de la peticion: en desarrollo es
  // localhost y en produccion el dominio, y pegarla mal en Meta es un error
  // silencioso que solo se descubre cuando ningun mensaje llega.
  const webhookUrl = `${await appUrl()}/api/webhooks/whatsapp`;

  const cards: IntegrationState[] = CONFIGURABLE.map((provider) => {
    const existing = byProvider.get(provider);
    return {
      id: existing?.id ?? null,
      provider,
      isActive: existing?.isActive ?? false,
      config: existing?.config ?? {},
      hasSecrets: hasSecrets.has(provider),
      lastCheckAt: existing?.lastCheckAt
        ? formatDate(existing.lastCheckAt)
        : null,
      lastCheckOk: existing?.lastCheckOk ?? null,
      lastCheckError: existing?.lastCheckError ?? null,
    };
  });

  const pending = CONFIGURABLE.filter((p) => !byProvider.get(p)?.isActive);

  return (
    <>
      <PageHeader
        title="Configuracion"
        subtitle="Datos de la inmobiliaria, integraciones y numeradores"
      />

      {!isAdmin ? (
        <div className="mb-6">
          <Alert tone="warn" title="Solo lectura">
            Las integraciones las puede modificar un usuario con rol
            Administrador. Quien carga la credencial de WhatsApp o la clave de
            OpenAI puede generar gasto real y hablar en nombre de la
            inmobiliaria.
          </Alert>
        </div>
      ) : null}

      {pending.length > 0 ? (
        <div className="mb-6">
          <Alert tone="info" title="Integraciones sin activar">
            Faltan {pending.length} de {CONFIGURABLE.length}. Sin WhatsApp los
            avisos automaticos se encolan pero no salen; sin OpenAI el bot no
            responde.
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {cards.map((card) => (
            <IntegrationCard
              key={card.provider}
              integration={card}
              webhookUrl={webhookUrl}
            />
          ))}
        </div>

        <div className="space-y-6">
          <OrgDefaultsForm
            initial={{
              name: org.name,
              taxId: org.taxId ?? "",
              rpaNumber: org.rpaNumber ?? "",
              email: org.email ?? "",
              phone: org.phone ?? "",
              addressLine: org.addressLine ?? "",
              city: org.city ?? "",
              province: org.province ?? "",
              defaultCommissionRate: String(org.defaultCommissionRate * 100),
              defaultPunitiveRate: String(org.defaultPunitiveRate * 100),
              defaultGraceDays: String(org.defaultGraceDays),
              defaultDueDay: String(org.defaultDueDay),
              defaultCaptorSharePct: String(org.defaultCaptorSharePct * 100),
              defaultCloserSharePct: String(org.defaultCloserSharePct * 100),
            }}
            canEdit={isAdmin}
          />

          <Card>
            <CardHeader
              title="Numeradores"
              subtitle="Series correlativas de cada comprobante"
            />
            <CardBody>
              <ul className="space-y-2 text-xs">
                {series.map((s) => (
                  <li key={s.id} className="flex items-baseline justify-between gap-3">
                    <span style={{ color: "var(--text-muted)" }}>{s.kind}</span>
                    <span className="tnum font-medium">
                      {s.prefix}
                      {String(s.next).padStart(s.padding, "0")}
                    </span>
                  </li>
                ))}
              </ul>
              <p
                className="mt-4 border-t pt-3 text-xs"
                style={{ borderColor: "var(--border)", color: "var(--text-subtle)" }}
              >
                Se muestra el proximo numero de cada serie. No se pueden editar a
                mano: los comprobantes que mueven fondos de terceros no pueden
                tener huecos ni repetidos.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Integraciones futuras" />
            <CardBody>
              <ul className="space-y-2 text-xs">
                {INTEGRATION_PROVIDERS.filter(
                  (p) => !CONFIGURABLE.includes(p),
                ).map((p) => (
                  <li key={p} style={{ color: "var(--text-muted)" }}>
                    {p}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs" style={{ color: "var(--text-subtle)" }}>
                Publicacion en portales y email saliente se configuran en fases
                posteriores.
              </p>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
