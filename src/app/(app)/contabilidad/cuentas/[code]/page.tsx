import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/backend/auth/auth";
import { getLedger } from "@/backend/services/finance/accounting";
import { formatMoney } from "@/shared/utils/money";
import { formatDate, fromDateInput } from "@/shared/utils/dates";
import { ACCOUNT_TYPE_LABELS, type AccountType } from "@/shared/domain/enums";
import { Alert, Card, CardBody, CardHeader, Field, Input, Button, EmptyState, PageHeader, Table, Td, Th, Tr } from "@/frontend/components/ui";

export const metadata: Metadata = { title: "Mayor de cuenta" };

/** Mayor de una cuenta (ROADMAP 3.2): cada movimiento con su saldo acumulado. */
export default async function CuentaMayorPage({
  params,
  searchParams,
}: PageProps<"/contabilidad/cuentas/[code]">) {
  const session = await requireStaff();
  const { code } = await params;
  const sp = await searchParams;

  const desdeRaw = typeof sp.desde === "string" ? sp.desde : "";
  const hastaRaw = typeof sp.hasta === "string" ? sp.hasta : "";

  const ledger = await getLedger(session.orgId, decodeURIComponent(code), {
    from: fromDateInput(desdeRaw) ?? undefined,
    to: fromDateInput(hastaRaw) ?? undefined,
  });

  if (!ledger) notFound();

  return (
    <>
      <PageHeader
        title={`${ledger.account.code} · ${ledger.account.name}`}
        subtitle={`${ACCOUNT_TYPE_LABELS[ledger.account.type as AccountType]}${ledger.account.isTrust ? " · fondos de terceros" : ""}`}
        action={
          <Link href="/contabilidad/cuentas" className="text-sm font-medium" style={{ color: "var(--text-muted)" }}>
            Volver al plan de cuentas
          </Link>
        }
      />

      <Card className="mb-6">
        <CardBody>
          <form className="flex flex-wrap items-end gap-3" method="get">
            <Field label="Desde" className="w-40">
              <Input type="date" name="desde" defaultValue={desdeRaw} />
            </Field>
            <Field label="Hasta" className="w-40">
              <Input type="date" name="hasta" defaultValue={hastaRaw} />
            </Field>
            <Button type="submit" variant="secondary">Filtrar</Button>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Movimientos"
          subtitle={`Saldo final: ${formatMoney(ledger.finalBalanceCents)}`}
        />
        {ledger.movements.length === 0 ? (
          <EmptyState title="Sin movimientos" description="No hay asientos en el periodo elegido." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Fecha</Th>
                <Th>Descripcion</Th>
                <Th align="right">Debe</Th>
                <Th align="right">Haber</Th>
                <Th align="right">Saldo</Th>
              </tr>
            </thead>
            <tbody>
              {ledger.movements.map((m) => (
                <Tr key={m.id}>
                  <Td className="tnum">{formatDate(m.date)}</Td>
                  <Td>
                    {m.description}
                    {m.memo ? (
                      <span className="ml-1 text-xs" style={{ color: "var(--text-subtle)" }}>
                        — {m.memo}
                      </span>
                    ) : null}
                  </Td>
                  <Td align="right" className="tnum">
                    {m.debitCents > 0 ? formatMoney(m.debitCents) : ""}
                  </Td>
                  <Td align="right" className="tnum">
                    {m.creditCents > 0 ? formatMoney(m.creditCents) : ""}
                  </Td>
                  <Td align="right" className="tnum font-medium">
                    {formatMoney(m.runningCents)}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {ledger.movements.length === 200 ? (
        <div className="mt-4">
          <Alert tone="info">
            Se muestran los primeros 200 movimientos del periodo. Acota el rango
            de fechas para ver el resto.
          </Alert>
        </div>
      ) : null}
    </>
  );
}
