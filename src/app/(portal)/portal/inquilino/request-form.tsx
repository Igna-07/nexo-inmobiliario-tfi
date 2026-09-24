"use client";

import { useActionState, useState } from "react";
import { Wrench } from "lucide-react";
import { Alert, Button, Field, Input, Select, inputClasses } from "@/components/ui";
import { openRequestAction, type RequestState } from "./actions";

/**
 * Reportar un problema desde el portal. Arranca cerrado (un boton) para no
 * ocupar la pantalla de quien entra a ver su saldo.
 */
export function RequestForm({ leaseId }: { leaseId: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<RequestState, FormData>(openRequestAction, {});

  if (state.ok) {
    return (
      <div className="px-5 pb-5">
        <Alert tone="ok">{state.message}</Alert>
      </div>
    );
  }

  if (!open) {
    return (
      <div className="px-5 pb-5">
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
          <Wrench size={14} />
          Reportar un problema
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-3 px-5 pb-5">
      <input type="hidden" name="leaseId" value={leaseId} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <Field label="Que paso">
        <Input name="title" required maxLength={200} placeholder="Ej: pierde agua el calefon" />
      </Field>
      <Field label="Detalle" hint="Desde cuando, donde, si ya probaste algo">
        <textarea name="description" rows={3} maxLength={2000} className={inputClasses} />
      </Field>
      <Field label="Urgencia">
        <Select name="priority" defaultValue="MEDIUM">
          <option value="LOW">Puede esperar</option>
          <option value="MEDIUM">Normal</option>
          <option value="HIGH">Urgente</option>
          <option value="EMERGENCY">Emergencia (perdida de gas, inundacion, sin luz)</option>
        </Select>
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Enviando..." : "Enviar reclamo"}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
