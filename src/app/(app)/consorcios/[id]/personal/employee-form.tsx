"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Save } from "lucide-react";
import { Alert, Button, Card, CardBody, CardHeader, Field, Input, inputClasses } from "@/frontend/components/ui";
import { createEmployeeAction, updateEmployeeAction, type ActionState } from "@/backend/actions/consorcios";

/**
 * Alta y edicion de un empleado del consorcio, compartido entre las dos
 * pantallas (mismo patron que `ConsortiumForm`).
 */

const CCT_589_CATEGORIES = [
  "Encargado permanente con vivienda",
  "Encargado permanente sin vivienda",
  "Ayudante permanente con vivienda",
  "Ayudante permanente sin vivienda",
  "Personal con media jornada",
  "Suplente",
] as const;

export interface EmployeeFormValues {
  employeeId?: string;
  fullName: string;
  cuil: string;
  category: string;
  startDate: string;
  basic: string;
  seniorityPerYear: string;
  extras: string;
  pensionPct: string;
  pamiPct: string;
  healthPct: string;
  unionPct: string;
}

export const EMPTY_EMPLOYEE: EmployeeFormValues = {
  fullName: "",
  cuil: "",
  category: "",
  startDate: "",
  basic: "",
  seniorityPerYear: "",
  extras: "",
  pensionPct: "11",
  pamiPct: "3",
  healthPct: "3",
  unionPct: "2",
};


export function EmployeeForm({
  consortiumId,
  initial,
  mode,
}: {
  consortiumId: string;
  initial: EmployeeFormValues;
  mode: "create" | "edit";
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    mode === "create" ? createEmployeeAction : updateEmployeeAction,
    {},
  );

  const v = (key: keyof EmployeeFormValues) => state.values?.[key] ?? initial[key] ?? "";
  const err = (key: string) => state.fieldErrors?.[key];

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="consortiumId" value={consortiumId} />
      {initial.employeeId ? <input type="hidden" name="employeeId" value={initial.employeeId} /> : null}
      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Card>
        <CardHeader title="Datos del empleado" />
        <CardBody className="space-y-4">
          <Field label="Nombre y apellido" error={err("fullName")}>
            <Input name="fullName" defaultValue={v("fullName")} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="CUIL" error={err("cuil")}>
              <Input name="cuil" defaultValue={v("cuil")} placeholder="20-12345678-9" required />
            </Field>
            <Field label="Fecha de ingreso" error={err("startDate")}>
              <Input type="date" name="startDate" defaultValue={v("startDate")} required />
            </Field>
          </div>
          <Field label="Categoria" error={err("category")} hint="CCT 589/10, FATERYH-SUTERH">
            <Input name="category" list="cct-589-categorias" defaultValue={v("category")} required />
            <datalist id="cct-589-categorias">
              {CCT_589_CATEGORIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Remuneracion"
          subtitle="Los montos salen de la escala vigente FATERYH-SUTERH y cambian con cada paritaria"
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Basico mensual" error={err("basic")}>
              <Input name="basic" inputMode="decimal" defaultValue={v("basic")} required />
            </Field>
            <Field label="Adicional por antiguedad (por ano)" error={err("seniorityPerYear")} hint="Opcional">
              <Input name="seniorityPerYear" inputMode="decimal" defaultValue={v("seniorityPerYear")} />
            </Field>
          </div>
          <Field
            label="Adicionales fijos"
            error={err("extras")}
            hint='Uno por linea: "concepto; importe". Opcional.'
          >
            <textarea
              name="extras"
              rows={3}
              defaultValue={v("extras")}
              placeholder={"Retiro de residuos; 15000\nZona desfavorable; 8000"}
              className={inputClasses}
              style={{ borderColor: "var(--border-strong)" }}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Descuentos" subtitle="Porcentajes sobre el total remunerativo" />
        <CardBody>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Jubilacion (%)" error={err("pensionPct")}>
              <Input name="pensionPct" inputMode="decimal" defaultValue={v("pensionPct")} />
            </Field>
            <Field label="INSSJP / PAMI (%)" error={err("pamiPct")}>
              <Input name="pamiPct" inputMode="decimal" defaultValue={v("pamiPct")} />
            </Field>
            <Field label="Obra social (%)" error={err("healthPct")}>
              <Input name="healthPct" inputMode="decimal" defaultValue={v("healthPct")} />
            </Field>
            <Field label="Sindicato SUTERH (%)" error={err("unionPct")}>
              <Input name="unionPct" inputMode="decimal" defaultValue={v("unionPct")} />
            </Field>
          </div>
        </CardBody>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Link
          href={`/consorcios/${consortiumId}`}
          className="text-sm font-medium"
          style={{ color: "var(--text-muted)" }}
        >
          Cancelar
        </Link>
        <SubmitButton mode={mode} />
      </div>
    </form>
  );
}

function SubmitButton({ mode }: { mode: "create" | "edit" }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending}>
      <Save size={15} />
      {pending ? "Guardando..." : mode === "create" ? "Agregar empleado" : "Guardar cambios"}
    </Button>
  );
}
