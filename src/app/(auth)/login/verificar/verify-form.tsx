"use client";

import { useActionState } from "react";
import { Alert, Button, Field, Input } from "@/frontend/components/ui";
import { verifyTotpAction, type VerifyState } from "@/backend/actions/login-verificacion";

export function VerifyForm() {
  const [state, formAction, pending] = useActionState<VerifyState, FormData>(verifyTotpAction, {});
  return (
    <form action={formAction} className="rise mt-8 space-y-4">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <Field label="Codigo de 6 digitos">
        <Input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
          required
          autoFocus
          className="tnum text-center text-lg tracking-[0.4em]"
        />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Verificando..." : "Ingresar"}
      </Button>
    </form>
  );
}
