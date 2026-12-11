"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Check, Copy, Pause, Play, Lock, X } from "lucide-react";
import { Alert, Button } from "@/frontend/components/ui";
import { changeListingStatusAction, type ListingState } from "@/backend/actions/publicaciones";
import type { ListingStatus } from "@/shared/domain/enums";

/** Botones de cambio de estado del aviso. Cada uno es su propia mini-forma. */
export function StatusPanel({
  listingId,
  status,
}: {
  listingId: string;
  status: ListingStatus;
}) {
  const [state, formAction] = useActionState<ListingState, FormData>(
    changeListingStatusAction,
    {},
  );

  const transitions: { to: string; label: string; icon: React.ReactNode }[] = [];
  if (status === "DRAFT") {
    transitions.push({ to: "ACTIVE", label: "Publicar", icon: <Play size={14} /> });
  }
  if (status === "ACTIVE") {
    transitions.push({ to: "PAUSED", label: "Pausar", icon: <Pause size={14} /> });
    transitions.push({ to: "RESERVED", label: "Reservar", icon: <Lock size={14} /> });
    transitions.push({ to: "CLOSED", label: "Cerrar", icon: <X size={14} /> });
  }
  if (status === "PAUSED" || status === "RESERVED") {
    transitions.push({ to: "ACTIVE", label: "Reactivar", icon: <Play size={14} /> });
    transitions.push({ to: "CLOSED", label: "Cerrar", icon: <X size={14} /> });
  }
  if (status === "CLOSED") {
    transitions.push({ to: "ACTIVE", label: "Reabrir", icon: <Play size={14} /> });
  }

  return (
    <div className="space-y-3">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="ok">{state.message}</Alert> : null}

      <div className="flex flex-wrap gap-2">
        {transitions.map((t) => (
          <form key={t.to} action={formAction}>
            <input type="hidden" name="listingId" value={listingId} />
            <input type="hidden" name="status" value={t.to} />
            <TransitionButton label={t.label} icon={t.icon} />
          </form>
        ))}
      </div>
    </div>
  );
}

function TransitionButton({
  label,
  icon,
}: {
  label: string;
  icon: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="secondary" size="sm" disabled={pending}>
      {icon}
      {pending ? "..." : label}
    </Button>
  );
}

/** Copia el link publico al portapapeles. */
export function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // ponytail: si el portapapeles no esta disponible (http sin permiso),
          // el usuario igual ve el link completo en pantalla y lo copia a mano.
        }
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? "Copiado" : "Copiar link"}
    </Button>
  );
}
