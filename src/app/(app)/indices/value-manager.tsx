"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Money,
  Select,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";
import {
  deleteIndexValueAction,
  saveIndexValueAction,
  type ValueFormState,
} from "@/backend/actions/indices";

export interface ValueRow {
  id: string;
  kind: string;
  /** La fecha en formato de <input type="date">, calculada en el servidor. */
  dateInput: string;
  dateLabel: string;
  valueLabel: string;
  /** El valor con coma decimal, listo para editar. */
  valueInput: string;
  source: string | null;
}

/**
 * CARGA Y CORRECCION DE VALORES DE INDICES
 *
 * El IPC, el CER y el CVS no tienen API: alguien los lee de la publicacion del
 * INDEC y los escribe aca. Y cualquier valor, venga de donde venga, se puede
 * corregir o borrar desde la misma pantalla en la que se ve: antes esta
 * pantalla era de solo lectura y un valor cargado mal no habia forma de
 * arreglarlo sin entrar a la base.
 *
 * "Editar" no es otra accion: carga la fila en el formulario y lo manda con
 * "sobrescribir" marcado, porque la clave de la serie es (pais, indice, fecha)
 * y corregir es justamente volver a cargar esa misma fecha.
 *
 * Las fechas llegan ya formateadas del servidor: leer el reloj durante el
 * render del cliente da un dia distinto al del servidor y rompe la hidratacion.
 */
export function IndexValueManager({
  kinds,
  rows,
  defaultDate,
}: {
  kinds: { kind: string; label: string }[];
  rows: ValueRow[];
  defaultDate: string;
}) {
  const [state, saveAction] = useActionState<ValueFormState, FormData>(
    saveIndexValueAction,
    {},
  );
  const [delState, deleteAction] = useActionState<ValueFormState, FormData>(
    deleteIndexValueAction,
    {},
  );

  const [kind, setKind] = useState(kinds[0]?.kind ?? "IPC");
  const [date, setDate] = useState(defaultDate);
  const [value, setValue] = useState("");
  const [overwrite, setOverwrite] = useState(false);

  const editRow = (row: ValueRow) => {
    setKind(row.kind);
    setDate(row.dateInput);
    setValue(row.valueInput);
    // Se marca solo: la fila ya existe, pedirle al operador que confirme que
    // quiere sobrescribir lo que acaba de elegir editar seria un paso vacio.
    setOverwrite(true);
  };

  return (
    <Card>
      <CardHeader
        title="Carga y correccion de valores"
        subtitle="El IPC, el CER y el CVS no tienen API: se cargan a mano"
      />
      <CardBody>
        {state.error ? (
          <div className="mb-4">
            <Alert tone="danger" title="Revisa antes de guardar">
              {state.error}
            </Alert>
          </div>
        ) : null}
        {state.ok && state.message ? (
          <div className="mb-4">
            <Alert tone="ok">{state.message}</Alert>
          </div>
        ) : null}

        <form action={saveAction} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Indice">
              <Select
                name="kind"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                {kinds.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fecha del valor" hint="El dia que publica el organismo">
              <Input
                name="date"
                type="date"
                value={date}
                max={defaultDate}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Valor" hint="Coma para los decimales: 1.234,56">
              <Input
                name="value"
                inputMode="decimal"
                placeholder="1.234,56"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
              />
            </Field>
            <Field label="Origen" hint="Opcional: de donde salio el numero">
              <Input name="source" placeholder="INDEC - IPC nivel general" />
            </Field>
          </div>

          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              name="overwrite"
              checked={overwrite}
              onChange={(e) => setOverwrite(e.target.checked)}
              className="mt-0.5"
            />
            <span style={{ color: "var(--text-muted)" }}>
              Sobrescribir si ya hay un valor cargado para ese indice y esa fecha
            </span>
          </label>

          {state.needsAck ? (
            <label
              className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs"
              style={{ background: "var(--danger-soft)" }}
            >
              <input type="checkbox" name="ack" className="mt-0.5" required />
              <span>
                Entiendo que los ajustes ya aplicados con el valor anterior no se
                recalculan y que hay que revisarlos a mano.
              </span>
            </label>
          ) : null}

          <SubmitButton label="Guardar valor" icon={<Plus size={14} />} />
        </form>
      </CardBody>

      {delState.error ? (
        <div className="px-5 pb-4">
          <Alert tone="warn" title="Confirma el borrado">
            {delState.error}
          </Alert>
        </div>
      ) : null}
      {delState.ok && delState.message ? (
        <div className="px-5 pb-4">
          <Alert tone="ok">{delState.message}</Alert>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState
          title="Todavia no hay valores cargados"
          description="Cargalos con el formulario de arriba o actualiza las series del BCRA."
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Indice</Th>
              <Th>Fecha</Th>
              <Th align="right">Valor</Th>
              <Th>Origen</Th>
              <Th align="right">Acciones</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Tr key={row.id}>
                <Td>
                  <span className="text-[13px] font-medium">{row.kind}</span>
                </Td>
                <Td>
                  <span className="tnum text-[13px]">{row.dateLabel}</span>
                </Td>
                <Td align="right">
                  <Money className="text-[13px]">{row.valueLabel}</Money>
                </Td>
                <Td>
                  <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {row.source ?? "—"}
                  </span>
                </Td>
                <Td align="right">
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => editRow(row)}
                    >
                      <Pencil size={13} />
                      Editar
                    </Button>
                    <form action={deleteAction}>
                      <input type="hidden" name="id" value={row.id} />
                      {delState.pendingDeleteId === row.id ? (
                        <input type="hidden" name="ack" value="1" />
                      ) : null}
                      <SubmitButton
                        label={
                          delState.pendingDeleteId === row.id
                            ? "Confirmar"
                            : "Borrar"
                        }
                        pendingLabel="Borrando..."
                        icon={<Trash2 size={13} />}
                        variant={
                          delState.pendingDeleteId === row.id
                            ? "danger"
                            : "secondary"
                        }
                        size="sm"
                      />
                    </form>
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function SubmitButton({
  label,
  pendingLabel = "Guardando...",
  icon,
  variant = "primary",
  size = "md",
}: {
  label: string;
  pendingLabel?: string;
  icon: React.ReactNode;
  variant?: "primary" | "secondary" | "danger";
  size?: "sm" | "md";
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} disabled={pending}>
      {icon}
      {pending ? pendingLabel : label}
    </Button>
  );
}
