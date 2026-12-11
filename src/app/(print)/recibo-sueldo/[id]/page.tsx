import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { requirePageRole } from "@/backend/auth/auth";
import { STAFF_ROLES } from "@/shared/domain/enums";
import { db } from "@/backend/database/db";
import { formatMoney, toCents } from "@/shared/utils/money";
import { formatDate, formatDateLong, formatPeriod } from "@/shared/utils/dates";
import { seniorityYears, type PayslipLine } from "@/backend/services/consortium/payroll";
import {
  DocumentBlock,
  DocumentCell,
  DocumentHeader,
  DocumentRow,
  DocumentTable,
  DocumentTotal,
  PrintBar,
} from "@/frontend/components/print/print";

export const metadata: Metadata = { title: "Recibo de haberes" };

/**
 * Recibo de sueldo del personal del consorcio (CCT 589/10).
 *
 * Muestra por separado al empleador (el consorcio, que es quien emplea al
 * personal) y a la administracion (que liquida el sueldo por cuenta del
 * consorcio), ademas del detalle de haberes y descuentos congelado al emitir.
 */
export default async function ReciboSueldoPage({ params }: PageProps<"/recibo-sueldo/[id]">) {
  const session = await requirePageRole(...STAFF_ROLES);
  const { id } = await params;

  const payslip = await db.consortiumPayslip.findFirst({
    where: { id, orgId: session.orgId },
    include: {
      employee: { include: { consortium: { include: { org: true } } } },
    },
  });
  if (!payslip) notFound();

  const { employee } = payslip;
  const { consortium } = employee;
  const org = consortium.org;
  const lines = JSON.parse(payslip.lines) as PayslipLine[];
  const earnings = lines.filter((l) => l.kind === "EARNING");
  const deductions = lines.filter((l) => l.kind === "DEDUCTION");
  const money = (v: bigint | number) => formatMoney(toCents(v));
  const period = formatPeriod({ year: payslip.periodYear, month: payslip.periodMonth });
  const years = seniorityYears(employee.startDate, { year: payslip.periodYear, month: payslip.periodMonth });

  return (
    <>
      <PrintBar backHref={`/consorcios/${consortium.id}`} backLabel="Volver al consorcio" />

      <article className="sheet">
        <DocumentHeader
          org={org}
          title="Recibo de haberes"
          number={payslip.number}
          date={formatDateLong(payslip.issueDate)}
          subtitle={`Periodo ${period}`}
        />

        {payslip.status === "VOID" ? (
          <div
            className="mb-6 rounded-lg px-4 py-3 text-sm font-semibold"
            style={{ background: "#fef2f2", color: "#b91c1c" }}
          >
            RECIBO ANULADO — sin validez
          </div>
        ) : null}

        <div className="mb-6 grid grid-cols-2 gap-8">
          <DocumentBlock label="Empleador">
            <p className="font-medium">{consortium.name}</p>
            {consortium.cuit ? <Soft>CUIT {consortium.cuit}</Soft> : null}
            <Soft>
              {consortium.addressLine}, {consortium.city}
            </Soft>
          </DocumentBlock>

          <DocumentBlock label="Administracion">
            <p className="font-medium">{org.name}</p>
            {org.taxId ? <Soft>CUIT {org.taxId}</Soft> : null}
            <Soft>
              {org.rpaNumber ? `Inscripcion RPA N° ${org.rpaNumber}` : "Inscripcion RPA: sin cargar (Configuracion)"}
            </Soft>
          </DocumentBlock>
        </div>

        <div className="mb-8">
          <DocumentBlock label="Empleado">
            <p className="font-medium">{employee.fullName}</p>
            <Soft>
              CUIL {employee.cuil} · {employee.category}
            </Soft>
            <Soft>
              Ingreso {formatDate(employee.startDate)} · antiguedad {years} {years === 1 ? "ano" : "anos"}
            </Soft>
          </DocumentBlock>
        </div>

        <Section title="Haberes">
          <DocumentTable columns={[{ label: "Concepto" }, { label: "Importe", align: "right" }]}>
            {earnings.map((l, i) => (
              <DocumentRow key={i}>
                <DocumentCell>{l.label}</DocumentCell>
                <DocumentCell align="right">{formatMoney(l.cents)}</DocumentCell>
              </DocumentRow>
            ))}
          </DocumentTable>
        </Section>

        <Section title="Descuentos">
          <DocumentTable columns={[{ label: "Concepto" }, { label: "Importe", align: "right" }]}>
            {deductions.map((l, i) => (
              <DocumentRow key={i}>
                <DocumentCell>{l.label}</DocumentCell>
                <DocumentCell align="right">{formatMoney(l.cents)}</DocumentCell>
              </DocumentRow>
            ))}
          </DocumentTable>
        </Section>

        <DocumentTotal
          label="Neto a cobrar"
          value={money(payslip.netCents)}
          note={`Bruto ${money(payslip.grossCents)} · Descuentos ${money(payslip.deductionsCents)}`}
        />

        <footer className="avoid-break mt-12">
          <div className="flex justify-between gap-8">
            <SignatureBlock label="Firma del empleador" />
            <SignatureBlock label="Firma del empleado" />
          </div>
          <p
            className="mt-8 border-t pt-4 text-[10px] leading-relaxed"
            style={{ borderColor: "var(--rule)", color: "var(--ink-faint)" }}
          >
            Recibi el importe neto de esta liquidacion en pago de mis haberes del periodo indicado, y duplicado de
            este recibo (art. 140 LCT).
          </p>
        </footer>
      </article>
    </>
  );
}

function Soft({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
      {children}
    </p>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-6">
      <h2
        className="mb-2 text-[10px] font-semibold tracking-widest uppercase"
        style={{ color: "var(--ink-faint)" }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function SignatureBlock({ label }: { label: string }) {
  return (
    <div className="w-64 text-center">
      <div className="mb-2 border-t" style={{ borderColor: "var(--rule-strong)" }} />
      <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
        {label}
      </p>
    </div>
  );
}
