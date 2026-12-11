"use client";

import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { ArrowRightLeft, Bot, Link2, UserCheck, X } from "lucide-react";
import { Alert, Button, Field, Select } from "@/frontend/components/ui";
import {
  assignAction,
  closeAction,
  linkContactAction,
  returnToBotAction,
  takeAction,
  type ChatState,
} from "@/backend/actions/conversaciones";
import type { ConversationHandler } from "@/shared/domain/automation-enums";

/**
 * Barra de acciones de la conversacion (Tomar / Pasar a / Cerrar / Devolver
 * al bot) mas el formulario para vincular un numero desconocido.
 *
 * Cada boton es su propio formulario con su propio `useActionState`: son
 * decisiones independientes y un error en una no tiene que trabar las demas
 * (el patron ya lo usaba el panel de respuesta original).
 */
export function ReplyPanel({
  conversationId,
  viewerId,
  handledBy,
  assignedTo,
  teamUsers,
  canWrite,
  isAccountant,
}: {
  conversationId: string;
  viewerId: string;
  handledBy: ConversationHandler;
  assignedTo: { id: string; fullName: string } | null;
  teamUsers: { id: string; fullName: string }[];
  canWrite: boolean;
  isAccountant: boolean;
}) {
  const [takeState, takeFormAction] = useActionState<ChatState, FormData>(takeAction, {});
  const [assignState, assignFormAction] = useActionState<ChatState, FormData>(assignAction, {});
  const [closeState, closeFormAction] = useActionState<ChatState, FormData>(closeAction, {});
  const [botState, botFormAction] = useActionState<ChatState, FormData>(returnToBotAction, {});

  if (!canWrite) {
    return (
      <div
        className="border-b px-4 py-2.5 text-xs"
        style={{ borderColor: "var(--border)", color: "var(--text-subtle)" }}
      >
        {isAccountant
          ? "Tu rol solo puede ver esta conversacion."
          : assignedTo
            ? `La atiende ${assignedTo.fullName}. Solo un gerente o ${firstName(assignedTo.fullName)} pueden escribir.`
            : "No tenes permiso para escribir en esta conversacion."}
      </div>
    );
  }

  return (
    <div className="space-y-2 border-b px-4 py-2.5" style={{ borderColor: "var(--border)" }}>
      <ActionAlert state={takeState} />
      <ActionAlert state={assignState} />
      <ActionAlert state={closeState} />
      <ActionAlert state={botState} />

      <div className="flex flex-wrap items-center gap-2">
        {assignedTo?.id !== viewerId ? (
          <form action={takeFormAction}>
            <input type="hidden" name="conversationId" value={conversationId} />
            <SubmitButton icon={<UserCheck size={13} />} label="Tomar" pendingLabel="..." />
          </form>
        ) : null}

        <form action={assignFormAction} className="flex items-center gap-1.5">
          <input type="hidden" name="conversationId" value={conversationId} />
          <Select name="userId" defaultValue={assignedTo?.id ?? ""} className="h-8 py-0 text-xs" aria-label="Pasar a">
            <option value="">Sin asignar</option>
            {teamUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </Select>
          <SubmitButton icon={<ArrowRightLeft size={13} />} label="Pasar a" pendingLabel="..." variant="secondary" />
        </form>

        {handledBy === "HUMAN" ? (
          <form action={botFormAction}>
            <input type="hidden" name="conversationId" value={conversationId} />
            <SubmitButton icon={<Bot size={13} />} label="Devolver al bot" pendingLabel="..." variant="secondary" />
          </form>
        ) : null}

        <form action={closeFormAction}>
          <input type="hidden" name="conversationId" value={conversationId} />
          <SubmitButton icon={<X size={13} />} label="Cerrar" pendingLabel="..." variant="secondary" />
        </form>
      </div>
    </div>
  );
}

/**
 * Vincula un numero desconocido a una ficha de contacto. Vive en el panel
 * lateral (no en la barra de acciones): solo aparece cuando la conversacion
 * no tiene contacto ni prospecto todavia.
 */
export function LinkContactForm({
  conversationId,
  candidates,
}: {
  conversationId: string;
  candidates: { id: string; label: string }[];
}) {
  const [linkState, linkFormAction] = useActionState<ChatState, FormData>(linkContactAction, {});

  return (
    <div className="space-y-2">
      <ActionAlert state={linkState} />
      {candidates.length === 0 ? (
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          No hay inquilinos cargados para vincular.
        </p>
      ) : (
        <form action={linkFormAction} className="space-y-2">
          <input type="hidden" name="conversationId" value={conversationId} />
          <Field label="Contacto" hint="Si no tiene telefono cargado, se le guarda este">
            <Select name="contactId" required>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <SubmitButton icon={<Link2 size={13} />} label="Vincular" pendingLabel="Vinculando..." />
        </form>
      )}
    </div>
  );
}

function ActionAlert({ state }: { state: ChatState }) {
  if (state.error) return <Alert tone="danger">{state.error}</Alert>;
  if (state.ok && state.message) return <Alert tone="ok">{state.message}</Alert>;
  return null;
}

function SubmitButton({
  icon,
  label,
  pendingLabel,
  variant = "primary",
}: {
  icon: ReactNode;
  label: string;
  pendingLabel: string;
  variant?: "primary" | "secondary";
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant={variant} disabled={pending}>
      {icon}
      {pending ? pendingLabel : label}
    </Button>
  );
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}
