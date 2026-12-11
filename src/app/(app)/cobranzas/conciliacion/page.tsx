import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { PageHeader } from "@/frontend/components/ui";
import { ReconPanel } from "./recon-panel";

export const metadata: Metadata = { title: "Conciliacion bancaria" };

export default async function ConciliacionPage() {
  await requireStaff();
  return (
    <div className="mx-auto max-w-5xl">
      <Link
        href="/cobranzas"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Cobranzas
      </Link>
      <PageHeader
        title="Conciliacion bancaria"
        subtitle="El extracto de la cuenta de terceros contra los recibos emitidos"
      />
      <ReconPanel />
    </div>
  );
}
