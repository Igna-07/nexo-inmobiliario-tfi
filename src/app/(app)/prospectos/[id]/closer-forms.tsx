"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button } from "@/frontend/components/ui";
import { handOffLeadAction, returnToSetterAction, type CrmState } from "@/backend/actions/prospectos";

const fieldClass =
  "w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-[13px] focus:border-[var(--accent)] focus:outline-none";

/** Paso 1: el setter elige closer y le deja una nota de contexto. */
export function HandOffForm({
  leadId,
  team,
  defaultCloserId,
}: {
  leadId: string;
  team: { id: string; fullName: string }[];
  defaultCloserId?: string;
}) {
  const [state, action] = useActionState<CrmState, FormData>(handOffLeadAction, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="leadId" value={leadId} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="ok">{state.message}</Alert> : null}
      <label className="block text-xs">
        <span className="mb-1.5 block font-medium">Closer</span>
        <select name="closerId" defaultValue={defaultCloserId ?? ""} required className={fieldClass} style={{ borderColor: "var(--border-strong)" }}>
          <option value="" disabled>
            Elegi quien cierra
          </option>
          {team.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs">
        <span className="mb-1.5 block font-medium">Nota para el closer</span>
        <textarea
          name="note"
          rows={2}
          placeholder="Que busca, cuanto ofrece, que falta cerrar..."
          className={fieldClass}
          style={{ borderColor: "var(--border-strong)" }}
        />
      </label>
      <Submit label="Pasar al closer" />
    </form>
  );
}

/** El closer se lo devuelve al setter si todavia no esta para cerrar. */
export function ReturnForm({ leadId }: { leadId: string }) {
  const [state, action] = useActionState<CrmState, FormData>(returnToSetterAction, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="leadId" value={leadId} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <input
        name="note"
        placeholder="Motivo (opcional)"
        className={fieldClass}
        style={{ borderColor: "var(--border-strong)" }}
      />
      <Submit label="Devolver al setter" variant="secondary" />
    </form>
  );
}

function Submit({ label, variant = "primary" }: { label: string; variant?: "primary" | "secondary" }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} className="w-full" disabled={pending}>
      {pending ? "..." : label}
    </Button>
  );
}
