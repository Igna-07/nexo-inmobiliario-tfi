"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Check, Pencil, Save, Trash2, Undo2 } from "lucide-react";
import { Alert, Button, Field, Input, Select, inputClasses } from "@/frontend/components/ui";
import { ACTIVITY_KINDS, ACTIVITY_KIND_LABELS, type ActivityKind } from "@/shared/domain/enums";
import {
  deleteActivityAction,
  markActivityDoneAction,
  postponeActivityAction,
  undoActivityDoneAction,
  updateActivityAction,
  type AgendaState,
} from "@/backend/actions/agenda";

/**
 * Lo que se puede hacer con una actividad ya cargada: marcarla hecha (o
 * deshacerlo), postergarla, editarla y eliminarla.
 *
 * `dueAtLocal` llega armado desde el servidor (ver `toArgDateTimeLocal`): el
 * navegador del operador puede estar en otro huso y leer el reloj durante el
 * render dejaria el valor del input atado al cliente.
 */
export interface AgendaItemEdit {
  id: string;
  kind: ActivityKind;
  subject: string;
  body: string | null;
  dueAtLocal: string;
  userId: string | null;
}

export function ItemActions({
  item,
  users,
  done = false,
}: {
  item: AgendaItemEdit;
  users: { id: string; fullName: string }[];
  /** Ya esta hecha: en vez de cerrarla se ofrece deshacer. */
  done?: boolean;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <div className="w-full sm:w-auto">
      <div className="flex flex-wrap items-center gap-1.5">
        {done ? <UndoForm activityId={item.id} /> : <DoneForm activityId={item.id} />}
        {!done ? (
          <>
            <PostponeForm activityId={item.id} days={1} label="+1 dia" />
            <PostponeForm activityId={item.id} days={7} label="+7 dias" />
          </>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
        >
          <Pencil size={13} />
          {editing ? "Cerrar" : "Editar"}
        </Button>
        {!done ? <DeleteForm activityId={item.id} /> : null}
      </div>

      {editing ? <EditForm item={item} users={users} /> : null}
    </div>
  );
}

// --- Acciones de un click --------------------------------------------------

function DoneForm({ activityId }: { activityId: string }) {
  const [state, formAction] = useActionState<AgendaState, FormData>(markActivityDoneAction, {});
  return (
    <MiniForm activityId={activityId} formAction={formAction} error={state.error}>
      <MiniButton variant="secondary">
        <Check size={13} />
        Hecha
      </MiniButton>
    </MiniForm>
  );
}

function UndoForm({ activityId }: { activityId: string }) {
  const [state, formAction] = useActionState<AgendaState, FormData>(undoActivityDoneAction, {});
  return (
    <MiniForm activityId={activityId} formAction={formAction} error={state.error}>
      <MiniButton variant="secondary">
        <Undo2 size={13} />
        Deshacer
      </MiniButton>
    </MiniForm>
  );
}

function PostponeForm({
  activityId,
  days,
  label,
}: {
  activityId: string;
  days: number;
  label: string;
}) {
  const [state, formAction] = useActionState<AgendaState, FormData>(postponeActivityAction, {});
  return (
    <MiniForm activityId={activityId} formAction={formAction} error={state.error}>
      <input type="hidden" name="days" value={days} />
      <MiniButton variant="ghost">{label}</MiniButton>
    </MiniForm>
  );
}

/** Eliminar pide confirmar en el mismo lugar: no hay como deshacerlo. */
function DeleteForm({ activityId }: { activityId: string }) {
  const [state, formAction] = useActionState<AgendaState, FormData>(deleteActivityAction, {});
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <>
        <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
          <Trash2 size={13} />
          Eliminar
        </Button>
        {state.error ? <ErrorNote>{state.error}</ErrorNote> : null}
      </>
    );
  }

  return (
    <MiniForm activityId={activityId} formAction={formAction} error={state.error}>
      <MiniButton variant="danger">Confirmar</MiniButton>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        No
      </Button>
    </MiniForm>
  );
}

function MiniForm({
  activityId,
  formAction,
  error,
  children,
}: {
  activityId: string;
  formAction: (formData: FormData) => void;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <form action={formAction} className="inline-flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="activityId" value={activityId} />
      {children}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </form>
  );
}

function MiniButton({
  variant,
  children,
}: {
  variant: "secondary" | "ghost" | "danger";
  children: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size="sm" disabled={pending}>
      {pending ? "..." : children}
    </Button>
  );
}

function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <span className="block max-w-72 text-[11px]" style={{ color: "var(--danger)" }}>
      {children}
    </span>
  );
}

// --- Edicion completa ------------------------------------------------------

function EditForm({
  item,
  users,
}: {
  item: AgendaItemEdit;
  users: { id: string; fullName: string }[];
}) {
  const [state, formAction] = useActionState<AgendaState, FormData>(updateActivityAction, {});

  return (
    <form
      action={formAction}
      className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-2"
      style={{ borderColor: "var(--border)" }}
    >
      <input type="hidden" name="activityId" value={item.id} />

      {state.error ? (
        <div className="sm:col-span-2">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
      {state.ok && state.message ? (
        <div className="sm:col-span-2">
          <Alert tone="ok">{state.message}</Alert>
        </div>
      ) : null}

      <Field label="Tipo" error={state.fieldErrors?.kind}>
        <Select name="kind" defaultValue={item.kind}>
          {ACTIVITY_KINDS.map((k) => (
            <option key={k} value={k}>
              {ACTIVITY_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Fecha y hora" error={state.fieldErrors?.dueAt} hint="Hora de Argentina">
        <Input type="datetime-local" name="dueAt" defaultValue={item.dueAtLocal} required />
      </Field>

      <Field label="Asunto" error={state.fieldErrors?.subject} className="sm:col-span-2">
        <Input name="subject" defaultValue={item.subject} required />
      </Field>

      <Field label="Notas" error={state.fieldErrors?.body} className="sm:col-span-2">
        <textarea
          name="body"
          rows={3}
          defaultValue={item.body ?? ""}
          placeholder="Direccion, telefono, que hay que llevar."
          className={inputClasses}
          style={{ borderColor: "var(--border-strong)" }}
        />
      </Field>

      <Field label="Responsable">
        <Select name="userId" defaultValue={item.userId ?? ""}>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName}
            </option>
          ))}
        </Select>
      </Field>

      <div className="flex items-end">
        <SaveButton />
      </div>
    </form>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      <Save size={14} />
      {pending ? "Guardando..." : "Guardar"}
    </Button>
  );
}
