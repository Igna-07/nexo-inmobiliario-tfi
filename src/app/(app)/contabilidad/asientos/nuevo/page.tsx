import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { toDateInput, today } from "@/shared/utils/dates";
import { PageHeader } from "@/frontend/components/ui";
import { EntryForm } from "./entry-form";

export const metadata: Metadata = { title: "Asiento manual" };

/**
 * Alta de un asiento manual (ROADMAP 3.4). Solo ADMIN y ACCOUNTANT: es
 * escritura directa en el libro contable, sin documento que la respalde.
 */
export default async function NuevoAsientoPage() {
  const session = await requireStaff();
  if (session.role !== "ADMIN" && session.role !== "ACCOUNTANT") {
    redirect("/contabilidad");
  }

  const accounts = await db.account.findMany({
    where: { orgId: session.orgId, isActive: true },
    select: { code: true, name: true, type: true },
    orderBy: { code: "asc" },
  });

  return (
    <>
      <PageHeader
        title="Asiento manual"
        subtitle="El debe y el haber tienen que cuadrar exactamente"
      />
      <EntryForm accounts={accounts} defaultDate={toDateInput(today())} />
    </>
  );
}
