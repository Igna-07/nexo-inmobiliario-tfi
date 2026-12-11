"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Field, Input } from "@/frontend/components/ui";
import { loginAction, type LoginState } from "@/backend/actions/login";

export function LoginForm() {
  const [state, formAction] = useActionState<LoginState, FormData>(
    loginAction,
    {},
  );

  return (
    <form action={formAction} className="space-y-4">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Field label="Email">
        <Input
          name="email"
          type="email"
          autoComplete="username"
          placeholder="tu@inmobiliaria.ar"
          required
          autoFocus
        />
      </Field>

      <Field label="Contrasena">
        <Input
          name="password"
          type="password"
          autoComplete="current-password"
          placeholder="********"
          required
        />
      </Field>

      <SubmitButton />
    </form>
  );
}

/**
 * Se separa del formulario porque `useFormStatus` solo lee el estado del
 * formulario que lo contiene: llamado desde el mismo componente que renderiza
 * el <form>, siempre devolveria pending = false.
 */
function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" className="w-full" disabled={pending}>
      {pending ? "Verificando..." : "Ingresar"}
    </Button>
  );
}
