"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button } from "@/frontend/components/ui";
import { payOnlineAction, type PayState } from "@/backend/actions/portal-inquilino";

/**
 * Boton de pago online.
 *
 * Cliente por una sola razon: hace falta estado de envio. Sin el, un segundo
 * toque sobre el boton crea una segunda preferencia de pago en Mercado Pago, y
 * un error de la API dejaba al inquilino sin ninguna pista de que paso.
 *
 * El azul de Mercado Pago va oscurecido (#0070bd en vez de #009ee3) para que
 * el texto blanco llegue a 4.5:1.
 */
export function PayForm({ leaseId, label }: { leaseId: string; label: string }) {
  const [state, formAction] = useActionState<PayState, FormData>(
    payOnlineAction,
    {},
  );

  return (
    <form action={formAction} className="mt-5 space-y-3">
      <input type="hidden" name="leaseId" value={leaseId} />
      {state.error ? (
        <div className="text-left">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
      <PayButton label={label} />
    </form>
  );
}

function PayButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      size="lg"
      disabled={pending}
      className="h-11 w-full bg-[#0070bd] font-semibold sm:w-auto"
    >
      {pending ? "Abriendo Mercado Pago..." : label}
    </Button>
  );
}
