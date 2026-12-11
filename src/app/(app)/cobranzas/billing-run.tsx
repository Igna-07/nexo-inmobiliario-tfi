"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Play } from "lucide-react";
import { Alert, Button } from "@/frontend/components/ui";
import { runBillingAction, type ActionState } from "@/backend/actions/cobranzas";
import type { Period } from "@/shared/utils/dates";

/**
 * Dispara la corrida mensual de devengo.
 *
 * Es idempotente por construccion: la unicidad (contrato, anio, mes) vive en la
 * base, asi que apretar dos veces no duplica la deuda de nadie. Por eso el
 * boton no pide confirmacion.
 */
export function BillingRunButton({ period }: { period: Period }) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    runBillingAction,
    {},
  );

  return (
    <div className="flex flex-col items-end gap-2">
      <form action={formAction}>
        <input type="hidden" name="year" value={period.year} />
        <input type="hidden" name="month" value={period.month} />
        <SubmitButton />
      </form>

      {state.error ? (
        <div className="max-w-md">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
      {state.ok && state.message ? (
        <div className="max-w-md">
          <Alert tone="ok">{state.message}</Alert>
        </div>
      ) : null}
    </div>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      <Play size={14} />
      {pending ? "Emitiendo..." : "Correr devengo del mes"}
    </Button>
  );
}
