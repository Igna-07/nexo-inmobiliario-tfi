"use client";

import { useActionState, useState } from "react";
import { Wrench } from "lucide-react";
import { Alert, Button, Field, Input, Select, inputClasses } from "@/frontend/components/ui";
import { openRequestAction, type RequestState } from "@/backend/actions/portal-inquilino";

/**
 * Reportar un problema desde el portal. Arranca cerrado (un boton) para no
 * ocupar la pantalla de quien entra a ver su saldo.
 *
 * Despues de enviar, el aviso queda y el formulario vuelve a estar disponible:
 * en un departamento se rompen dos cosas el mismo dia, y antes la unica salida
 * era recargar la pagina.
 */
export function RequestForm({ leaseId }: { leaseId: string }) {
  // El estado del reclamo vive en `RequestFields`; remontarlo con otra `key`
  // es lo que lo resetea. Los avisos de los reclamos ya enviados quedan aca.
  const [round, setRound] = useState(0);
  const [sent, setSent] = useState<string[]>([]);

  return (
    <div className="space-y-3 px-5 pb-5">
      {sent.map((message) => (
        <Alert key={message} tone="ok">
          {message}
        </Alert>
      ))}
      <RequestFields
        key={round}
        leaseId={leaseId}
        onAgain={(message) => {
          setSent((prev) => [...prev, message]);
          setRound((r) => r + 1);
        }}
      />
    </div>
  );
}

function RequestFields({
  leaseId,
  onAgain,
}: {
  leaseId: string;
  onAgain: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<RequestState, FormData>(openRequestAction, {});

  if (state.ok) {
    return (
      <div className="space-y-3">
        <Alert tone="ok">{state.message}</Alert>
        <Button
          type="button"
          variant="secondary"
          size="lg"
          className="h-11"
          onClick={() => onAgain(state.message ?? "Reclamo registrado.")}
        >
          <Wrench size={16} />
          Reportar otro
        </Button>
      </div>
    );
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="secondary"
        size="lg"
        className="h-11"
        onClick={() => setOpen(true)}
      >
        <Wrench size={16} />
        Reportar un problema
      </Button>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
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
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" className="h-11" disabled={pending}>
          {pending ? "Enviando..." : "Enviar reclamo"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="lg"
          className="h-11"
          onClick={() => setOpen(false)}
        >
          Cancelar
        </Button>
      </div>
    </form>
  );
}
