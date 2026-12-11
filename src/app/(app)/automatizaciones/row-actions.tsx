"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { RotateCw, X } from "lucide-react";
import { Badge, cn } from "@/frontend/components/ui";
import {
  cancelMessageAction,
  retryMessageAction,
  setRuleChannelAction,
  toggleRuleAction,
  type AutomationState,
} from "@/backend/actions/automatizaciones";
import { CHANNEL_LABELS, type MessageStatus } from "@/shared/domain/automation-enums";

/** Canal de una regla: se guarda apenas se elige otro. */
export function RuleChannel({
  ruleId,
  channel,
  audience,
}: {
  ruleId: string;
  channel: string;
  audience: string;
}) {
  const [state, formAction, pending] = useActionState<AutomationState, FormData>(
    setRuleChannelAction,
    {},
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="ruleId" value={ruleId} />
      <select
        name="channel"
        defaultValue={channel}
        disabled={pending}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        aria-label="Canal de la regla"
        className="rounded-md border bg-[var(--surface)] px-2 py-1 text-xs disabled:opacity-50"
        style={{ borderColor: "var(--border-strong)" }}
      >
        {(audience === "STAFF"
          ? (["WHATSAPP", "EMAIL", "IN_APP"] as const)
          : (["WHATSAPP", "EMAIL"] as const)
        ).map((c) => (
          <option key={c} value={c}>
            {CHANNEL_LABELS[c]}
          </option>
        ))}
      </select>
      {state.error ? (
        <p className="mt-1 max-w-48 text-[11px]" style={{ color: "var(--danger)" }}>
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

/** Interruptor de una regla. */
export function RuleToggle({
  ruleId,
  isActive,
}: {
  ruleId: string;
  isActive: boolean;
}) {
  const [, formAction] = useActionState<AutomationState, FormData>(
    toggleRuleAction,
    {},
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="ruleId" value={ruleId} />
      <input type="hidden" name="activate" value={String(!isActive)} />
      <ToggleButton isActive={isActive} />
    </form>
  );
}

function ToggleButton({ isActive }: { isActive: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn("cursor-pointer disabled:opacity-50")}
      title={isActive ? "Desactivar la regla" : "Activar la regla"}
    >
      <Badge tone={isActive ? "ok" : "neutral"}>
        {pending ? "..." : isActive ? "Activa" : "Inactiva"}
      </Badge>
    </button>
  );
}

/** Cancelar o reintentar un mensaje segun su estado. */
export function MessageActions({
  messageId,
  status,
}: {
  messageId: string;
  status: MessageStatus;
}) {
  const [, cancelAction] = useActionState<AutomationState, FormData>(
    cancelMessageAction,
    {},
  );
  const [, retryAction] = useActionState<AutomationState, FormData>(
    retryMessageAction,
    {},
  );

  if (status === "PENDING") {
    return (
      <form action={cancelAction}>
        <input type="hidden" name="messageId" value={messageId} />
        <IconButton label="Cancelar" icon={<X size={13} />} />
      </form>
    );
  }

  if (status === "FAILED") {
    return (
      <form action={retryAction}>
        <input type="hidden" name="messageId" value={messageId} />
        <IconButton label="Reintentar" icon={<RotateCw size={13} />} />
      </form>
    );
  }

  return null;
}

function IconButton({
  label,
  icon,
}: {
  label: string;
  icon: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:bg-[var(--surface-2)] disabled:opacity-50"
      style={{ color: "var(--text-muted)" }}
    >
      {icon}
      {pending ? "..." : label}
    </button>
  );
}
