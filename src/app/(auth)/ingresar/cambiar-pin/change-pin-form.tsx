"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Field, Input } from "@/frontend/components/ui";
import { changePinAction, type ChangePinState } from "@/backend/actions/ingresar";

/** Cambio de PIN: el actual una vez, el nuevo dos veces. */
export function ChangePinForm() {
  const [state, formAction] = useActionState<ChangePinState, FormData>(changePinAction, {});

  return (
    <form action={formAction} className="space-y-4">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Field label="PIN actual" hint="El que te paso la inmobiliaria">
        <Input
          name="currentPin"
          type="password"
          inputMode="numeric"
          maxLength={9}
          autoComplete="off"
          required
          autoFocus
        />
      </Field>

      <Field label="PIN nuevo" hint="6 numeros. Evita 111111 o 123456">
        <Input name="newPin" type="password" inputMode="numeric" maxLength={9} autoComplete="off" required />
      </Field>

      <Field label="Repetilo">
        <Input name="repeatPin" type="password" inputMode="numeric" maxLength={9} autoComplete="off" required />
      </Field>

      <SubmitButton />
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" className="h-12 w-full" disabled={pending}>
      {pending ? "Guardando..." : "Guardar mi PIN"}
    </Button>
  );
}
