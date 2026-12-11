import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePageRole } from "@/backend/auth/auth";
import { SALES_ROLES } from "@/shared/domain/enums";
import { getUnitTree } from "@/backend/services/rentals/tenants";
import { PageHeader } from "@/frontend/components/ui";
import { TenantForm } from "./tenant-form";

export const metadata: Metadata = { title: "Nuevo inquilino" };

export default async function NuevoInquilinoPage() {
  const session = await requirePageRole(...SALES_ROLES);
  const properties = await getUnitTree(session.orgId);

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        href="/inquilinos"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Inquilinos
      </Link>

      <PageHeader
        title="Nuevo inquilino"
        subtitle="Quien es, en que departamento va y como entra al portal"
      />

      <TenantForm properties={properties} />
    </div>
  );
}
