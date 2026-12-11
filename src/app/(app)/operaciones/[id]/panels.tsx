"use client";

import { useActionState, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { AlertTriangle, Check, FileSignature, Key } from "lucide-react";
import { Alert, Button, Field, Input, Select } from "@/frontend/components/ui";
import { formatMoney } from "@/shared/utils/money";
import {
  advanceDealStatusAction,
  markDealFallenAction,
  setTeamPaidAction,
  updateDealTeamAction,
  type DealState,
} from "@/backend/actions/operaciones";
import type { DealStatus } from "@/shared/domain/enums";

/** Botones de avance de estado y el formulario de caida, todo en un panel. */
export function StatusPanel({ dealId, status }: { dealId: string; status: DealStatus }) {
  const [advanceState, advanceAction] = useActionState<DealState, FormData>(advanceDealStatusAction, {});
  const [fallenState, fallenAction] = useActionState<DealState, FormData>(markDealFallenAction, {});
  const [showFallen, setShowFallen] = useState(false);

  const canAdvance = status === "RESERVED" || status === "SIGNED";
  const nextStep =
    status === "RESERVED"
      ? { to: "SIGNED", label: "Firmar boleto / contrato", icon: <FileSignature size={14} /> }
      : status === "SIGNED"
        ? { to: "CLOSED", label: "Escriturar / entregar", icon: <Key size={14} /> }
        : null;

  return (
    <div className="space-y-4">
      {advanceState.error ? <Alert tone="danger">{advanceState.error}</Alert> : null}
      {advanceState.ok && advanceState.message ? <Alert tone="ok">{advanceState.message}</Alert> : null}
      {fallenState.error ? <Alert tone="danger">{fallenState.error}</Alert> : null}

      {nextStep ? (
        <form action={advanceAction}>
          <input type="hidden" name="dealId" value={dealId} />
          <input type="hidden" name="status" value={nextStep.to} />
          <AdvanceButton label={nextStep.label} icon={nextStep.icon} />
        </form>
      ) : null}

      {canAdvance ? (
        showFallen ? (
          <form action={fallenAction} className="space-y-3 border-t pt-4" style={{ borderColor: "var(--border)" }}>
            <input type="hidden" name="dealId" value={dealId} />
            <Field label="Motivo de la caida" error={fallenState.fieldErrors?.fallenReason}>
              <Input name="fallenReason" placeholder="Se arrepintio, no salio el credito, etc." required />
            </Field>
            <div className="flex gap-2">
              <FallenButton />
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowFallen(false)}>
                Cancelar
              </Button>
            </div>
          </form>
        ) : (
          <Button
            type="button"
            variant="danger"
            size="sm"
            className="w-full"
            onClick={() => setShowFallen(true)}
          >
            <AlertTriangle size={14} />
            Marcar como caida
          </Button>
        )
      ) : null}

      {!canAdvance ? (
        <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
          Esta operacion ya esta cerrada, no admite mas cambios de estado.
        </p>
      ) : null}
    </div>
  );
}

function AdvanceButton({ label, icon }: { label: string; icon: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending ? <Check size={14} /> : icon}
      {pending ? "Guardando..." : label}
    </Button>
  );
}

function FallenButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="danger" size="sm" disabled={pending}>
      {pending ? "Guardando..." : "Confirmar caida"}
    </Button>
  );
}

interface TeamMember {
  id: string;
  fullName: string;
}

/**
 * Comisiones internas de captador y closer: cuanto cobra cada uno, si ya se le
 * pago, y (para ADMIN/MANAGER) los botones de pago y el formulario para
 * reasignar quien es quien y a que porcentaje.
 */
export function TeamPanel({
  dealId,
  status,
  currency,
  canManage,
  agents,
  captor,
  closer,
  captorSharePct,
  closerSharePct,
  effectiveCaptorPct,
  effectiveCloserPct,
  captorCents,
  closerCents,
  agencyCents,
  captorPaidAt,
  closerPaidAt,
}: {
  dealId: string;
  status: DealStatus;
  currency: string;
  canManage: boolean;
  agents: TeamMember[];
  captor: TeamMember | null;
  closer: TeamMember | null;
  captorSharePct: number | null;
  closerSharePct: number | null;
  effectiveCaptorPct: number;
  effectiveCloserPct: number;
  captorCents: number;
  closerCents: number;
  agencyCents: number;
  captorPaidAt: string | null;
  closerPaidAt: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const money = (c: number) => formatMoney(c, { currency, hideDecimals: true });
  const bothPaid = captorPaidAt !== null && closerPaidAt !== null;
  const canEdit = canManage && !(status === "CLOSED" && bothPaid);

  const statusText = (paidAt: string | null) =>
    status !== "CLOSED" ? "Se gana al escriturar" : paidAt ? `Pagada el ${paidAt}` : "Pendiente de pago";

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <MemberRow
          label="Captador"
          name={captor?.fullName ?? "sin asignar"}
          pct={effectiveCaptorPct}
          isDefault={captorSharePct === null}
          amount={money(captorCents)}
          status={statusText(captorPaidAt)}
        >
          {canManage && status === "CLOSED" ? (
            <PayButton dealId={dealId} member="captor" paid={captorPaidAt !== null} />
          ) : null}
        </MemberRow>
        <MemberRow
          label="Closer"
          name={closer?.fullName ?? "sin asignar"}
          pct={effectiveCloserPct}
          isDefault={closerSharePct === null}
          amount={money(closerCents)}
          status={statusText(closerPaidAt)}
        >
          {canManage && status === "CLOSED" ? (
            <PayButton dealId={dealId} member="closer" paid={closerPaidAt !== null} />
          ) : null}
        </MemberRow>
      </dl>

      <div className="flex items-center justify-between border-t pt-3 text-xs" style={{ borderColor: "var(--border)" }}>
        <span style={{ color: "var(--text-subtle)" }}>Queda para la agencia</span>
        <span className="tnum font-medium">{money(agencyCents)}</span>
      </div>

      {canEdit ? (
        editing ? (
          <EditTeamForm
            dealId={dealId}
            agents={agents}
            captorId={captor?.id ?? ""}
            agentId={closer?.id ?? ""}
            captorSharePct={captorSharePct}
            closerSharePct={closerSharePct}
            onDone={() => setEditing(false)}
          />
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
            Cambiar captador / closer
          </Button>
        )
      ) : null}
    </div>
  );
}

function MemberRow({
  label,
  name,
  pct,
  isDefault,
  amount,
  status,
  children,
}: {
  label: string;
  name: string;
  pct: number;
  isDefault: boolean;
  amount: string;
  status: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-lg border p-3" style={{ borderColor: "var(--border)" }}>
      <p className="text-xs font-medium" style={{ color: "var(--text-subtle)" }}>
        {label}
      </p>
      <p className="mt-0.5 text-sm font-medium">{name}</p>
      <p className="tnum mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
        {(pct * 100).toFixed(2)}% {isDefault ? "(por defecto)" : ""}
      </p>
      <p className="tnum mt-1 text-lg font-medium">{amount}</p>
      <p className="mt-1 text-xs" style={{ color: "var(--text-subtle)" }}>
        {status}
      </p>
      {children ? <div className="mt-2">{children}</div> : null}
    </div>
  );
}

function PayButton({ dealId, member, paid }: { dealId: string; member: "captor" | "closer"; paid: boolean }) {
  const [state, action] = useActionState<DealState, FormData>(setTeamPaidAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="dealId" value={dealId} />
      <input type="hidden" name="member" value={member} />
      <input type="hidden" name="paid" value={paid ? "0" : "1"} />
      {state.error ? (
        <p className="mb-1 text-xs" style={{ color: "var(--danger)" }}>
          {state.error}
        </p>
      ) : null}
      <SubmitSmall label={paid ? "Deshacer" : "Marcar pagada"} variant={paid ? "ghost" : "secondary"} />
    </form>
  );
}

function SubmitSmall({ label, variant }: { label: string; variant: "ghost" | "secondary" }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant={variant} disabled={pending}>
      {pending ? "Guardando..." : label}
    </Button>
  );
}

function EditTeamForm({
  dealId,
  agents,
  captorId,
  agentId,
  captorSharePct,
  closerSharePct,
  onDone,
}: {
  dealId: string;
  agents: TeamMember[];
  captorId: string;
  agentId: string;
  captorSharePct: number | null;
  closerSharePct: number | null;
  onDone: () => void;
}) {
  const [state, action] = useActionState<DealState, FormData>(updateDealTeamAction, {});

  return (
    <form action={action} className="space-y-3 border-t pt-3" style={{ borderColor: "var(--border)" }}>
      <input type="hidden" name="dealId" value={dealId} />
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="ok">{state.message}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Captador">
          <Select name="captorId" defaultValue={captorId}>
            <option value="">Sin asignar</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.fullName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Closer">
          <Select name="agentId" defaultValue={agentId}>
            <option value="">Sin asignar</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.fullName}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Comision captador (%)" hint="Vacio = default de la inmobiliaria">
          <Input
            name="captorSharePct"
            inputMode="decimal"
            defaultValue={captorSharePct !== null ? String(captorSharePct * 100) : ""}
          />
        </Field>
        <Field label="Comision closer (%)" hint="Vacio = default de la inmobiliaria">
          <Input
            name="closerSharePct"
            inputMode="decimal"
            defaultValue={closerSharePct !== null ? String(closerSharePct * 100) : ""}
          />
        </Field>
      </div>

      <div className="flex gap-2">
        <SaveTeamButton />
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function SaveTeamButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? "Guardando..." : "Guardar"}
    </Button>
  );
}
