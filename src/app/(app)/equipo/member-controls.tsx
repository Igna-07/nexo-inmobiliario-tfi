"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { USER_ROLE_LABELS, type UserRole } from "@/lib/domain/enums";
import {
  createMemberAction,
  resetMemberPasswordAction,
  setMemberActiveAction,
  setMemberRoleAction,
  type MemberActionState,
  type RowActionState,
} from "./actions";

/** Roles que se pueden asignar desde esta pantalla, en el orden del <select>. */
const ASSIGNABLE_ROLES: UserRole[] = ["AGENT", "MANAGER", "ACCOUNTANT", "ADMIN"];

function TempPasswordAlert({
  email,
  tempPassword,
  emailed,
}: {
  email?: string;
  tempPassword: string;
  emailed?: MemberActionState["emailed"];
}) {
  return (
    <Alert tone="ok">
      <p className="font-medium">Contrasena temporal para {email ?? "el usuario"}:</p>
      <p
        className="tnum mt-1 rounded px-2 py-1 font-mono text-sm font-bold tracking-wide select-all"
        style={{ background: "var(--surface)", color: "var(--text)" }}
      >
        {tempPassword}
      </p>
      <p className="mt-1 text-xs">
        {emailed?.ok
          ? `Ya se la mandamos por email a ${email}. Se muestra una sola vez, por si hace falta dictarsela.`
          : "Se muestra una sola vez. Copiala y pasasela antes de salir de esta pantalla."}
      </p>
      {emailed && !emailed.ok ? (
        <p className="mt-1 text-xs font-medium" style={{ color: "var(--danger)" }}>
          No se pudo mandar por email: {emailed.error}
        </p>
      ) : null}
    </Alert>
  );
}

// --- Alta ---------------------------------------------------------------

export function NewMemberForm({ canGrantAdmin }: { canGrantAdmin: boolean }) {
  const [state, formAction] = useActionState<MemberActionState, FormData>(createMemberAction, {});

  if (state.ok && state.tempPassword) {
    return (
      <div className="space-y-3">
        <TempPasswordAlert email={state.email} tempPassword={state.tempPassword} emailed={state.emailed} />
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          Para sumar a otra persona, recarga la pagina.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      {state.error ? (
        <div className="sm:col-span-2">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
      <Field label="Nombre y apellido">
        <Input name="fullName" required />
      </Field>
      <Field label="Email">
        <Input type="email" name="email" required />
      </Field>
      <Field label="Telefono" hint="Opcional">
        <Input name="phone" />
      </Field>
      <Field label="Rol">
        <Select name="role" defaultValue="AGENT">
          <option value="AGENT">Vendedor</option>
          <option value="MANAGER">Gerente</option>
          <option value="ACCOUNTANT">Contable</option>
          {canGrantAdmin ? <option value="ADMIN">Administrador</option> : null}
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <NewMemberButton />
      </div>
    </form>
  );
}

function NewMemberButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Sumando..." : "Sumar al equipo"}
    </Button>
  );
}

// --- Fila de "Miembros" ---------------------------------------------------

export function MemberRoleSelect({
  userId,
  role,
  canGrantAdmin,
}: {
  userId: string;
  role: UserRole;
  canGrantAdmin: boolean;
}) {
  const [state, formAction] = useActionState<RowActionState, FormData>(setMemberRoleAction, {});
  const options = ASSIGNABLE_ROLES.filter((r) => r !== "ADMIN" || canGrantAdmin || r === role);

  return (
    <form action={formAction}>
      <input type="hidden" name="userId" value={userId} />
      <select
        name="role"
        defaultValue={role}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        aria-label="Rol"
        className="rounded-md border bg-[var(--surface)] px-2 py-1 text-xs"
        style={{ borderColor: "var(--border-strong)" }}
      >
        {options.map((r) => (
          <option key={r} value={r}>
            {USER_ROLE_LABELS[r]}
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

export function MemberActiveToggle({ userId, isActive }: { userId: string; isActive: boolean }) {
  const [state, formAction] = useActionState<RowActionState, FormData>(setMemberActiveAction, {});

  return (
    <form action={formAction} className="inline-block">
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="active" value={String(!isActive)} />
      <ToggleButton isActive={isActive} />
      {state.error ? (
        <p className="mt-1 max-w-48 text-[11px]" style={{ color: "var(--danger)" }}>
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

function ToggleButton({ isActive }: { isActive: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={isActive ? "danger" : "secondary"} size="sm" disabled={pending}>
      {pending ? "..." : isActive ? "Desactivar" : "Reactivar"}
    </Button>
  );
}

export function MemberResetPassword({ userId }: { userId: string }) {
  const [state, formAction] = useActionState<MemberActionState, FormData>(resetMemberPasswordAction, {});

  if (state.ok && state.tempPassword) {
    return <TempPasswordAlert email={state.email} tempPassword={state.tempPassword} emailed={state.emailed} />;
  }

  return (
    <form action={formAction} className="inline-block">
      <input type="hidden" name="userId" value={userId} />
      {state.error ? (
        <p className="mb-1 max-w-48 text-[11px]" style={{ color: "var(--danger)" }}>
          {state.error}
        </p>
      ) : null}
      <ResetButton />
    </form>
  );
}

function ResetButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="secondary" size="sm" disabled={pending}>
      {pending ? "Generando..." : "Restablecer contrasena"}
    </Button>
  );
}
