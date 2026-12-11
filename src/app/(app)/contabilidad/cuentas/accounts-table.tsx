"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Badge, Button, Input, Select, Table, Td, Th, Tr } from "@/frontend/components/ui";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, type AccountType } from "@/shared/domain/enums";
import { editAccountAction, toggleAccountActiveAction, type ActionState } from "@/backend/actions/contabilidad";

export interface AccountRowData {
  id: string;
  code: string;
  name: string;
  type: string;
  isTrust: boolean;
  isActive: boolean;
  hasMovements: boolean;
  isEngineAccount: boolean;
}

export function AccountsTable({ accounts }: { accounts: AccountRowData[] }) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Codigo</Th>
          <Th>Nombre</Th>
          <Th>Tipo</Th>
          <Th>Terceros</Th>
          <Th>Estado</Th>
          <Th />
        </tr>
      </thead>
      <tbody>
        {accounts.map((a) => (
          <AccountRow key={a.id} account={a} />
        ))}
      </tbody>
    </Table>
  );
}

function AccountRow({ account }: { account: AccountRowData }) {
  const [editing, setEditing] = useState(false);
  const [editState, editAction] = useActionState<ActionState, FormData>(editAccountAction, {});
  const [toggleState, toggleAction] = useActionState<ActionState, FormData>(
    toggleAccountActiveAction,
    {},
  );

  if (editing) {
    return (
      <Tr>
        <Td colSpan={6}>
          <form action={editAction} className="flex flex-wrap items-end gap-3 py-1">
            <input type="hidden" name="id" value={account.id} />
            <div className="w-28">
              <Input
                name="code"
                defaultValue={account.code}
                disabled={account.hasMovements}
                className="text-xs"
              />
            </div>
            <div className="w-56">
              <Input name="name" defaultValue={account.name} className="text-xs" />
            </div>
            <div className="w-40">
              <Select name="type" defaultValue={account.type} disabled={account.hasMovements} className="text-xs">
                {ACCOUNT_TYPES.map((t: AccountType) => (
                  <option key={t} value={t}>
                    {ACCOUNT_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </div>
            <label className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" name="isTrust" defaultChecked={account.isTrust} />
              Terceros
            </label>
            <SaveButton />
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              Cancelar
            </button>
            {account.hasMovements ? (
              <p className="w-full text-xs" style={{ color: "var(--text-subtle)" }}>
                Ya tiene movimientos: el codigo y el tipo quedaron bloqueados.
              </p>
            ) : null}
            {editState.error ? (
              <div className="w-full">
                <Alert tone="danger">{editState.error}</Alert>
              </div>
            ) : null}
          </form>
        </Td>
      </Tr>
    );
  }

  return (
    <Tr>
      <Td className="tnum font-medium">{account.code}</Td>
      <Td>{account.name}</Td>
      <Td>{ACCOUNT_TYPE_LABELS[account.type as AccountType] ?? account.type}</Td>
      <Td>{account.isTrust ? <Badge tone="info">Terceros</Badge> : "—"}</Td>
      <Td>
        <Badge tone={account.isActive ? "ok" : "neutral"}>
          {account.isActive ? "Activa" : "Inactiva"}
        </Badge>
      </Td>
      <Td align="right">
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="text-xs font-medium"
            style={{ color: "var(--text-muted)" }}
          >
            Editar
          </button>
          <form action={toggleAction}>
            <input type="hidden" name="id" value={account.id} />
            <ToggleButton
              isActive={account.isActive}
              blocked={account.isActive && account.isEngineAccount}
            />
          </form>
        </div>
        {toggleState.error ? (
          <p className="mt-1 text-xs" style={{ color: "var(--danger)" }}>
            {toggleState.error}
          </p>
        ) : null}
      </Td>
    </Tr>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? "Guardando..." : "Guardar"}
    </Button>
  );
}

function ToggleButton({ isActive, blocked }: { isActive: boolean; blocked: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || blocked}
      title={blocked ? "La usa el motor contable: no se puede desactivar." : undefined}
      className="text-xs font-medium disabled:opacity-40"
      style={{ color: isActive ? "var(--danger)" : "var(--ok)" }}
    >
      {isActive ? "Desactivar" : "Reactivar"}
    </button>
  );
}
