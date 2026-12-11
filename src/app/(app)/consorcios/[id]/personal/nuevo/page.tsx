import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { PageHeader } from "@/frontend/components/ui";
import { EmployeeForm, EMPTY_EMPLOYEE } from "../employee-form";

export const metadata: Metadata = { title: "Agregar empleado" };

export default async function NuevoEmpleadoPage({
  params,
}: PageProps<"/consorcios/[id]/personal/nuevo">) {
  const session = await requireStaff();
  const { id } = await params;

  const consortium = await db.consortium.findFirst({
    where: { id, orgId: session.orgId },
    select: { id: true, name: true },
  });
  if (!consortium) notFound();

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href={`/consorcios/${id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {consortium.name}
      </Link>

      <PageHeader title="Agregar empleado" subtitle={consortium.name} />

      <EmployeeForm mode="create" consortiumId={id} initial={EMPTY_EMPLOYEE} />
    </div>
  );
}
