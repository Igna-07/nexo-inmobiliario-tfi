"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Check, Copy, KeyRound } from "lucide-react";
import { Button } from "@/frontend/components/ui";
import { resetPinAction, type TenantState } from "@/backend/actions/inquilinos";

/**
 * Genera un PIN y lo muestra ahi mismo, una sola vez.
 *
 * No se manda por email ni queda guardado en claro: el equipo lo copia y se lo
 * pasa al inquilino. Si se pierde, se genera otro y el anterior deja de valer.
 */
export function PinButton({
  contactId,
  hasPin,
  disabledReason,
}: {
  contactId: string;
  hasPin: boolean;
  disabledReason: string | null;
}) {
  const [state, formAction] = useActionState<TenantState, FormData>(resetPinAction, {});
  const [copied, setCopied] = useState(false);

  if (state.ok && state.pin) {
    return (
      <span className="inline-flex items-center gap-2">
        <span className="tnum font-medium tracking-widest">
          {state.pin.slice(0, 3)} {state.pin.slice(3)}
        </span>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(state.pin ?? "");
            setCopied(true);
          }}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copiado" : "Copiar"}
        </Button>
      </span>
    );
  }

  if (disabledReason) {
    return (
      <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
        {disabledReason}
      </span>
    );
  }

  return (
    <form action={formAction} className="inline-flex items-center gap-2">
      <input type="hidden" name="contactId" value={contactId} />
      <SubmitButton hasPin={hasPin} />
      {state.error ? (
        <span className="text-xs" style={{ color: "var(--danger)" }}>
          {state.error}
        </span>
      ) : null}
    </form>
  );
}

function SubmitButton({ hasPin }: { hasPin: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant="secondary" disabled={pending}>
      <KeyRound size={13} />
      {pending ? "..." : hasPin ? "Nuevo PIN" : "Generar PIN"}
    </Button>
  );
}
