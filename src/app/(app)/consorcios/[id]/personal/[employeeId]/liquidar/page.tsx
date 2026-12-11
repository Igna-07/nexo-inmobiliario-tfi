import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { previewPayslip } from "@/backend/services/consortium/payroll";
import { currentPeriod, formatPeriod, type Period } from "@/shared/utils/dates";
import { formatMoney } from "@/shared/utils/money";
import { Card, CardBody, CardHeader, Money, PageHeader, Table, Td, Th, Tr } from "@/frontend/components/ui";
import { IssuePayslipForm } from "./issue-form";

export const metadata: Metadata = { title: "Liquidar sueldo" };

/** Lee "2026-03" del querystring, o null si no vino o esta mal formado. */
function readPeriodParam(value: unknown): Period | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year: Number(match[1]), month };
}

export default async function LiquidarSueldoPage({
  params,
  searchParams,
}: PageProps<"/consorcios/[id]/personal/[employeeId]/liquidar">) {
  const session = await requireStaff();
  const { id, employeeId } = await params;
  const sp = await searchParams;

  const period = readPeriodParam(sp.periodo) ?? currentPeriod();
  const preview = await previewPayslip(session.orgId, employeeId, period);
  if (!preview || preview.employee.consortiumId !== id) notFound();

  const { employee, computed } = preview;
  const monthValue = `${period.year}-${String(period.month).padStart(2, "0")}`;
  const money = (c: number) => formatMoney(c);
  const earnings = computed.lines.filter((l) => l.kind === "EARNING");
  const deductions = computed.lines.filter((l) => l.kind === "DEDUCTION");

  return (
    <>
      <Link
        href={`/consorcios/${id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {employee.fullName}
      </Link>

      <PageHeader title="Liquidar sueldo" subtitle={`${employee.fullName} · ${formatPeriod(period)}`} />

      <form method="get" className="mb-6 flex items-end gap-3">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium">Periodo</span>
          <input
            type="month"
            name="periodo"
            defaultValue={monthValue}
            className="block rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
            style={{ borderColor: "var(--border-strong)" }}
          />
        </label>
        <button
          type="submit"
          className="h-9 rounded-lg border px-3.5 text-sm font-medium hover:bg-[var(--surface-2)]"
          style={{ borderColor: "var(--border-strong)" }}
        >
          Cambiar
        </button>
      </form>

      <div className="space-y-6">
        <Card>
          <CardHeader title="Haberes" />
          <Table>
            <thead>
              <tr>
                <Th>Concepto</Th>
                <Th align="right">Importe</Th>
              </tr>
            </thead>
            <tbody>
              {earnings.map((l, i) => (
                <Tr key={i}>
                  <Td>
                    <span className="text-[13px]">{l.label}</span>
                  </Td>
                  <Td align="right">
                    <Money className="text-[13px]">{money(l.cents)}</Money>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardHeader title="Descuentos" />
          <Table>
            <thead>
              <tr>
                <Th>Concepto</Th>
                <Th align="right">Importe</Th>
              </tr>
            </thead>
            <tbody>
              {deductions.map((l, i) => (
                <Tr key={i}>
                  <Td>
                    <span className="text-[13px]">{l.label}</span>
                  </Td>
                  <Td align="right">
                    <Money className="text-[13px]">{money(l.cents)}</Money>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardBody>
            <dl className="space-y-2 text-sm">
              <Row label="Bruto" value={money(computed.grossCents)} />
              <Row label="Descuentos" value={money(computed.deductionsCents)} />
              <Row label="Neto" value={money(computed.netCents)} emphasis />
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Emitir recibo" />
          <CardBody className="space-y-4">
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Al emitir se generan dos gastos en el rubro 1 (Remuneraciones y cargas sociales): el neto del
              empleado y las contribuciones del F.931, que entran en la proxima liquidacion de expensas.
            </p>
            <IssuePayslipForm consortiumId={id} employeeId={employeeId} year={period.year} month={period.month} />
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function Row({ label, value, emphasis }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt style={{ color: "var(--text-muted)" }}>{label}</dt>
      <dd className={emphasis ? "tnum font-semibold" : "tnum"}>{value}</dd>
    </div>
  );
}
