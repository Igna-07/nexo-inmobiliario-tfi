"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Card, CardBody, CardHeader, Field, Input, Select } from "@/frontend/components/ui";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, type AccountType } from "@/shared/domain/enums";
import { createAccountAction, type ActionState } from "@/backend/actions/contabilidad";

export function AccountCreateForm() {
  const [state, formAction] = useActionState<ActionState, FormData>(createAccountAction, {});

  return (
    <Card className="xl:sticky xl:top-6">
      <CardHeader title="Nueva cuenta" subtitle="Codigo unico con formato N.N.NN" />
      <CardBody>
        {state.error ? (
          <div className="mb-3">
            <Alert tone="danger">{state.error}</Alert>
          </div>
        ) : null}
        {state.ok && state.message ? (
          <div className="mb-3">
            <Alert tone="ok">{state.message}</Alert>
          </div>
        ) : null}

        <form action={formAction} className="space-y-4">
          <Field label="Codigo" hint="Ejemplo: 5.1.03" error={state.fieldErrors?.code}>
            <Input name="code" placeholder="5.1.03" required />
          </Field>
          <Field label="Nombre" error={state.fieldErrors?.name}>
            <Input name="name" placeholder="Gastos de limpieza" required />
          </Field>
          <Field label="Tipo" error={state.fieldErrors?.type}>
            <Select name="type" defaultValue="EXPENSE">
              {ACCOUNT_TYPES.map((t: AccountType) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isTrust" />
            Es de fondos de terceros
          </label>

          <SubmitButton />
        </form>
      </CardBody>
    </Card>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending ? "Creando..." : "Crear cuenta"}
    </Button>
  );
}
