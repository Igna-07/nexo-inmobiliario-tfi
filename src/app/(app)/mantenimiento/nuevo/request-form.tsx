"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Save } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
} from "@/frontend/components/ui";
import {
  COST_RESPONSIBILITIES,
  COST_RESPONSIBILITY_LABELS,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_PRIORITY_LABELS,
} from "@/shared/domain/enums";
import { createRequestAction, type MaintenanceState } from "@/backend/actions/mantenimiento";

export function RequestForm({
  units,
  defaultUnitId,
}: {
  units: { id: string; label: string; occupied: boolean }[];
  defaultUnitId: string;
}) {
  const [state, formAction] = useActionState<MaintenanceState, FormData>(
    createRequestAction,
    {},
  );

  const v = (key: string, fallback = "") => state.values?.[key] ?? fallback;
  const err = (key: string) => state.fieldErrors?.[key];

  return (
    <form action={formAction} className="space-y-6">
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Card>
        <CardHeader title="El problema" />
        <CardBody className="space-y-4">
          <Field label="Unidad" error={err("unitId")}>
            <Select name="unitId" defaultValue={v("unitId", defaultUnitId)} required>
              <option value="">Elegi una unidad</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                  {u.occupied ? "" : "  (sin alquilar)"}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Que pasa"
            error={err("title")}
            hint="Una linea. El detalle va abajo."
          >
            <Input
              name="title"
              defaultValue={v("title")}
              placeholder="Perdida de agua en bajo mesada"
              required
            />
          </Field>

          <Field label="Detalle" error={err("description")}>
            <textarea
              name="description"
              defaultValue={v("description")}
              rows={4}
              className="block w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
              style={{ borderColor: "var(--border-strong)" }}
              placeholder="Lo que reporto el inquilino, en sus palabras."
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Clasificacion"
          subtitle="Define el orden en que se atiende y quien paga"
        />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field
            label="Urgencia"
            error={err("priority")}
            hint="Emergencia solo si hay riesgo"
          >
            <Select name="priority" defaultValue={v("priority", "MEDIUM")}>
              {MAINTENANCE_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {MAINTENANCE_PRIORITY_LABELS[p]}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="A cargo de" error={err("costResponsibility")}>
            <Select
              name="costResponsibility"
              defaultValue={v("costResponsibility", "UNDECIDED")}
            >
              {COST_RESPONSIBILITIES.map((c) => (
                <option key={c} value={c}>
                  {COST_RESPONSIBILITY_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Reportado por" error={err("reportedBy")}>
            <Select name="reportedBy" defaultValue={v("reportedBy", "TENANT")}>
              <option value="TENANT">Inquilino</option>
              <option value="OWNER">Propietario</option>
              <option value="STAFF">Equipo interno</option>
              <option value="INSPECTION">Inspeccion</option>
            </Select>
          </Field>
        </CardBody>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Link
          href="/mantenimiento"
          className="text-sm font-medium"
          style={{ color: "var(--text-muted)" }}
        >
          Cancelar
        </Link>
        <SubmitButton />
      </div>
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending}>
      <Save size={15} />
      {pending ? "Guardando..." : "Crear reclamo"}
    </Button>
  );
}
