"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Badge, Button, Field, Select } from "@/frontend/components/ui";
import {
  deactivatePortalAccessAction,
  grantPortalAccessAction,
  reactivatePortalAccessAction,
  resetPortalPasswordAction,
  type PortalAccessState,
} from "@/backend/actions/contactos";

/**
 * Bloque "Acceso al portal" de la ficha del contacto.
 *
 * Solo lo pueden operar ADMIN y MANAGER (`canManage`): el resto del staff ve
 * el estado pero no los botones. La contrasena temporal se muestra en pantalla
 * una sola vez; si el email esta configurado tambien le llega al usuario, y si
 * no, el aviso insiste en copiarla para pasarla por WhatsApp.
 */
export function PortalAccessSection({
  contactId,
  email,
  isTenant,
  isOwner,
  canManage,
  user,
}: {
  contactId: string;
  email: string | null;
  isTenant: boolean;
  isOwner: boolean;
  canManage: boolean;
  user: {
    id: string;
    email: string;
    role: string;
    isActive: boolean;
    lastLoginLabel: string | null;
  } | null;
}) {
  // El hook de la alta vive ACA arriba, y no adentro de GrantForm, a
  // proposito: apenas la alta funciona, la accion revalida la pagina y el
  // servidor pasa a mandar `user` con datos. Si el estado viviera en
  // GrantForm, React lo desmontaria al cambiar de rama (GrantForm ->
  // ExistingAccess) y la contrasena temporal desaparecia antes de que el
  // operador la pudiera copiar. Este componente en cambio no se desmonta: solo
  // le cambian las props.
  const [grantState, grantAction] = useActionState<PortalAccessState, FormData>(
    grantPortalAccessAction,
    {},
  );

  if (!isTenant && !isOwner) return null;

  if (grantState.ok && grantState.tempPassword) {
    return <TempPasswordAlert email={grantState.email} tempPassword={grantState.tempPassword} emailed={grantState.emailed} />;
  }

  return (
    <div className="space-y-3">
      {user ? (
        <ExistingAccess user={user} canManage={canManage} />
      ) : (
        <GrantForm
          contactId={contactId}
          email={email}
          isTenant={isTenant}
          isOwner={isOwner}
          canManage={canManage}
          state={grantState}
          formAction={grantAction}
        />
      )}
    </div>
  );
}

function TempPasswordAlert({
  email,
  tempPassword,
  emailed,
}: {
  email?: string;
  tempPassword: string;
  emailed?: PortalAccessState["emailed"];
}) {
  return (
    <Alert tone="ok">
      <p className="font-medium">
        Contrasena temporal para {email ?? "el usuario"}:
      </p>
      <p
        className="tnum mt-1 rounded px-2 py-1 font-mono text-sm font-bold tracking-wide select-all"
        style={{ background: "var(--surface)", color: "var(--text)" }}
      >
        {tempPassword}
      </p>
      <p className="mt-1 text-xs">
        {emailed?.ok
          ? `Ya se la mandamos por email a ${email}. Se muestra una sola vez, por si hace falta dictarsela.`
          : "Se muestra una sola vez. Copiala y pasasela por WhatsApp antes de salir de esta pantalla."}
      </p>
      {emailed && !emailed.ok ? (
        <p className="mt-1 text-xs font-medium" style={{ color: "var(--danger)" }}>
          No se pudo mandar por email: {emailed.error}
        </p>
      ) : null}
    </Alert>
  );
}

function ExistingAccess({
  user,
  canManage,
}: {
  user: {
    id: string;
    email: string;
    role: string;
    isActive: boolean;
    lastLoginLabel: string | null;
  };
  canManage: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={user.isActive ? "ok" : "neutral"}>
          {user.isActive ? "Acceso activo" : "Acceso desactivado"}
        </Badge>
      </div>
      <dl className="space-y-2 text-xs">
        <div className="flex items-baseline justify-between gap-3">
          <dt style={{ color: "var(--text-muted)" }}>Email</dt>
          <dd className="text-right font-medium break-all">{user.email}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt style={{ color: "var(--text-muted)" }}>Ultimo ingreso</dt>
          <dd className="tnum text-right font-medium">
            {user.lastLoginLabel ?? "nunca"}
          </dd>
        </div>
      </dl>

      {canManage ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {user.isActive ? (
            <>
              <ResetPasswordForm userId={user.id} />
              <DeactivateForm userId={user.id} />
            </>
          ) : (
            // Desactivado: el unico boton que tiene sentido es volver a
            // habilitarlo, y ya genera contrasena nueva.
            <ReactivateForm userId={user.id} />
          )}
        </div>
      ) : null}
    </div>
  );
}

function ResetPasswordForm({ userId }: { userId: string }) {
  const [state, formAction] = useActionState<PortalAccessState, FormData>(
    resetPortalPasswordAction,
    {},
  );

  if (state.ok && state.tempPassword) {
    return <TempPasswordAlert email={state.email} tempPassword={state.tempPassword} emailed={state.emailed} />;
  }

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="userId" value={userId} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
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

function ReactivateForm({ userId }: { userId: string }) {
  const [state, formAction] = useActionState<PortalAccessState, FormData>(
    reactivatePortalAccessAction,
    {},
  );

  // La contrasena temporal se muestra igual que en el alta: reactivar no
  // revive la vieja, el operador tiene que pasarle una nueva.
  if (state.ok && state.tempPassword) {
    return <TempPasswordAlert email={state.email} tempPassword={state.tempPassword} emailed={state.emailed} />;
  }

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="userId" value={userId} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
        Al reactivar se genera una contrasena temporal nueva: la anterior deja
        de servir.
      </p>
      <ReactivateButton />
    </form>
  );
}

function ReactivateButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="secondary" size="sm" disabled={pending}>
      {pending ? "Reactivando..." : "Reactivar acceso"}
    </Button>
  );
}

function DeactivateForm({ userId }: { userId: string }) {
  const [state, formAction] = useActionState<PortalAccessState, FormData>(
    deactivatePortalAccessAction,
    {},
  );

  if (state.ok) {
    return (
      <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
        Acceso desactivado.
      </p>
    );
  }

  return (
    <details className="group">
      <summary
        className="cursor-pointer list-none text-xs font-medium hover:underline"
        style={{ color: "var(--danger)" }}
      >
        Desactivar acceso
      </summary>
      <form
        action={formAction}
        className="mt-2 space-y-2 rounded-lg border p-3"
        style={{ borderColor: "var(--border-strong)", background: "var(--surface-2)" }}
      >
        <input type="hidden" name="userId" value={userId} />
        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          El usuario no va a poder iniciar sesion en el portal hasta que se le
          vuelva a dar acceso.
        </p>
        <DeactivateButton />
      </form>
    </details>
  );
}

function DeactivateButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="danger" size="sm" disabled={pending}>
      {pending ? "Desactivando..." : "Confirmar desactivacion"}
    </Button>
  );
}

function GrantForm({
  contactId,
  email,
  isTenant,
  isOwner,
  canManage,
  state,
  formAction,
}: {
  contactId: string;
  email: string | null;
  isTenant: boolean;
  isOwner: boolean;
  canManage: boolean;
  state: PortalAccessState;
  formAction: (payload: FormData) => void;
}) {
  if (!canManage) {
    return (
      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
        Este contacto todavia no tiene usuario de portal.
      </p>
    );
  }

  if (!email) {
    return (
      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
        Para dar acceso al portal primero hace falta un email en la ficha.
      </p>
    );
  }

  const both = isTenant && isOwner;

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="contactId" value={contactId} />
      {!both ? (
        <input type="hidden" name="role" value={isTenant ? "TENANT" : "LANDLORD"} />
      ) : null}

      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      {both ? (
        <Field label="Acceso como">
          <Select name="role" defaultValue="TENANT">
            <option value="TENANT">Inquilino</option>
            <option value="LANDLORD">Propietario</option>
          </Select>
        </Field>
      ) : null}

      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
        Se crea un usuario con el email {email} y una contrasena temporal que
        se muestra una sola vez.
      </p>

      <GrantButton />
    </form>
  );
}

function GrantButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? "Creando..." : "Dar acceso"}
    </Button>
  );
}
