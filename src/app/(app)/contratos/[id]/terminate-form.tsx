"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Field, Input } from "@/frontend/components/ui";
import { terminateLeaseAction, type FormState } from "@/backend/actions/contratos";

/**
 * Rescision de un contrato, con confirmacion explicita.
 *
 * El `<details>` hace de paso de confirmacion: hay que abrirlo antes de ver
 * el boton rojo. Rescindir cierra el contrato para siempre (no se puede
 * reactivar desde aca), asi que no conviene que un click accidental lo
 * dispare.
 */
export function TerminateLeaseForm({
  leaseId,
  defaultMoveOutDate,
}: {
  leaseId: string;
  defaultMoveOutDate: string;
}) {
  const [state, formAction] = useActionState<FormState, FormData>(
    terminateLeaseAction,
    {},
  );

  if (state.ok) {
    return (
      <p className="text-sm font-medium" style={{ color: "var(--ok)" }}>
        Contrato rescindido. La unidad quedo disponible.
      </p>
    );
  }

  return (
    <details className="group">
      <summary
        className="cursor-pointer list-none text-sm font-medium hover:underline"
        style={{ color: "var(--danger)" }}
      >
        Rescindir contrato
      </summary>
      <form action={formAction} className="mt-3 space-y-3">
        <input type="hidden" name="leaseId" value={leaseId} />

        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

        <Field label="Fecha de desocupacion">
          <Input
            name="moveOutDate"
            type="date"
            defaultValue={defaultMoveOutDate}
            required
          />
        </Field>

        <Field label="Motivo" hint="Opcional, queda en las notas del contrato">
          <Input name="reason" placeholder="Mudanza, incumplimiento, acuerdo..." />
        </Field>

        <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
          El contrato pasa a RESCINDIDO y la unidad queda disponible. Las
          cuotas, cobros y liquidaciones ya emitidos no se tocan.
        </p>

        <SubmitButton />
      </form>
    </details>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="danger" size="sm" disabled={pending}>
      {pending ? "Rescindiendo..." : "Confirmar rescision"}
    </Button>
  );
}
