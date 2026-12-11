import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Plus } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { getUnitBalances, lastIssued } from "@/backend/services/consortium/consortium";
import { formatMoney, sumBy, toCents } from "@/shared/utils/money";
import { formatPeriod } from "@/shared/utils/dates";
import {
  Card,
  EmptyState,
  LinkButton,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";

export const metadata: Metadata = { title: "Consorcios" };

export default async function ConsorciosPage() {
  const session = await requireStaff();

  const consortiums = await db.consortium.findMany({
    where: { orgId: session.orgId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      addressLine: true,
      isActive: true,
      openingReserveCents: true,
      _count: { select: { units: true } },
    },
  });

  // Deuda y fondo de reserva se calculan consorcio por consorcio: son cuentas
  // independientes, no hay forma de sumarlas en una sola consulta agregada.
  const [balancesByConsortium, lastIssuedByConsortium] = await Promise.all([
    Promise.all(consortiums.map((c) => getUnitBalances(c.id))),
    Promise.all(consortiums.map((c) => lastIssued(c.id))),
  ]);

  const money = (c: number) => formatMoney(c, { hideDecimals: true });

  const rows = consortiums.map((c, i) => {
    const balances = balancesByConsortium[i]!;
    const last = lastIssuedByConsortium[i];
    const debtCents = sumBy(
      balances.filter((b) => b.balanceCents > 0),
      (b) => b.balanceCents,
    );
    const reserveCents = toCents(last?.reserveClosingCents ?? c.openingReserveCents);
    return { ...c, debtCents, reserveCents, last };
  });

  const stats = {
    activos: consortiums.filter((c) => c.isActive).length,
    unidades: sumBy(consortiums, (c) => c._count.units),
    deudaTotal: sumBy(rows, (r) => r.debtCents),
    reservaTotal: sumBy(rows, (r) => r.reserveCents),
  };

  return (
    <>
      <PageHeader
        title="Consorcios"
        subtitle="Expensas, fondo de reserva y rendicion de caja"
        action={
          <LinkButton href="/consorcios/nuevo" variant="primary">
            <Plus size={15} />
            Nuevo consorcio
          </LinkButton>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Consorcios activos" value={stats.activos} tone="accent" />
        <Stat label="Unidades funcionales" value={stats.unidades} tone="info" />
        <Stat
          label="Deuda total de expensas"
          value={money(stats.deudaTotal)}
          tone={stats.deudaTotal > 0 ? "danger" : "ok"}
        />
        <Stat label="Fondo de reserva total" value={money(stats.reservaTotal)} tone="accent" />
      </div>

      <Card>
        {rows.length === 0 ? (
          <EmptyState
            title="Todavia no hay consorcios cargados"
            description="Dá de alta el primer edificio bajo administracion."
            icon={<Building2 size={28} />}
            action={
              <LinkButton href="/consorcios/nuevo" variant="primary">
                <Plus size={15} />
                Nuevo consorcio
              </LinkButton>
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Consorcio</Th>
                <Th>Direccion</Th>
                <Th align="right">UFs</Th>
                <Th align="right">Deuda</Th>
                <Th>Ultima liquidacion</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <Tr key={c.id}>
                  <Td>
                    <Link href={`/consorcios/${c.id}`} className="text-[13px] font-medium hover:underline">
                      {c.name}
                    </Link>
                  </Td>
                  <Td>
                    <span className="text-[13px]">{c.addressLine}</span>
                  </Td>
                  <Td align="right">
                    <span className="tnum text-[13px]">{c._count.units}</span>
                  </Td>
                  <Td align="right">
                    {c.debtCents > 0 ? (
                      <Money className="text-[13px] font-medium" tone="danger">
                        {money(c.debtCents)}
                      </Money>
                    ) : (
                      <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                        al dia
                      </span>
                    )}
                  </Td>
                  <Td>
                    {c.last ? (
                      <>
                        <span className="tnum text-[13px] font-medium">{c.last.number}</span>
                        <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                          {formatPeriod({ year: c.last.periodYear, month: c.last.periodMonth })}
                        </p>
                      </>
                    ) : (
                      <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                        sin emitir
                      </span>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
