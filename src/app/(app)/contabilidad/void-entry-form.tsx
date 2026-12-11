"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Input } from "@/frontend/components/ui";
import { voidManualEntryAction, type ActionState } from "@/backend/actions/contabilidad";

/** Boton "Anular" de un asiento MANUAL del libro diario, con motivo obligatorio. */
export function VoidEntryForm({ entryId }: { entryId: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState<ActionState, FormData>(voidManualEntryAction, {});

  if (state.ok) {
    return (
      <p className="text-xs" style={{ color: "var(--ok)" }}>
        Asiento anulado.
      </p>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-xs font-medium"
        style={{ color: "var(--danger)" }}
      >
        Anular asiento
      </button>
    );
  }

  return (
    <form action={formAction} className="flex flex-wrap items-start gap-2">
      <input type="hidden" name="entryId" value={entryId} />
      <Input
        name="reason"
        placeholder="Motivo de la anulacion"
        className="h-8 w-64 text-xs"
        required
      />
      <SubmitButton />
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="text-xs"
        style={{ color: "var(--text-muted)" }}
      >
        Cancelar
      </button>
      {state.error ? (
        <div className="w-full">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="danger" size="sm" disabled={pending}>
      {pending ? "Anulando..." : "Confirmar"}
    </Button>
  );
}
