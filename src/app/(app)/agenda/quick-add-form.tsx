"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Plus } from "lucide-react";
import { Alert, Button, Field, Input, Select } from "@/frontend/components/ui";
import { ACTIVITY_KINDS, ACTIVITY_KIND_LABELS } from "@/shared/domain/enums";
import { createActivityAction, type AgendaState } from "@/backend/actions/agenda";

export function QuickAddForm({
  users,
  leads,
  listings,
  defaultUserId,
}: {
  users: { id: string; fullName: string }[];
  leads: { id: string; fullName: string }[];
  listings: { id: string; code: string; title: string }[];
  defaultUserId: string;
}) {
  const [state, formAction] = useActionState<AgendaState, FormData>(createActivityAction, {});

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
      {state.error ? (
        <div className="sm:col-span-2 lg:col-span-6">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
      {state.ok && state.message ? (
        <div className="sm:col-span-2 lg:col-span-6">
          <Alert tone="ok">{state.message}</Alert>
        </div>
      ) : null}

      <Field label="Tipo" error={state.fieldErrors?.kind}>
        <Select name="kind" defaultValue="TASK">
          {ACTIVITY_KINDS.map((k) => (
            <option key={k} value={k}>
              {ACTIVITY_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Asunto" error={state.fieldErrors?.subject} className="lg:col-span-2">
        <Input name="subject" placeholder="Llamar para coordinar visita" required />
      </Field>

      <Field label="Fecha y hora" error={state.fieldErrors?.dueAt} hint="Hora de Argentina">
        <Input type="datetime-local" name="dueAt" required />
      </Field>

      <Field label="Responsable">
        <Select name="userId" defaultValue={defaultUserId}>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Vinculo (opcional)">
        <Select name="linkTarget" defaultValue="">
          <option value="">Sin vinculo</option>
          {leads.length > 0 ? (
            <optgroup label="Prospectos">
              {leads.map((l) => (
                <option key={l.id} value={`lead:${l.id}`}>
                  {l.fullName}
                </option>
              ))}
            </optgroup>
          ) : null}
          {listings.length > 0 ? (
            <optgroup label="Publicaciones">
              {listings.map((l) => (
                <option key={l.id} value={`listing:${l.id}`}>
                  {l.code} · {l.title}
                </option>
              ))}
            </optgroup>
          ) : null}
        </Select>
      </Field>

      <SubmitButton />
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      <Plus size={15} />
      {pending ? "Agendando..." : "Agendar"}
    </Button>
  );
}
