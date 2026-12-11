import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  Handshake,
  LineChart,
  PiggyBank,
} from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { Card } from "@/frontend/components/ui";

export const metadata: Metadata = { title: "Reportes" };

const REPORTS = [
  {
    slug: "rent-roll",
    title: "Rent roll",
    description: "Contratos vigentes con alquiler, saldo y proximo ajuste.",
    icon: ClipboardList,
  },
  {
    slug: "morosidad",
    title: "Morosidad",
    description: "Deuda vencida por antiguedad: 0-30, 31-60, 61-90 y +90 dias.",
    icon: AlertTriangle,
  },
  {
    slug: "flujo-de-caja",
    title: "Flujo de caja",
    description: "Facturado, cobrado, liquidado a propietarios y honorarios, mes a mes.",
    icon: LineChart,
  },
  {
    slug: "rentabilidad-por-unidad",
    title: "Rentabilidad por unidad",
    description: "Cobrado, honorarios y reparaciones por unidad en un rango de fechas.",
    icon: PiggyBank,
  },
  {
    slug: "comercial",
    title: "Comercial",
    description: "Publicaciones, prospectos y operaciones de venta y alquiler.",
    icon: Handshake,
  },
] as const;

export default async function ReportesPage() {
  await requireStaff();

  return (
    <>
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Reportes</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
          Cada reporte se puede filtrar y exportar a CSV para abrir en Excel.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {REPORTS.map((r) => {
          const Icon = r.icon;
          return (
            <Link key={r.slug} href={`/reportes/${r.slug}`}>
              <Card className="h-full p-5 transition-colors hover:bg-[var(--surface-2)]">
                <div className="flex items-start justify-between gap-3">
                  <span style={{ color: "var(--accent-text)" }}>
                    <Icon size={20} />
                  </span>
                  <ArrowRight size={16} style={{ color: "var(--text-subtle)" }} />
                </div>
                <h2 className="mt-3 text-sm font-semibold">{r.title}</h2>
                <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                  {r.description}
                </p>
              </Card>
            </Link>
          );
        })}
      </div>
    </>
  );
}
