import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { ACCOUNTS } from "@/backend/services/finance/accounting";
import { PageHeader, Card, CardHeader, EmptyState } from "@/frontend/components/ui";
import { AccountsTable } from "./accounts-table";
import { AccountCreateForm } from "./account-create-form";

export const metadata: Metadata = { title: "Plan de cuentas" };

/**
 * Plan de cuentas (ROADMAP 3.2). Solo ADMIN y ACCOUNTANT: es la estructura
 * contable, no un dato operativo. Un rol que no alcanza redirige en vez de
 * romper con un 500 (ver decision 55 de docs/PROGRESS.md).
 */
export default async function CuentasPage() {
  const session = await requireStaff();
  if (session.role !== "ADMIN" && session.role !== "ACCOUNTANT") {
    redirect("/contabilidad");
  }

  const [accounts, movementCounts] = await Promise.all([
    db.account.findMany({
      where: { orgId: session.orgId },
      orderBy: { code: "asc" },
    }),
    db.journalLine.groupBy({
      by: ["accountId"],
      where: { account: { orgId: session.orgId } },
      _count: { _all: true },
    }),
  ]);

  const movementsByAccount = new Map(
    movementCounts.map((m) => [m.accountId, m._count._all]),
  );
  const engineCodes = new Set<string>(Object.values(ACCOUNTS));

  return (
    <>
      <PageHeader
        title="Plan de cuentas"
        subtitle="Alta, renombre y baja de cuentas contables"
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Card>
            <CardHeader title="Cuentas" subtitle={`${accounts.length} en total`} />
            {accounts.length === 0 ? (
              <EmptyState title="Sin cuentas" description="Da de alta la primera desde el panel de la derecha." />
            ) : (
              <AccountsTable
                accounts={accounts.map((a) => ({
                  id: a.id,
                  code: a.code,
                  name: a.name,
                  type: a.type,
                  isTrust: a.isTrust,
                  isActive: a.isActive,
                  hasMovements: (movementsByAccount.get(a.id) ?? 0) > 0,
                  isEngineAccount: engineCodes.has(a.code),
                }))}
              />
            )}
          </Card>
        </div>

        <div>
          <AccountCreateForm />
        </div>
      </div>
    </>
  );
}
