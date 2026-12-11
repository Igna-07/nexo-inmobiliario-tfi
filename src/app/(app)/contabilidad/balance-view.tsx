import Link from "next/link";
import { getTrialBalance } from "@/backend/services/finance/accounting";
import { formatMoney } from "@/shared/utils/money";
import { fromDateInput } from "@/shared/utils/dates";
import { ACCOUNT_TYPE_LABELS, type AccountType } from "@/shared/domain/enums";
import { Alert, Card, CardBody, Field, Input, Button, Table, Td, Th, Tr } from "@/frontend/components/ui";

type SearchParams = Record<string, string | string[] | undefined>;

/** Balance de sumas y saldos (ROADMAP 3.2), con filtro opcional de fechas. */
export async function BalanceView({
  orgId,
  params,
}: {
  orgId: string;
  params: SearchParams;
}) {
  const desdeRaw = typeof params.desde === "string" ? params.desde : "";
  const hastaRaw = typeof params.hasta === "string" ? params.hasta : "";
  const from = fromDateInput(desdeRaw) ?? undefined;
  const to = fromDateInput(hastaRaw) ?? undefined;

  const trial = await getTrialBalance(orgId, { from, to });

  return (
    <div className="space-y-6">
      <Card>
        <CardBody>
          <form className="flex flex-wrap items-end gap-3" method="get">
            <input type="hidden" name="vista" value="balance" />
            <Field label="Desde" className="w-40">
              <Input type="date" name="desde" defaultValue={desdeRaw} />
            </Field>
            <Field label="Hasta" className="w-40">
              <Input type="date" name="hasta" defaultValue={hastaRaw} />
            </Field>
            <Button type="submit" variant="secondary">Filtrar</Button>
            {(desdeRaw || hastaRaw) && (
              <Link
                href="/contabilidad?vista=balance"
                className="text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Limpiar
              </Link>
            )}
          </form>
        </CardBody>
      </Card>

      <Card>
        {trial.accounts.length === 0 ? (
          <CardBody>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              No hay movimientos en el periodo elegido.
            </p>
          </CardBody>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Codigo</Th>
                <Th>Cuenta</Th>
                <Th>Tipo</Th>
                <Th align="right">Debe</Th>
                <Th align="right">Haber</Th>
                <Th align="right">Saldo</Th>
              </tr>
            </thead>
            <tbody>
              {trial.accounts.map((a) => (
                <Tr key={a.code}>
                  <Td className="tnum">
                    <Link
                      href={`/contabilidad/cuentas/${a.code}`}
                      className="font-medium hover:underline"
                    >
                      {a.code}
                    </Link>
                  </Td>
                  <Td>{a.name}</Td>
                  <Td>{ACCOUNT_TYPE_LABELS[a.type as AccountType]}</Td>
                  <Td align="right" className="tnum">{formatMoney(a.debitCents)}</Td>
                  <Td align="right" className="tnum">{formatMoney(a.creditCents)}</Td>
                  <Td align="right" className="tnum font-medium">{formatMoney(a.balanceCents)}</Td>
                </Tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <Td colSpan={3} className="font-semibold">Totales</Td>
                <Td align="right" className="tnum font-semibold">
                  {formatMoney(trial.totalDebit)}
                </Td>
                <Td align="right" className="tnum font-semibold">
                  {formatMoney(trial.totalCredit)}
                </Td>
                <Td align="right" className="tnum font-semibold">
                  {formatMoney(trial.totalDebit - trial.totalCredit)}
                </Td>
              </tr>
            </tfoot>
          </Table>
        )}
      </Card>

      {trial.accounts.length > 0 ? (
        trial.balanced ? (
          <Alert tone="ok">El balance cuadra: debe y haber son iguales.</Alert>
        ) : (
          <Alert tone="danger" title="El balance no cuadra">
            Diferencia de {formatMoney(trial.totalDebit - trial.totalCredit)}. Esto no
            deberia pasar nunca: revisa el libro diario.
          </Alert>
        )
      ) : null}
    </div>
  );
}
