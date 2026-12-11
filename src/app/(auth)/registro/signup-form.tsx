"use client";

import { useActionState } from "react";
import { Alert, Button, Field, Input } from "@/frontend/components/ui";
import { signupAction, type SignupState } from "@/backend/actions/registro";

export function SignupForm() {
  const [state, formAction, pending] = useActionState<SignupState, FormData>(signupAction, {});
  const v = state.values ?? {};
  return (
    <form action={formAction} className="rise mt-8 space-y-4">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <Field label="Nombre de la inmobiliaria">
        <Input name="orgName" required defaultValue={v.orgName} placeholder="Inmobiliaria Sur" />
      </Field>
      <Field label="Tu nombre">
        <Input name="adminName" required defaultValue={v.adminName} autoComplete="name" />
      </Field>
      <Field label="Email">
        <Input name="email" type="email" required defaultValue={v.email} autoComplete="email" />
      </Field>
      <Field label="Contrasena" hint="Al menos 10 caracteres">
        <Input name="password" type="password" required minLength={10} autoComplete="new-password" />
      </Field>
      <Field label="Codigo de invitacion">
        <Input name="code" required autoComplete="off" />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Creando la cuenta..." : "Crear la cuenta"}
      </Button>
    </form>
  );
}
