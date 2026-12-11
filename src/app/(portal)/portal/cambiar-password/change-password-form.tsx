"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Field, Input } from "@/frontend/components/ui";
import { changePasswordAction, type ChangePasswordState } from "@/backend/actions/portal-password";

export function ChangePasswordForm() {
  const [state, formAction] = useActionState<ChangePasswordState, FormData>(
    changePasswordAction,
    {},
  );

  if (state.ok) {
    return <Alert tone="ok">Contrasena actualizada. La vas a usar desde el proximo ingreso.</Alert>;
  }

  return (
    <form action={formAction} className="space-y-4">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Field label="Contrasena actual">
        <Input name="current" type="password" required autoComplete="current-password" />
      </Field>
      <Field label="Contrasena nueva" hint="Minimo 10 caracteres">
        <Input name="next" type="password" required minLength={10} autoComplete="new-password" />
      </Field>
      <Field label="Repetir contrasena nueva">
        <Input name="repeat" type="password" required minLength={10} autoComplete="new-password" />
      </Field>

      <SubmitButton />
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" className="h-11" disabled={pending}>
      {pending ? "Guardando..." : "Cambiar contrasena"}
    </Button>
  );
}
