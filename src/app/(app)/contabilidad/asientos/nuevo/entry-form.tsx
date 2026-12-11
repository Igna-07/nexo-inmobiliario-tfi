"use client";

import { useActionState, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Trash2 } from "lucide-react";
import { Alert, Button, Card, CardBody, Field, Input, Money, Select } from "@/frontend/components/ui";
import { formatMoney, parseAmount } from "@/shared/utils/money";
import { createManualEntryAction, type ActionState } from "@/backend/actions/contabilidad";

interface AccountOption {
  code: string;
  name: string;
  type: string;
}

interface Row {
  key: string;
  accountCode: string;
  debit: string;
  credit: string;
  detail: string;
}

function emptyRow(key: string): Row {
  return { key, accountCode: "", debit: "", credit: "", detail: "" };
}

/**
 * Formulario de asiento manual con N renglones.
 *
 * El total en vivo es solo comodidad del cliente: la unica validacion que
 * cuenta corre en el servidor, en `createManualEntryAction`, contra
 * `postEntry`. Si alguien manda un asiento descuadrado sorteando el JS del
 * navegador, el servidor lo rechaza igual.
 */
export function EntryForm({
  accounts,
  defaultDate,
}: {
  accounts: AccountOption[];
  /** Hoy, calculado en el servidor: ver decision 19c de docs/PROGRESS.md. */
  defaultDate: string;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(createManualEntryAction, {});
  const [rows, setRows] = useState<Row[]>(() => [
    emptyRow("r0"),
    emptyRow("r1"),
  ]);
  // Contador monotono para las keys de fila: el largo del array no alcanza
  // porque se puede quitar una fila del medio y agregar otra despues.
  const counter = useRef(2);
  const nextKey = () => `r${counter.current++}`;

  const totalDebit = rows.reduce((acc, r) => acc + (parseAmount(r.debit) ?? 0), 0);
  const totalCredit = rows.reduce((acc, r) => acc + (parseAmount(r.credit) ?? 0), 0);
  const balanced = totalDebit === totalCredit && totalDebit > 0;

  function updateRow(key: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function addRow() {
    setRows((prev) => [...prev, emptyRow(nextKey())]);
  }

  function removeRow(key: string) {
    setRows((prev) => (prev.length > 2 ? prev.filter((r) => r.key !== key) : prev));
  }

  return (
    <Card>
      <CardBody>
        {state.error ? (
          <div className="mb-4">
            <Alert tone="danger">{state.error}</Alert>
          </div>
        ) : null}
        {state.ok && state.message ? (
          <div className="mb-4">
            <Alert tone="ok">{state.message}</Alert>
          </div>
        ) : null}

        <form action={formAction} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fecha">
              <Input type="date" name="date" defaultValue={defaultDate} />
            </Field>
            <Field label="Descripcion">
              <Input name="description" placeholder="Ajuste de caja chica" required />
            </Field>
          </div>

          <div className="space-y-2">
            {rows.map((row) => (
              <div key={row.key} className="flex flex-wrap items-end gap-2">
                <div className="w-56">
                  <Select
                    name="accountCode"
                    value={row.accountCode}
                    onChange={(e) => updateRow(row.key, { accountCode: e.target.value })}
                  >
                    <option value="">Elegi una cuenta</option>
                    {accounts.map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} · {a.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="w-32">
                  <Input
                    name="debit"
                    placeholder="Debe"
                    inputMode="decimal"
                    value={row.debit}
                    onChange={(e) => updateRow(row.key, { debit: e.target.value, credit: "" })}
                  />
                </div>
                <div className="w-32">
                  <Input
                    name="credit"
                    placeholder="Haber"
                    inputMode="decimal"
                    value={row.credit}
                    onChange={(e) => updateRow(row.key, { credit: e.target.value, debit: "" })}
                  />
                </div>
                <div className="min-w-40 flex-1">
                  <Input
                    name="detail"
                    placeholder="Detalle (opcional)"
                    value={row.detail}
                    onChange={(e) => updateRow(row.key, { detail: e.target.value })}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removeRow(row.key)}
                  disabled={rows.length <= 2}
                  className="p-2 disabled:opacity-30"
                  style={{ color: "var(--text-muted)" }}
                  aria-label="Quitar renglon"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="secondary" size="sm" onClick={addRow}>
              Agregar renglon
            </Button>

            <div className="flex items-center gap-4 text-sm">
              <span>
                Debe: <Money className="font-semibold">{formatMoney(totalDebit)}</Money>
              </span>
              <span>
                Haber: <Money className="font-semibold">{formatMoney(totalCredit)}</Money>
              </span>
              <span style={{ color: balanced ? "var(--ok)" : "var(--danger)" }} className="font-medium">
                {balanced ? "Cuadra" : "No cuadra"}
              </span>
            </div>
          </div>

          <SubmitButton />
        </form>
      </CardBody>
    </Card>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Registrando..." : "Registrar asiento"}
    </Button>
  );
}
