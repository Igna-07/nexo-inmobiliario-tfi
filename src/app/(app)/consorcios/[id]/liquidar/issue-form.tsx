"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { PlayCircle } from "lucide-react";
import { Alert, Button } from "@/frontend/components/ui";
import { issueLiquidationAction, type ActionState } from "@/backend/actions/consorcios";

/** Boton de emision de la liquidacion previsualizada. Deshabilitado si hay problemas pendientes. */
export function IssueForm({
  consortiumId,
  year,
  month,
  disabled,
}: {
  consortiumId: string;
  year: number;
  month: number;
  disabled: boolean;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(issueLiquidationAction, {});

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="consortiumId" value={consortiumId} />
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="month" value={month} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <IssueButton disabled={disabled} />
    </form>
  );
}

function IssueButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={disabled || pending}>
      <PlayCircle size={15} />
      {pending ? "Emitiendo..." : "Emitir liquidacion"}
    </Button>
  );
}
