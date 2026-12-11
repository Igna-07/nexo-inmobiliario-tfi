import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { PageHeader } from "@/frontend/components/ui";
import { PropertyForm } from "../property-form";
import { EMPTY_PROPERTY } from "../form-values";

export const metadata: Metadata = { title: "Nuevo inmueble" };

export default async function NuevoInmueblePage() {
  await requireStaff();

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href="/inmuebles"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Inmuebles
      </Link>

      <PageHeader
        title="Nuevo inmueble"
        subtitle="Despues se le cargan las unidades"
      />

      <PropertyForm mode="create" initial={EMPTY_PROPERTY} />
    </div>
  );
}
