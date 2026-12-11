"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { ArrowRight, Check, Plus, UserPlus } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
} from "@/frontend/components/ui";
import {
  ACTIVITY_KINDS,
  ACTIVITY_KIND_LABELS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
} from "@/shared/domain/enums";
import {
  addActivityAction,
  convertLeadAction,
  updateLeadStatusAction,
  type CrmState,
} from "@/backend/actions/prospectos";

/** Cambio de etapa del embudo. */
export function StatusForm({
  leadId,
  status,
}: {
  leadId: string;
  status: string;
}) {
  const [state, formAction] = useActionState<CrmState, FormData>(
    updateLeadStatusAction,
    {},
  );
  const [selected, setSelected] = useState(status);
  const needsReason = selected === "LOST";

  return (
    <Card>
      <CardHeader
        title="Etapa"
        subtitle="Cada cambio queda registrado en la bitacora"
      />
      <CardBody className="space-y-3">
        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
        {state.ok && state.message ? (
          <Alert tone="ok">{state.message}</Alert>
        ) : null}

        <form action={formAction} className="space-y-3">
          <input type="hidden" name="leadId" value={leadId} />

          <Field label="Estado">
            <Select
              name="status"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {LEAD_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label={needsReason ? "Motivo (obligatorio)" : "Nota"}
            hint={
              needsReason
                ? "Por que se perdio. Es el dato que sirve para mejorar la captacion."
                : undefined
            }
          >
            <Input
              name="note"
              placeholder={needsReason ? "Consiguio otra propiedad" : "Opcional"}
            />
          </Field>

          <SubmitButton label="Actualizar" icon={<Check size={14} />} />
        </form>
      </CardBody>
    </Card>
  );
}

/**
 * Conversion del prospecto en contacto.
 *
 * Es el puente entre el CRM y el resto del sistema. Sin esto, un prospecto
 * ganado obliga a volver a tipear todos los datos como contacto nuevo, con el
 * error de tipeo garantizado.
 */
export function ConvertPanel({
  leadId,
  alreadyConverted,
  contactName,
  contactId,
  unitId,
}: {
  leadId: string;
  alreadyConverted: boolean;
  contactName: string | null;
  contactId: string | null;
  unitId: string | null;
}) {
  const [state, formAction] = useActionState<CrmState, FormData>(
    convertLeadAction,
    {},
  );

  if (alreadyConverted) {
    return (
      <Card>
        <CardHeader title="Ya es contacto" />
        <CardBody className="space-y-3">
          <p className="text-sm">
            Vinculado a{" "}
            <Link
              href={`/contactos/${contactId}`}
              className="font-medium hover:underline"
              style={{ color: "var(--accent-text)" }}
            >
              {contactName}
            </Link>
          </p>
          <Link
            href={
              unitId ? `/contratos/nuevo?unidad=${unitId}` : "/contratos/nuevo"
            }
            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium text-white"
            style={{ background: "var(--accent)" }}
          >
            <ArrowRight size={14} />
            Crear el contrato
          </Link>
        </CardBody>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Convertir en contacto"
        subtitle="El paso previo a firmar el contrato"
      />
      <CardBody className="space-y-3">
        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

        <form action={formAction}>
          <input type="hidden" name="leadId" value={leadId} />
          <SubmitButton
            label="Convertir y crear contrato"
            icon={<UserPlus size={14} />}
          />
        </form>

        <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
          Si ya existe un contacto con el mismo email o telefono, se vincula a
          ese en vez de crear un duplicado.
        </p>
      </CardBody>
    </Card>
  );
}

/** Registro de una llamada, visita o nota. */
export function ActivityForm({ leadId }: { leadId: string }) {
  const [state, formAction] = useActionState<CrmState, FormData>(
    addActivityAction,
    {},
  );

  return (
    <Card>
      <CardHeader
        title="Registrar actividad"
        subtitle="Llamadas, visitas, lo que se hablo"
      />
      <CardBody className="space-y-3">
        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
        {state.ok && state.message ? (
          <Alert tone="ok">{state.message}</Alert>
        ) : null}

        <form action={formAction} className="space-y-3">
          <input type="hidden" name="leadId" value={leadId} />

          <Field label="Tipo">
            <Select name="kind" defaultValue="CALL">
              {ACTIVITY_KINDS.map((k) => (
                <option key={k} value={k}>
                  {ACTIVITY_KIND_LABELS[k]}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="De que se trata">
            <Input
              name="subject"
              placeholder="Llamada de seguimiento"
              required
            />
          </Field>

          <Field label="Detalle">
            <textarea
              name="body"
              rows={3}
              className="block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
              style={{ borderColor: "var(--border-strong)" }}
              placeholder="Que se hablo, que quedo pendiente."
            />
          </Field>

          <SubmitButton label="Registrar" icon={<Plus size={14} />} />
        </form>
      </CardBody>
    </Card>
  );
}

function SubmitButton({
  label,
  icon,
}: {
  label: string;
  icon: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {icon}
      {pending ? "Guardando..." : label}
    </Button>
  );
}
