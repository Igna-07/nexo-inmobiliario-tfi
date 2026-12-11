"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Alert, Button, Card, CardBody, CardHeader, Table, Td, Th, Tr } from "@/frontend/components/ui";
import { formatMoney } from "@/shared/utils/money";
import {
  confirmReconciliationAction,
  previewReconciliationAction,
  type ReconState,
} from "@/backend/actions/conciliacion";

const dmy = (iso: string) => iso.split("-").reverse().join("/");

export function ReconPanel() {
  const [preview, previewAction] = useActionState<ReconState, FormData>(
    previewReconciliationAction,
    {},
  );
  const [confirm, confirmAction] = useActionState<ReconState, FormData>(
    confirmReconciliationAction,
    {},
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Extracto de la cuenta de terceros"
          subtitle="CSV exportado del home banking: fecha, descripcion e importe (o credito)"
        />
        <CardBody>
          <form action={previewAction} className="flex flex-wrap items-center gap-3">
            <input type="file" name="file" accept=".csv,text/csv" className="text-sm" />
            <Submit label="Emparejar" pendingLabel="Leyendo..." />
          </form>
          {preview.error ? (
            <div className="mt-3">
              <Alert tone="danger">{preview.error}</Alert>
            </div>
          ) : null}
          {preview.parseErrors && preview.parseErrors.length > 0 ? (
            <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
              Se ignoraron {preview.parseErrors.length} filas ilegibles:{" "}
              {preview.parseErrors.slice(0, 3).join(" ")}
            </p>
          ) : null}
        </CardBody>
      </Card>

      {confirm.confirmed !== undefined ? (
        <Alert tone="ok">{confirm.confirmed} recibos marcados como conciliados.</Alert>
      ) : null}
      {confirm.error ? <Alert tone="danger">{confirm.error}</Alert> : null}

      {preview.matches ? (
        <form action={confirmAction}>
          <Card>
            <CardHeader
              title={`Coinciden: ${preview.matches.length}`}
              subtitle="Mismo importe y fecha cercana. Destilda los que no correspondan."
              action={
                preview.matches.length > 0 ? (
                  <Submit label="Conciliar seleccionados" pendingLabel="Guardando..." />
                ) : null
              }
            />
            <Table>
              <thead>
                <Tr>
                  <Th> </Th>
                  <Th>Banco</Th>
                  <Th>Descripcion</Th>
                  <Th>Recibo</Th>
                  <Th align="right">Importe</Th>
                </Tr>
              </thead>
              <tbody>
                {preview.matches.map((m) => (
                  <Tr key={m.row}>
                    <Td>
                      <input type="checkbox" name="paymentId" value={m.paymentId} defaultChecked />
                    </Td>
                    <Td>{dmy(m.date)}</Td>
                    <Td>{m.description}</Td>
                    <Td>
                      {m.receiptNumber} · {dmy(m.paymentDate!)}
                    </Td>
                    <Td align="right">{formatMoney(m.amountCents)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </form>
      ) : null}

      {preview.unmatchedLines && preview.unmatchedLines.length > 0 ? (
        <Card>
          <CardHeader
            title={`En el banco sin recibo: ${preview.unmatchedLines.length}`}
            subtitle="Plata que entro y nadie registro. Hay que registrar el cobro o averiguar de quien es."
          />
          <Table>
            <tbody>
              {preview.unmatchedLines.map((l) => (
                <Tr key={l.row}>
                  <Td>{dmy(l.date)}</Td>
                  <Td>{l.description}</Td>
                  <Td align="right">{formatMoney(l.amountCents)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}

      {preview.unmatchedPayments && preview.unmatchedPayments.length > 0 ? (
        <Card>
          <CardHeader
            title={`Recibos sin acreditacion: ${preview.unmatchedPayments.length}`}
            subtitle="Cobros registrados en el periodo que no aparecen en el extracto: efectivo sin depositar o un error de carga."
          />
          <Table>
            <tbody>
              {preview.unmatchedPayments.map((p) => (
                <Tr key={p.id}>
                  <Td>{p.receiptNumber}</Td>
                  <Td>{dmy(p.date)}</Td>
                  <Td align="right">{formatMoney(p.amountCents)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
    </div>
  );
}

function Submit({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? pendingLabel : label}
    </Button>
  );
}
