"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, inputClasses } from "@/frontend/components/ui";

/**
 * Anulacion de un comprobante (cobro o liquidacion), con motivo obligatorio.
 *
 * Compartido por cobranzas y liquidaciones porque las dos anulaciones son la
 * misma interaccion: pedir el motivo y confirmar antes de disparar la accion.
 * La confirmacion es el propio `<details>`: hay que abrirlo, escribir el
 * motivo y tocar el boton rojo. Ni una libreria de dialogos ni un
 * `window.confirm` hacen falta para eso.
 */

export interface VoidState {
  ok?: boolean;
  error?: string;
  message?: string;
}

export function VoidForm({
  action,
  hiddenFields,
  triggerLabel,
  confirmLabel,
  placeholder,
}: {
  action: (prev: VoidState, formData: FormData) => Promise<VoidState>;
  hiddenFields: Record<string, string>;
  triggerLabel: string;
  confirmLabel: string;
  placeholder?: string;
}) {
  const [state, formAction] = useActionState<VoidState, FormData>(action, {});

  if (state.ok) {
    return (
      <p className="text-xs font-medium" style={{ color: "var(--ok)" }}>
        {state.message ?? "Anulado."}
      </p>
    );
  }

  return (
    <details className="group">
      <summary
        className="cursor-pointer list-none text-xs font-medium hover:underline"
        style={{ color: "var(--danger)" }}
      >
        {triggerLabel}
      </summary>
      <form
        action={formAction}
        className="mt-2 space-y-2 rounded-lg border p-3"
        style={{ borderColor: "var(--border-strong)", background: "var(--surface-2)" }}
      >
        {Object.entries(hiddenFields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}

        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

        <label className="block">
          <span className="mb-1 block text-xs font-medium">
            Motivo de la anulacion
          </span>
          <textarea
            name="reason"
            required
            minLength={3}
            rows={2}
            placeholder={placeholder}
            className={inputClasses}
            style={{ borderColor: "var(--border-strong)" }}
          />
        </label>

        <ConfirmButton label={confirmLabel} />
      </form>
    </details>
  );
}

function ConfirmButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="danger" size="sm" disabled={pending}>
      {pending ? "Anulando..." : label}
    </Button>
  );
}
