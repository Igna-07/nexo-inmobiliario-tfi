"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { CheckCircle2, Plug, Save, XCircle } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
} from "@/frontend/components/ui";
import {
  INTEGRATION_DESCRIPTIONS,
  INTEGRATION_LABELS,
  type IntegrationProvider,
} from "@/shared/domain/automation-enums";
import {
  saveIntegrationAction,
  testIntegrationAction,
  type ConfigState,
} from "@/backend/actions/configuracion";

export interface IntegrationState {
  id: string | null;
  provider: IntegrationProvider;
  isActive: boolean;
  config: Record<string, unknown>;
  hasSecrets: boolean;
  lastCheckAt: string | null;
  lastCheckOk: boolean | null;
  lastCheckError: string | null;
}

/**
 * Tarjeta de configuracion de una integracion.
 *
 * Los secretos NUNCA se muestran, ni enmascarados con su valor real: el campo
 * llega vacio con un texto de ayuda que aclara que dejarlo asi conserva el
 * actual. Enviar el secreto al navegador para mostrarlo tachado seria enviarlo
 * igual, y cualquiera con la consola abierta podria leerlo.
 */
export function IntegrationCard({
  integration,
  webhookUrl,
}: {
  integration: IntegrationState;
  webhookUrl: string;
}) {
  const [state, formAction] = useActionState<ConfigState, FormData>(
    saveIntegrationAction,
    {},
  );
  const [testState, testAction] = useActionState<ConfigState, FormData>(
    testIntegrationAction,
    {},
  );
  const [active, setActive] = useState(integration.isActive);

  const cfg = integration.config;
  const str = (key: string) =>
    typeof cfg[key] === "string" ? (cfg[key] as string) : "";
  const num = (key: string, fallback: number) =>
    typeof cfg[key] === "number" ? String(cfg[key]) : String(fallback);

  const testable =
    integration.provider === "WHATSAPP" ||
    integration.provider === "OPENAI" ||
    integration.provider === "EMAIL";

  return (
    <Card>
      <CardHeader
        title={INTEGRATION_LABELS[integration.provider]}
        subtitle={INTEGRATION_DESCRIPTIONS[integration.provider]}
        action={
          <div className="flex items-center gap-2">
            {integration.lastCheckOk === true ? (
              <Badge tone="ok">
                <CheckCircle2 size={11} />
                Verificada
              </Badge>
            ) : integration.lastCheckOk === false ? (
              <Badge tone="danger">
                <XCircle size={11} />
                Con error
              </Badge>
            ) : integration.hasSecrets ? (
              <Badge tone="warn">Sin probar</Badge>
            ) : (
              <Badge tone="neutral">Sin configurar</Badge>
            )}
            <Badge tone={integration.isActive ? "accent" : "neutral"}>
              {integration.isActive ? "Activa" : "Inactiva"}
            </Badge>
          </div>
        }
      />

      <CardBody className="space-y-4">
        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
        {state.ok && state.message ? (
          <Alert tone="ok">{state.message}</Alert>
        ) : null}
        {testState.error ? (
          <Alert tone="danger" title="La prueba de conexion fallo">
            {testState.error}
          </Alert>
        ) : null}
        {testState.ok && testState.message ? (
          <Alert tone="ok" title="Conexion correcta">
            {testState.message}
          </Alert>
        ) : null}

        {integration.lastCheckError && !testState.error ? (
          <Alert tone="warn" title="Ultimo error registrado">
            {integration.lastCheckError}
          </Alert>
        ) : null}

        <form
          id={`form-${integration.provider}`}
          action={formAction}
          className="space-y-4"
        >
          <input type="hidden" name="provider" value={integration.provider} />

          {integration.provider === "WHATSAPP" ? (
            <>
              <Alert tone="info">
                Pega esta URL como webhook en la app de Meta:
                <br />
                <code className="tnum text-xs break-all">{webhookUrl}</code>
              </Alert>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="ID del numero de telefono"
                  hint="No es el numero: es el phone_number_id de Meta"
                >
                  <Input
                    name="phoneNumberId"
                    defaultValue={str("phoneNumberId")}
                    placeholder="123456789012345"
                  />
                </Field>
                <Field label="ID de la cuenta de WhatsApp Business">
                  <Input
                    name="businessAccountId"
                    defaultValue={str("businessAccountId")}
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Numero visible" hint="Solo para mostrarlo aca">
                  <Input
                    name="displayPhone"
                    defaultValue={str("displayPhone")}
                    placeholder="+54 11 5555-1234"
                  />
                </Field>
                <Field label="Version de la Graph API" hint="Por defecto v21.0">
                  <Input name="apiVersion" defaultValue={str("apiVersion")} placeholder="v21.0" />
                </Field>
              </div>

              <SecretField
                label="Token de acceso permanente"
                name="accessToken"
                hasValue={integration.hasSecrets}
                hint="Del usuario de sistema de Meta. Empieza con EAA..."
              />
              <SecretField
                label="Token de verificacion del webhook"
                name="verifyToken"
                hasValue={integration.hasSecrets}
                hint="Lo elegis vos. Tiene que coincidir con lo que cargues en Meta."
              />
              <SecretField
                label="Secreto de la app"
                name="appSecret"
                hasValue={integration.hasSecrets}
                hint="Obligatorio: sin el, los mensajes que llegan se descartan porque no se puede verificar que vengan de Meta."
              />
            </>
          ) : null}

          {integration.provider === "OPENAI" ? (
            <>
              <SecretField
                label="API key"
                name="apiKey"
                hasValue={integration.hasSecrets}
                hint="Empieza con sk-..."
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Modelo" hint="gpt-4o-mini alcanza para el bot y es el mas barato">
                  <Select name="model" defaultValue={str("model") || "gpt-4o-mini"}>
                    <option value="gpt-4o-mini">gpt-4o-mini (recomendado)</option>
                    <option value="gpt-4o">gpt-4o (mas caro)</option>
                  </Select>
                </Field>
                <Field
                  label="Tope de tokens por respuesta"
                  hint="400 equivale a un WhatsApp largo"
                >
                  <Input
                    name="maxOutputTokens"
                    defaultValue={num("maxOutputTokens", 400)}
                    inputMode="numeric"
                  />
                </Field>
              </div>
              <SecretField
                label="Organizacion"
                name="organization"
                hasValue={integration.hasSecrets}
                hint="Opcional, si facturas por proyecto."
              />
            </>
          ) : null}

          {integration.provider === "MERCADOPAGO" ? (
            <>
              <SecretField
                label="Access token"
                name="accessToken"
                hasValue={integration.hasSecrets}
                hint="De produccion o de prueba, segun corresponda."
              />
              <Field label="Public key">
                <Input name="publicKey" defaultValue={str("publicKey")} />
              </Field>
              <SecretField
                label="Secreto del webhook"
                name="webhookSecret"
                hasValue={integration.hasSecrets}
              />
              <Toggle
                name="useSubscriptions"
                label="Habilitar debito automatico"
                description="Usa la API de Suscripciones para cobrar el alquiler sin intervencion."
                defaultChecked={cfg.useSubscriptions === true}
              />
            </>
          ) : null}

          {integration.provider === "ARCA" ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="CUIT">
                  <Input name="cuit" defaultValue={str("cuit")} inputMode="numeric" />
                </Field>
                <Field label="Punto de venta">
                  <Input
                    name="salesPoint"
                    defaultValue={num("salesPoint", 1)}
                    inputMode="numeric"
                  />
                </Field>
              </div>
              <Toggle
                name="homologation"
                label="Ambiente de homologacion"
                description="Mientras este marcado, los comprobantes NO tienen validez fiscal."
                defaultChecked={cfg.homologation !== false}
              />
              <SecretField
                label="Certificado (PEM)"
                name="certificatePem"
                hasValue={integration.hasSecrets}
                multiline
              />
              <SecretField
                label="Clave privada (PEM)"
                name="privateKeyPem"
                hasValue={integration.hasSecrets}
                multiline
              />
            </>
          ) : null}

          {integration.provider === "EMAIL" ? (
            <>
              <Alert tone="info">
                Los avisos salen por Resend (gratis hasta 3.000 por mes). Crea la
                cuenta en resend.com, verifica el dominio de la inmobiliaria y
                pega aca una API key con permiso de envio.
              </Alert>
              <SecretField
                label="API key de Resend"
                name="apiKey"
                hasValue={integration.hasSecrets}
                hint="Empieza con re_..."
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Remitente" hint="Del dominio verificado en Resend">
                  <Input
                    name="fromAddress"
                    type="email"
                    defaultValue={str("fromAddress")}
                    placeholder="avisos@tuinmobiliaria.com.ar"
                  />
                </Field>
                <Field label="Nombre del remitente" hint="Por defecto, el de la inmobiliaria">
                  <Input name="fromName" defaultValue={str("fromName")} />
                </Field>
              </div>
              <Field label="Respuestas a" hint="Opcional: a donde llegan si el inquilino responde">
                <Input
                  name="replyTo"
                  type="email"
                  defaultValue={str("replyTo")}
                  placeholder="administracion@tuinmobiliaria.com.ar"
                />
              </Field>
            </>
          ) : null}

          <Toggle
            name="isActive"
            label="Integracion activa"
            description="Mientras este apagada, el sistema no la usa."
            checked={active}
            onChange={setActive}
          />
        </form>

        {/*
          Los dos botones viven FUERA del formulario principal: anidar un <form>
          dentro de otro no es HTML valido, y probar la conexion no tiene que
          enviar los campos a medio editar. El boton de guardar se asocia al
          formulario por su id con el atributo `form`, que es justamente para
          esto.
        */}
        <div className="flex items-center justify-end gap-3 pt-1">
          {testable && integration.id ? (
            <form action={testAction}>
              <input type="hidden" name="provider" value={integration.provider} />
              <input type="hidden" name="integrationId" value={integration.id} />
              <TestSubmit />
            </form>
          ) : null}
          <SaveButton formId={`form-${integration.provider}`} />
        </div>
      </CardBody>
    </Card>
  );
}

/**
 * Campo de secreto.
 *
 * Vacio siempre. El texto de ayuda explica que dejarlo asi conserva el valor
 * guardado, que es lo que la mayoria de la gente quiere al editar otra cosa.
 */
function SecretField({
  label,
  name,
  hasValue,
  hint,
  multiline,
}: {
  label: string;
  name: string;
  hasValue: boolean;
  hint?: string;
  multiline?: boolean;
}) {
  const helper = hasValue
    ? `Ya hay un valor guardado. Dejalo vacio para conservarlo.${hint ? ` ${hint}` : ""}`
    : hint;

  return (
    <Field label={label} hint={helper}>
      {multiline ? (
        <textarea
          name={name}
          rows={4}
          placeholder={hasValue ? "•••••• (guardado)" : "-----BEGIN CERTIFICATE-----"}
          className="block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 font-mono text-xs placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
          style={{ borderColor: "var(--border-strong)" }}
        />
      ) : (
        <Input
          name={name}
          type="password"
          autoComplete="off"
          placeholder={hasValue ? "•••••• (guardado)" : ""}
        />
      )}
    </Field>
  );
}

function Toggle({
  name,
  label,
  description,
  checked,
  defaultChecked,
  onChange,
}: {
  name: string;
  label: string;
  description: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (v: boolean) => void;
}) {
  const controlled = checked !== undefined;
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        name={name}
        className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
        {...(controlled
          ? { checked, onChange: (e) => onChange?.(e.target.checked) }
          : { defaultChecked })}
      />
      <span>
        <span className="block text-[13px] font-medium">{label}</span>
        <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
          {description}
        </span>
      </span>
    </label>
  );
}

/**
 * Boton de guardar.
 *
 * `useFormStatus` solo lee el estado del formulario que CONTIENE al componente.
 * Como este boton esta fuera del formulario (asociado por el atributo `form`),
 * no puede usarlo y muestra siempre el mismo texto. Es una limitacion conocida
 * del hook y el precio de no anidar formularios, que seria HTML invalido.
 */
function SaveButton({ formId }: { formId: string }) {
  return (
    <Button type="submit" form={formId}>
      <Save size={14} />
      Guardar
    </Button>
  );
}

function TestSubmit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="secondary" disabled={pending}>
      <Plug size={14} />
      {pending ? "Probando..." : "Probar conexion"}
    </Button>
  );
}
