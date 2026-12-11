"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Card, CardBody, Field, Input, Select, inputClasses } from "@/frontend/components/ui";
import {
  AUDIENCE_LABELS,
  AUTOMATION_EVENT_LABELS,
  CHANNEL_LABELS,
  EVENT_VARIABLES,
  WIRED_EVENTS,
  type Audience,
  type AutomationEvent,
} from "@/shared/domain/automation-enums";
import { saveRuleAction, type AutomationState } from "@/backend/actions/automatizaciones";

export interface RuleValues {
  ruleId: string;
  name: string;
  event: string;
  audience: string;
  channel: string;
  offsetDays: number;
  repeatEveryDays: number;
  maxRepeats: number;
  sendAfterHour: number;
  sendBeforeHour: number;
  sendOnWeekends: boolean;
  bodyTemplate: string;
  templateName: string;
}

/** Valores de ejemplo para la vista previa del mensaje. */
const SAMPLE: Record<string, string> = {
  nombre: "Lucia",
  nombreCompleto: "Medina, Lucia",
  propiedad: "Edificio Cabildo 2 A",
  periodo: "octubre 2026",
  importe: "$ 1.237.900,08",
  vencimiento: "10/10/2026",
  contrato: "CTR-000005",
  cuota: "CUO-000120",
  indice: "ICL",
  alquilerActual: "$ 1.117.900,08",
  fecha: "01/11/2026",
  recibo: "REC-000107",
  numero: "LIQ-000012",
  reclamo: "Perdida en el calefon",
};

const render = (body: string) =>
  body.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => SAMPLE[k] ?? m);

/**
 * Editor de una regla de aviso: cuando se dispara, a quien, por donde y con
 * que texto. La vista previa muestra el mensaje tal como le llegaria a alguien.
 */
export function RuleForm({ initial }: { initial: RuleValues }) {
  const [state, formAction, pending] = useActionState<AutomationState, FormData>(saveRuleAction, {});
  const [event, setEvent] = useState(initial.event as AutomationEvent);
  const [body, setBody] = useState(initial.bodyTemplate);
  const [audience, setAudience] = useState(initial.audience);
  const [repeat, setRepeat] = useState(initial.repeatEveryDays);
  const variables = EVENT_VARIABLES[event] ?? [];

  return (
    <form action={formAction} className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <input type="hidden" name="ruleId" value={initial.ruleId} />

      <Card>
        <CardBody className="space-y-4">
          {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

          <Field label="Nombre">
            <Input name="name" defaultValue={initial.name} required />
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Cuando">
              <Select name="event" value={event} onChange={(e) => setEvent(e.target.value as AutomationEvent)}>
                {WIRED_EVENTS.map((e) => (
                  <option key={e} value={e}>
                    {AUTOMATION_EVENT_LABELS[e]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="A quien">
              <Select name="audience" value={audience} onChange={(e) => setAudience(e.target.value)}>
                {(Object.keys(AUDIENCE_LABELS) as Audience[]).map((a) => (
                  <option key={a} value={a}>
                    {AUDIENCE_LABELS[a]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Por donde">
              <Select name="channel" defaultValue={initial.channel}>
                <option value="WHATSAPP">{CHANNEL_LABELS.WHATSAPP}</option>
                <option value="EMAIL">{CHANNEL_LABELS.EMAIL}</option>
                {audience === "STAFF" ? <option value="IN_APP">{CHANNEL_LABELS.IN_APP}</option> : null}
              </Select>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Dias respecto del hecho" hint="Negativo = antes. -5 avisa cinco dias antes">
              <Input name="offsetDays" type="number" min={-120} max={120} defaultValue={initial.offsetDays} />
            </Field>
            <Field label="Repetir cada (dias)" hint="0 = una sola vez">
              <Input
                name="repeatEveryDays"
                type="number"
                min={0}
                max={60}
                value={repeat}
                onChange={(e) => setRepeat(Number(e.target.value))}
              />
            </Field>
            <Field label="Tope de avisos" hint="Para no hostigar a nadie">
              <Input name="maxRepeats" type="number" min={1} max={10} defaultValue={initial.maxRepeats} disabled={repeat === 0} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Enviar desde las">
              <Input name="sendAfterHour" type="number" min={0} max={23} defaultValue={initial.sendAfterHour} />
            </Field>
            <Field label="Hasta las">
              <Input name="sendBeforeHour" type="number" min={1} max={24} defaultValue={initial.sendBeforeHour} />
            </Field>
            <label className="flex items-center gap-2 pt-6 text-[13px]">
              <input
                type="checkbox"
                name="sendOnWeekends"
                defaultChecked={initial.sendOnWeekends}
                className="size-4 accent-[var(--accent)]"
              />
              Tambien sabados y domingos
            </label>
          </div>

          <Field label="Texto del mensaje" hint="Usá las variables de la derecha entre llaves dobles">
            <textarea
              name="bodyTemplate"
              rows={5}
              maxLength={1000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className={inputClasses}
            />
          </Field>

          <Field
            label="Plantilla de WhatsApp (Meta)"
            hint="Nombre de la plantilla aprobada. Sin plantilla, WhatsApp solo entrega el texto si el contacto escribio en las ultimas 24 horas"
          >
            <Input name="templateName" defaultValue={initial.templateName} placeholder="aviso_vencimiento_proximo" />
          </Field>

          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Guardando..." : "Guardar regla"}
            </Button>
          </div>
        </CardBody>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardBody>
            <p className="caps mb-2 text-[10px]" style={{ color: "var(--text-subtle)" }}>
              Asi le llega
            </p>
            <p
              className="rounded-xl px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap"
              style={{ background: "var(--surface-2)" }}
            >
              {render(body) || "Escribi el texto para ver como queda."}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="caps mb-2 text-[10px]" style={{ color: "var(--text-subtle)" }}>
              Variables de este evento
            </p>
            <div className="flex flex-wrap gap-1.5">
              {variables.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setBody((b) => `${b}{{${v}}}`)}
                  className="rounded-md border px-2 py-0.5 font-mono text-[11px]"
                  style={{ borderColor: "var(--border-strong)" }}
                  title="Agregar al texto"
                >
                  {`{{${v}}}`}
                </button>
              ))}
            </div>
          </CardBody>
        </Card>
      </div>
    </form>
  );
}
