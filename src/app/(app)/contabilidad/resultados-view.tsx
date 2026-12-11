import Link from "next/link";
import { getIncomeStatement } from "@/backend/services/finance/accounting";
import { formatMoney } from "@/shared/utils/money";
import { civilDate, fromDateInput, today } from "@/shared/utils/dates";
import { Alert, Card, CardBody, CardHeader, Field, Input, Button, Table, Td, Tr } from "@/frontend/components/ui";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Estado de resultados (ROADMAP 3.1): ingresos menos egresos del periodo.
 *
 * El default es el año en curso completo, calculado en el servidor (no
 * `new Date()` en el render, ver decision 19c de docs/PROGRESS.md).
 */
export async function ResultadosView({
  orgId,
  params,
}: {
  orgId: string;
  params: SearchParams;
}) {
  const year = today().getUTCFullYear();
  const defaultFrom = civilDate(year, 1, 1);
  const defaultTo = civilDate(year, 12, 31);

  const desdeRaw = typeof params.desde === "string" ? params.desde : "";
  const hastaRaw = typeof params.hasta === "string" ? params.hasta : "";
  const from = fromDateInput(desdeRaw) ?? defaultFrom;
  const to = fromDateInput(hastaRaw) ?? defaultTo;

  const result = await getIncomeStatement(orgId, from, to);
  const money = (c: number) => formatMoney(c);

  return (
    <div className="space-y-6">
      <Card>
        <CardBody>
          <form className="flex flex-wrap items-end gap-3" method="get">
            <input type="hidden" name="vista" value="resultados" />
            <Field label="Desde" className="w-40">
              <Input
                type="date"
                name="desde"
                defaultValue={desdeRaw || from.toISOString().slice(0, 10)}
              />
            </Field>
            <Field label="Hasta" className="w-40">
              <Input
                type="date"
                name="hasta"
                defaultValue={hastaRaw || to.toISOString().slice(0, 10)}
              />
            </Field>
            <Button type="submit" variant="secondary">Filtrar</Button>
          </form>
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Ingresos" />
          {result.income.length === 0 ? (
            <CardBody>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>Sin movimientos.</p>
            </CardBody>
          ) : (
            <Table>
              <tbody>
                {result.income.map((a) => (
                  <Tr key={a.code}>
                    <Td>
                      <Link href={`/contabilidad/cuentas/${a.code}`} className="hover:underline">
                        {a.name}
                      </Link>
                    </Td>
                    <Td align="right" className="tnum">{money(a.balanceCents)}</Td>
                  </Tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <Td className="font-semibold">Total ingresos</Td>
                  <Td align="right" className="tnum font-semibold">
                    {money(result.totalIncomeCents)}
                  </Td>
                </tr>
              </tfoot>
            </Table>
          )}
        </Card>

        <Card>
          <CardHeader title="Egresos" />
          {result.expenses.length === 0 ? (
            <CardBody>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>Sin movimientos.</p>
            </CardBody>
          ) : (
            <Table>
              <tbody>
                {result.expenses.map((a) => (
                  <Tr key={a.code}>
                    <Td>
                      <Link href={`/contabilidad/cuentas/${a.code}`} className="hover:underline">
                        {a.name}
                      </Link>
                    </Td>
                    <Td align="right" className="tnum">{money(a.balanceCents)}</Td>
                  </Tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <Td className="font-semibold">Total egresos</Td>
                  <Td align="right" className="tnum font-semibold">
                    {money(result.totalExpenseCents)}
                  </Td>
                </tr>
              </tfoot>
            </Table>
          )}
        </Card>
      </div>

      <Alert tone={result.resultCents >= 0 ? "ok" : "danger"} title="Resultado del periodo">
        {money(result.resultCents)}
      </Alert>
    </div>
  );
}
