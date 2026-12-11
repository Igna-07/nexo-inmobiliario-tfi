"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { PlayCircle } from "lucide-react";
import { Alert, Button, Field, Input } from "@/frontend/components/ui";
import { issuePayslipAction, type ActionState } from "@/backend/actions/consorcios";

/** Boton de emision del recibo previsualizado, con las contribuciones del empleador. */
export function IssuePayslipForm({
  consortiumId,
  employeeId,
  year,
  month,
}: {
  consortiumId: string;
  employeeId: string;
  year: number;
  month: number;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(issuePayslipAction, {});

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="consortiumId" value={consortiumId} />
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="month" value={month} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <Field label="Contribuciones del empleador (F.931)" hint="Opcional. Sale del F.931 que calcula AFIP.">
        <Input
          name="employerCharges"
          inputMode="decimal"
          placeholder="0,00"
          defaultValue={state.values?.employerCharges ?? ""}
        />
      </Field>
      <IssueButton />
    </form>
  );
}

function IssueButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending}>
      <PlayCircle size={15} />
      {pending ? "Emitiendo..." : "Emitir recibo"}
    </Button>
  );
}
