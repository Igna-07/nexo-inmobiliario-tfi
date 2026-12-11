import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { PageHeader } from "@/frontend/components/ui";
import { ConsortiumForm, EMPTY_CONSORTIUM } from "../consortium-form";

export const metadata: Metadata = { title: "Nuevo consorcio" };

export default async function NuevoConsorcioPage() {
  await requireStaff();

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/consorcios"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Consorcios
      </Link>

      <PageHeader title="Nuevo consorcio" subtitle="Un edificio bajo administracion" />

      <ConsortiumForm mode="create" initial={EMPTY_CONSORTIUM} />
    </div>
  );
}
