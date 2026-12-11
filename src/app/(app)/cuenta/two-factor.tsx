"use client";

import { useActionState, useState, useTransition } from "react";
import { ShieldCheck } from "lucide-react";
import { Alert, Badge, Button, Field, Input } from "@/frontend/components/ui";
import {
  confirmTotpAction,
  disableTotpAction,
  startTotpAction,
  type TotpState,
} from "@/backend/actions/cuenta";

/** Activar o desactivar la verificacion en dos pasos. */
export function TwoFactor({ enabled }: { enabled: boolean }) {
  const [setup, setSetup] = useState<TotpState | null>(null);
  const [starting, startTransition] = useTransition();
  const [confirmState, confirmAction, confirming] = useActionState<TotpState, FormData>(confirmTotpAction, {});
  const [disableState, disableAction, disabling] = useActionState<TotpState, FormData>(disableTotpAction, {});

  if (enabled) {
    return (
      <div className="space-y-3">
        <Badge tone="ok">
          <ShieldCheck size={11} />
          Activa
        </Badge>
        {disableState.error ? <Alert tone="danger">{disableState.error}</Alert> : null}
        {disableState.ok ? <Alert tone="ok">{disableState.message}</Alert> : null}
        <form action={disableAction} className="flex items-end gap-2">
          <Field label="Para desactivarla, escribi un codigo de la app">
            <Input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
          </Field>
          <Button type="submit" variant="secondary" disabled={disabling}>
            Desactivar
          </Button>
        </form>
      </div>
    );
  }

  if (confirmState.ok) return <Alert tone="ok">{confirmState.message}</Alert>;

  if (!setup?.secret) {
    return (
      <div className="space-y-3">
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          Ademas de la contrasena, al ingresar se te va a pedir un codigo de 6 digitos de tu celular.
          Si alguien consigue tu contrasena, igual no puede entrar.
        </p>
        {setup?.error ? <Alert tone="danger">{setup.error}</Alert> : null}
        <Button
          type="button"
          disabled={starting}
          onClick={() => startTransition(async () => setSetup(await startTotpAction()))}
        >
          <ShieldCheck size={14} />
          {starting ? "Preparando..." : "Activar verificacion en dos pasos"}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-xs" style={{ color: "var(--text-muted)" }}>
        <li>Abri Google Authenticator, Authy o Microsoft Authenticator.</li>
        <li>Agrega una cuenta con la opcion de ingresar una clave de configuracion (basada en tiempo) y pega esta clave.</li>
        <li>Escribi el codigo de 6 digitos que te muestra la app.</li>
      </ol>
      <p
        className="tnum rounded-lg px-3 py-2 font-mono text-sm font-bold tracking-wider break-all select-all"
        style={{ background: "var(--surface-2)", color: "var(--text)" }}
      >
        {setup.secret.match(/.{1,4}/g)?.join(" ")}
      </p>
      <p className="text-[11px] break-all" style={{ color: "var(--text-subtle)" }}>
        Desde el celular tambien podes tocar este link: <a href={setup.uri} className="underline">{setup.uri}</a>
      </p>
      {confirmState.error ? <Alert tone="danger">{confirmState.error}</Alert> : null}
      <form action={confirmAction} className="flex items-end gap-2">
        <Field label="Codigo de la app">
          <Input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus />
        </Field>
        <Button type="submit" disabled={confirming}>
          {confirming ? "Verificando..." : "Confirmar"}
        </Button>
      </form>
    </div>
  );
}
