import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { toCents } from "@/shared/utils/money";
import { toDateInput } from "@/shared/utils/dates";
import { PageHeader } from "@/frontend/components/ui";
import { EmployeeForm } from "../employee-form";
import { extrasToLines } from "../employee-values";

export const metadata: Metadata = { title: "Editar empleado" };

export default async function EditarEmpleadoPage({
  params,
}: PageProps<"/consorcios/[id]/personal/[employeeId]">) {
  const session = await requireStaff();
  const { id, employeeId } = await params;

  const employee = await db.consortiumEmployee.findFirst({
    where: { id: employeeId, consortiumId: id, orgId: session.orgId },
  });
  if (!employee) notFound();

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href={`/consorcios/${id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {employee.fullName}
      </Link>

      <PageHeader title="Editar empleado" subtitle={employee.fullName} />

      <EmployeeForm
        mode="edit"
        consortiumId={id}
        initial={{
          employeeId: employee.id,
          fullName: employee.fullName,
          cuil: employee.cuil,
          category: employee.category,
          startDate: toDateInput(employee.startDate),
          basic: String(toCents(employee.basicCents) / 100),
          seniorityPerYear: String(toCents(employee.seniorityPerYearCents) / 100),
          extras: extrasToLines(employee.extras),
          pensionPct: String(employee.pensionRate * 100),
          pamiPct: String(employee.pamiRate * 100),
          healthPct: String(employee.healthRate * 100),
          unionPct: String(employee.unionRate * 100),
        }}
      />
    </div>
  );
}
