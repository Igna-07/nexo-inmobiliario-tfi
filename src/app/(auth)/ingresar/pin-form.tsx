"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Field, Input } from "@/frontend/components/ui";
import { pinLoginAction, type PinLoginState } from "@/backend/actions/ingresar";

/**
 * Documento y PIN, los dos campos que necesita un inquilino.
 *
 * `inputMode="numeric"` abre el teclado numerico del celular, que es desde
 * donde entra casi todo el mundo. El PIN va como password para que no quede a
 * la vista de quien este al lado.
 */
export function PinForm() {
  const [state, formAction] = useActionState<PinLoginState, FormData>(pinLoginAction, {});

  return (
    <form action={formAction} className="space-y-4">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Field label="Tu documento" hint="DNI o CUIT, con o sin puntos">
        <Input
          name="document"
          inputMode="numeric"
          autoComplete="off"
          placeholder="20123456"
          required
          autoFocus
        />
      </Field>

      <Field label="Tu PIN" hint="Los 6 numeros que te paso la inmobiliaria">
        <Input
          name="pin"
          type="password"
          inputMode="numeric"
          maxLength={9}
          autoComplete="off"
          placeholder="······"
          required
        />
      </Field>

      <SubmitButton />
    </form>
  );
}

/**
 * Separado del formulario porque `useFormStatus` solo lee el estado del
 * formulario que lo contiene.
 */
function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" className="h-12 w-full" disabled={pending}>
      {pending ? "Entrando..." : "Entrar"}
    </Button>
  );
}
