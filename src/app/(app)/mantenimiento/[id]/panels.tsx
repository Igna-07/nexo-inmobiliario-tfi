"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Check, Lock, Plus, Save } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Money,
  Select,
  inputClasses,
  type Tone,
} from "@/frontend/components/ui";
import {
  COST_RESPONSIBILITIES,
  COST_RESPONSIBILITY_LABELS,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUSES,
  MAINTENANCE_STATUS_LABELS,
  WORK_ORDER_STATUSES,
  WORK_ORDER_STATUS_LABELS,
} from "@/shared/domain/enums";
import {
  createWorkOrderAction,
  updateRequestAction,
  updateRequestStatusAction,
  updateWorkOrderAction,
  type MaintenanceState,
} from "@/backend/actions/mantenimiento";

/** Cambio de estado del reclamo. */
export function StatusPanel({
  requestId,
  status,
}: {
  requestId: string;
  status: string;
}) {
  const [state, formAction] = useActionState<MaintenanceState, FormData>(
    updateRequestStatusAction,
    {},
  );

  return (
    <Card>
      <CardHeader
        title="Estado del reclamo"
        subtitle="Al resolverlo se le avisa a quien lo reporto"
      />
      <CardBody className="space-y-3">
        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
        {state.ok && state.message ? (
          <Alert tone="ok">{state.message}</Alert>
        ) : null}

        <form action={formAction} className="space-y-3">
          <input type="hidden" name="requestId" value={requestId} />
          <Field label="Estado">
            <Select name="status" defaultValue={status}>
              {MAINTENANCE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {MAINTENANCE_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
          <SubmitButton label="Actualizar estado" icon={<Check size={14} />} />
        </form>
      </CardBody>
    </Card>
  );
}

/**
 * Correccion del reclamo: lo que se cargo mal el primer dia.
 *
 * Arranca cerrado porque es la accion menos frecuente del panel, y queda
 * deshabilitado del todo cuando el reclamo ya se cerro (ahi es historia) o
 * cuando alguna de sus ordenes ya se liquido al propietario.
 */
export function RequestEditPanel({
  requestId,
  units,
  current,
  editable,
  canRepoint,
}: {
  requestId: string;
  units: { id: string; label: string }[];
  current: {
    title: string;
    description: string;
    unitId: string;
    priority: string;
    costResponsibility: string;
  };
  /** El reclamo sigue abierto. */
  editable: boolean;
  /** Ninguna orden del reclamo entro en una liquidacion vigente. */
  canRepoint: boolean;
}) {
  const [state, formAction] = useActionState<MaintenanceState, FormData>(updateRequestAction, {});
  const [open, setOpen] = useState(false);

  if (!editable) {
    return (
      <Card>
        <CardHeader title="Corregir el reclamo" />
        <CardBody>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Un reclamo cerrado no se edita. Si hay algo mal cargado, volvelo a
            un estado abierto desde el panel de arriba y corregilo.
          </p>
        </CardBody>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Corregir el reclamo"
        subtitle="Que pasa, unidad, urgencia y quien paga"
        action={
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="text-xs font-medium"
            style={{ color: "var(--accent-text)" }}
          >
            {open ? "Cerrar" : "Editar"}
          </button>
        }
      />
      {open ? (
        <CardBody className="space-y-3">
          {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
          {state.ok && state.message ? <Alert tone="ok">{state.message}</Alert> : null}

          <form action={formAction} className="space-y-3">
            <input type="hidden" name="requestId" value={requestId} />

            <Field label="Que pasa" error={state.fieldErrors?.title}>
              <Input name="title" defaultValue={current.title} required />
            </Field>

            <Field label="Detalle" error={state.fieldErrors?.description}>
              <textarea
                name="description"
                rows={4}
                defaultValue={current.description}
                className={inputClasses}
                style={{ borderColor: "var(--border-strong)" }}
              />
            </Field>

            <Field
              label="Unidad"
              error={state.fieldErrors?.unitId}
              hint={
                canRepoint
                  ? "Si el reclamo quedo cargado contra otra unidad, cambiala aca"
                  : "No se puede cambiar: ya hay una orden descontada en una liquidacion"
              }
            >
              <Select
                name={canRepoint ? "unitId" : undefined}
                defaultValue={current.unitId}
                disabled={!canRepoint}
                required={canRepoint}
              >
                <option value="">Elegi una unidad</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </Select>
            </Field>

            {/* Un select deshabilitado no se envia: la unidad actual viaja
                igual para que la accion no la lea como "sin unidad". */}
            {!canRepoint ? (
              <input type="hidden" name="unitId" value={current.unitId} />
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Urgencia" error={state.fieldErrors?.priority}>
                <Select name="priority" defaultValue={current.priority}>
                  {MAINTENANCE_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {MAINTENANCE_PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="A cargo de" error={state.fieldErrors?.costResponsibility}>
                <Select name="costResponsibility" defaultValue={current.costResponsibility}>
                  {COST_RESPONSIBILITIES.map((c) => (
                    <option key={c} value={c}>
                      {COST_RESPONSIBILITY_LABELS[c]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <SubmitButton label="Guardar cambios" icon={<Save size={14} />} />
          </form>
        </CardBody>
      ) : null}
    </Card>
  );
}

/** Alta de una orden de trabajo. */
export function WorkOrderForm({
  requestId,
  vendors,
  defaultChargeToOwner,
}: {
  requestId: string;
  vendors: { id: string; displayName: string }[];
  defaultChargeToOwner: boolean;
}) {
  const [state, formAction] = useActionState<MaintenanceState, FormData>(
    createWorkOrderAction,
    {},
  );

  return (
    <Card>
      <CardHeader
        title="Nueva orden de trabajo"
        subtitle="Lo que se le encarga a un proveedor"
      />
      <CardBody className="space-y-3">
        {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
        {state.ok && state.message ? (
          <Alert tone="ok">{state.message}</Alert>
        ) : null}

        <form action={formAction} className="space-y-3">
          <input type="hidden" name="requestId" value={requestId} />

          <Field label="Proveedor">
            <Select name="vendorId" defaultValue="">
              <option value="">Sin asignar todavia</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.displayName}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Que hay que hacer">
            <Input name="description" placeholder="Cambiar flexible y rejilla" />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Presupuesto" hint="Opcional">
              <Input name="quoted" inputMode="decimal" placeholder="85.000" />
            </Field>
            <Field label="Agendada para">
              <Input name="scheduledAt" type="date" />
            </Field>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              name="chargeToOwner"
              defaultChecked={defaultChargeToOwner}
              className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
            />
            <span>
              <span className="block text-[13px] font-medium">
                Se le descuenta al propietario
              </span>
              <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
                Al terminarla, el costo entra en su proxima liquidacion.
              </span>
            </span>
          </label>

          <SubmitButton label="Crear orden" icon={<Plus size={14} />} />
        </form>
      </CardBody>
    </Card>
  );
}

export interface OrderView {
  id: string;
  number: string;
  description: string | null;
  status: string;
  statusLabel: string;
  tone: Tone;
  vendorName: string | null;
  quoted: string | null;
  actual: string;
  actualLabel: string | null;
  chargeToOwner: boolean;
  scheduledAt: string | null;
  completedAt: string | null;
  /** Ya entro en una liquidacion: no se puede tocar el costo. */
  locked: boolean;
}

/**
 * Fila editable de una orden de trabajo.
 *
 * Se bloquea cuando la orden ya fue descontada en una liquidacion: cambiarle el
 * costo despues dejaria al propietario con un descuento que no coincide con
 * ningun comprobante.
 */
export function WorkOrderRow({ order }: { order: OrderView }) {
  const [state, formAction] = useActionState<MaintenanceState, FormData>(
    updateWorkOrderAction,
    {},
  );
  const [open, setOpen] = useState(false);

  return (
    <div
      className="rounded-lg border p-4"
      style={{ borderColor: "var(--border)" }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="tnum text-[13px] font-medium">{order.number}</span>
            <Badge tone={order.tone}>{order.statusLabel}</Badge>
            {order.chargeToOwner ? (
              <Badge tone="accent">Al propietario</Badge>
            ) : null}
            {order.locked ? (
              <Badge tone="neutral">
                <Lock size={10} />
                Liquidada
              </Badge>
            ) : null}
          </div>

          <p className="mt-1 text-sm">{order.description ?? "Sin detalle"}</p>

          <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
            {[
              order.vendorName,
              order.scheduledAt ? `agendada ${order.scheduledAt}` : null,
              order.completedAt ? `terminada ${order.completedAt}` : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Sin proveedor asignado"}
          </p>
        </div>

        <div className="shrink-0 text-right">
          {order.actualLabel ? (
            <Money className="text-[13px] font-semibold">{order.actualLabel}</Money>
          ) : order.quoted ? (
            <>
              <Money className="text-[13px]" tone="info">
                {order.quoted}
              </Money>
              <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                presupuestado
              </p>
            </>
          ) : (
            <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
              sin costo
            </span>
          )}

          {!order.locked ? (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="mt-1 block text-xs font-medium"
              style={{ color: "var(--accent-text)" }}
            >
              {open ? "Cerrar" : "Editar"}
            </button>
          ) : null}
        </div>
      </div>

      {open && !order.locked ? (
        <form
          action={formAction}
          className="mt-4 space-y-3 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <input type="hidden" name="orderId" value={order.id} />

          {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
          {state.ok && state.message ? (
            <Alert tone="ok">{state.message}</Alert>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Estado">
              <Select name="status" defaultValue={order.status}>
                {WORK_ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {WORK_ORDER_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Costo real"
              hint="Obligatorio para darla por terminada"
            >
              <Input
                name="actual"
                defaultValue={order.actual}
                inputMode="decimal"
                placeholder="92.000"
              />
            </Field>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              name="chargeToOwner"
              defaultChecked={order.chargeToOwner}
              className="size-4 shrink-0 accent-[var(--accent)]"
            />
            <span className="text-[13px]">Se le descuenta al propietario</span>
          </label>

          <SubmitButton label="Guardar orden" icon={<Save size={14} />} />
        </form>
      ) : null}
    </div>
  );
}

function SubmitButton({
  label,
  icon,
}: {
  label: string;
  icon: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {icon}
      {pending ? "Guardando..." : label}
    </Button>
  );
}
