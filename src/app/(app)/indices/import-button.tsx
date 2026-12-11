"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { RefreshCw } from "lucide-react";
import { Alert, Button } from "@/frontend/components/ui";
import { importSeriesAction, type ActionState } from "@/backend/actions/indices";

/**
 * Actualiza las series desde el BCRA.
 *
 * Por defecto trae solo los ultimos dos meses: es el uso diario y la API
 * responde en menos de un segundo. La recarga completa existe pero se pide
 * aparte, porque baja seis anios de datos.
 */
export function ImportButton() {
  const [state, formAction] = useActionState<ActionState, FormData>(
    importSeriesAction,
    {},
  );

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">
        <form action={formAction}>
          <input type="hidden" name="scope" value="recent" />
          <SubmitButton label="Actualizar" variant="primary" />
        </form>
        <form action={formAction}>
          <input type="hidden" name="scope" value="full" />
          <SubmitButton label="Recargar todo" variant="secondary" />
        </form>
      </div>

      {state.error ? (
        <div className="max-w-md">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
      {state.ok && state.message ? (
        <div className="max-w-md">
          <Alert tone="ok">{state.message}</Alert>
        </div>
      ) : null}
    </div>
  );
}

function SubmitButton({
  label,
  variant,
}: {
  label: string;
  variant: "primary" | "secondary";
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} disabled={pending}>
      <RefreshCw size={14} className={pending ? "animate-spin" : undefined} />
      {pending ? "Descargando..." : label}
    </Button>
  );
}
