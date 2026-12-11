import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { requireSession } from "@/backend/auth/auth";
import { isStaffRole } from "@/shared/domain/enums";
import { ownerSeesLiquidation } from "@/backend/services/consortium/consortium";
import { db } from "@/backend/database/db";
import { formatMoney, toCents } from "@/shared/utils/money";
import { formatDate, formatDateLong, formatPeriod } from "@/shared/utils/dates";
import {
  CONSORTIUM_EXPENSE_CATEGORIES,
  CONSORTIUM_EXPENSE_CATEGORY_LABELS,
} from "@/shared/domain/enums";
import {
  DocumentBlock,
  DocumentCell,
  DocumentFooter,
  DocumentHeader,
  DocumentRow,
  DocumentTable,
  DocumentTotal,
  PrintBar,
} from "@/frontend/components/print/print";

export const metadata: Metadata = { title: "Liquidacion de expensas" };

/**
 * Liquidacion de expensas de un consorcio.
 *
 * Sigue el contenido que la Ley 941 (CABA) exige a la liquidacion mensual:
 * datos del administrador con su inscripcion en el Registro Publico, datos del
 * consorcio con su CUIT, detalle de ingresos y egresos, gastos con proveedor,
 * CUIT y comprobante, estado del fondo de reserva y el prorrateo por unidad.
 * Todo sale de los totales congelados al emitir: se reimprime siempre igual.
 */
export default async function ExpensasPage({ params }: PageProps<"/expensas/[id]">) {
  const session = await requireSession();
  const { id } = await params;
  const isStaff = isStaffRole(session.role);

  // Un propietario ve las liquidaciones de los consorcios donde tiene unidad.
  if (!isStaff) {
    const allowed =
      session.contactId !== null && (await ownerSeesLiquidation(session.orgId, session.contactId, id));
    if (!allowed) notFound();
  }

  const liquidation = await db.consortiumLiquidation.findFirst({
    where: { id, orgId: session.orgId },
    include: {
      consortium: { include: { org: true } },
      expenses: { orderBy: { date: "asc" } },
      charges: {
        include: {
          unit: { select: { label: true, coefficientPct: true, owner: { select: { displayName: true } } } },
        },
      },
    },
  });
  if (!liquidation) notFound();

  const { consortium } = liquidation;
  const org = consortium.org;
  const period = formatPeriod({ year: liquidation.periodYear, month: liquidation.periodMonth });
  const money = (v: bigint | number) => formatMoney(toCents(v));
  const charges = [...liquidation.charges].sort((a, b) =>
    a.unit.label.localeCompare(b.unit.label, "es", { numeric: true }),
  );
  const monthTotal =
    toCents(liquidation.ordinaryCents) +
    toCents(liquidation.extraordinaryCents) +
    toCents(liquidation.reserveCents) +
    toCents(liquidation.interestCents);

  const byCategory = CONSORTIUM_EXPENSE_CATEGORIES.map((category) => ({
    category,
    items: liquidation.expenses.filter((e) => e.category === category),
  })).filter((g) => g.items.length > 0);

  return (
    <>
      <PrintBar
        backHref={isStaff ? `/consorcios/${consortium.id}` : "/portal/propietario"}
        backLabel={isStaff ? "Volver al consorcio" : "Volver a mis propiedades"}
      />

      <article className="sheet">
        <DocumentHeader
          org={org}
          title="Liquidacion de expensas"
          number={liquidation.number}
          date={formatDateLong(liquidation.issueDate)}
          subtitle={`Periodo ${period}`}
        />

        {liquidation.status === "VOID" ? (
          <div
            className="mb-6 rounded-lg px-4 py-3 text-sm font-semibold"
            style={{ background: "#fef2f2", color: "#b91c1c" }}
          >
            LIQUIDACION ANULADA — sin validez
          </div>
        ) : null}

        <div className="mb-8 grid grid-cols-2 gap-8">
          <DocumentBlock label="Administrador">
            <p className="font-medium">{org.name}</p>
            {org.taxId ? <Soft>CUIT {org.taxId}</Soft> : null}
            <Soft>
              {org.rpaNumber
                ? `Inscripcion RPA N° ${org.rpaNumber}`
                : "Inscripcion RPA: sin cargar (Configuracion)"}
            </Soft>
            {org.addressLine ? (
              <Soft>
                {org.addressLine}
                {org.city ? `, ${org.city}` : ""}
              </Soft>
            ) : null}
          </DocumentBlock>

          <DocumentBlock label="Consorcio">
            <p className="font-medium">{consortium.name}</p>
            {consortium.cuit ? <Soft>CUIT {consortium.cuit}</Soft> : null}
            <Soft>
              {consortium.addressLine}, {consortium.city}
            </Soft>
            {consortium.bankCbu ? <Soft>CBU {consortium.bankCbu}</Soft> : null}
            {consortium.bankAlias ? <Soft>Alias {consortium.bankAlias}</Soft> : null}
          </DocumentBlock>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-8">
          <Section title="Estado financiero (caja)">
            <DocumentTable columns={[{ label: "Concepto" }, { label: "Importe", align: "right" }]}>
              <Line label="Saldo anterior" value={money(liquidation.cashOpeningCents)} />
              <Line label="+ Cobranzas de expensas" value={money(liquidation.cashInCents)} />
              <Line label="− Gastos pagados" value={money(liquidation.cashOutCents)} />
              <Line label="Saldo de caja" value={money(liquidation.cashClosingCents)} emphasis />
            </DocumentTable>
          </Section>

          <Section title="Fondo de reserva">
            <DocumentTable columns={[{ label: "Concepto" }, { label: "Importe", align: "right" }]}>
              <Line label="Saldo anterior" value={money(liquidation.reserveOpeningCents)} />
              <Line
                label={`+ Aporte del mes (${formatPct(consortium.reserveRate * 100)} de ordinarias)`}
                value={money(liquidation.reserveCents)}
              />
              <Line label="− Utilizado" value={money(liquidation.reserveUsedCents)} />
              <Line label="Saldo del fondo" value={money(liquidation.reserveClosingCents)} emphasis />
            </DocumentTable>
          </Section>
        </div>

        <Section title="Detalle de gastos">
          <DocumentTable
            columns={[
              { label: "Fecha" },
              { label: "Concepto" },
              { label: "Proveedor" },
              { label: "Comprobante" },
              { label: "Importe", align: "right" },
            ]}
          >
            {byCategory.map((g) => (
              <CategoryRows
                key={g.category}
                title={CONSORTIUM_EXPENSE_CATEGORY_LABELS[g.category]}
                subtotal={money(g.items.reduce((a, e) => a + toCents(e.amountCents), 0))}
              >
                {g.items.map((e) => (
                  <DocumentRow key={e.id}>
                    <DocumentCell muted>
                      <span className="tnum text-xs">{formatDate(e.date)}</span>
                    </DocumentCell>
                    <DocumentCell>
                      {e.description}
                      {e.kind === "EXTRAORDINARY" ? <Tag>extraordinaria</Tag> : null}
                      {e.paidFromReserve ? <Tag>fondo de reserva</Tag> : null}
                    </DocumentCell>
                    <DocumentCell muted>
                      <span className="text-xs">
                        {e.vendorName ?? "—"}
                        {e.vendorCuit ? ` · CUIT ${e.vendorCuit}` : ""}
                      </span>
                    </DocumentCell>
                    <DocumentCell muted>
                      <span className="tnum text-xs">{e.invoiceNumber ?? "—"}</span>
                    </DocumentCell>
                    <DocumentCell align="right">{money(e.amountCents)}</DocumentCell>
                  </DocumentRow>
                ))}
              </CategoryRows>
            ))}
          </DocumentTable>
        </Section>

        <Section title="Resumen del mes">
          <DocumentTable columns={[{ label: "Concepto" }, { label: "Importe", align: "right" }]}>
            <Line label="Expensas ordinarias" value={money(liquidation.ordinaryCents)} />
            <Line label="Expensas extraordinarias" value={money(liquidation.extraordinaryCents)} />
            <Line label="Fondo de reserva" value={money(liquidation.reserveCents)} />
            <Line
              label={`Intereses por mora (${formatPct(consortium.lateInterestRate * 100)} mensual)`}
              value={money(liquidation.interestCents)}
            />
            <Line label="Total del mes" value={formatMoney(monthTotal)} emphasis />
          </DocumentTable>
        </Section>

        <Section title="Prorrateo por unidad funcional">
          <div className="text-[10px]">
            <DocumentTable
              columns={[
                { label: "UF" },
                { label: "Propietario" },
                { label: "Coef.", align: "right" },
                { label: "Saldo ant.", align: "right" },
                { label: "Interes", align: "right" },
                { label: "Ordin.", align: "right" },
                { label: "Extraord.", align: "right" },
                { label: "F. reserva", align: "right" },
                { label: "A pagar", align: "right" },
              ]}
            >
              {charges.map((c) => (
                <DocumentRow key={c.id}>
                  <DocumentCell>{c.unit.label}</DocumentCell>
                  <DocumentCell muted>{c.unit.owner?.displayName ?? "—"}</DocumentCell>
                  <DocumentCell align="right">{formatPct(c.unit.coefficientPct)}</DocumentCell>
                  <DocumentCell align="right">{money(c.previousBalanceCents)}</DocumentCell>
                  <DocumentCell align="right">{money(c.interestCents)}</DocumentCell>
                  <DocumentCell align="right">{money(c.ordinaryCents)}</DocumentCell>
                  <DocumentCell align="right">{money(c.extraordinaryCents)}</DocumentCell>
                  <DocumentCell align="right">{money(c.reserveCents)}</DocumentCell>
                  <DocumentCell align="right">
                    <strong>{formatMoney(toCents(c.previousBalanceCents) + toCents(c.chargeCents))}</strong>
                  </DocumentCell>
                </DocumentRow>
              ))}
            </DocumentTable>
          </div>
        </Section>

        <DocumentTotal
          label="Vencimiento"
          value={formatDate(liquidation.dueDate)}
          note={
            consortium.bankCbu || consortium.bankAlias
              ? `Transferir a la cuenta del consorcio${consortium.bankAlias ? `, alias ${consortium.bankAlias}` : ""}${consortium.bankCbu ? `, CBU ${consortium.bankCbu}` : ""}.`
              : "Abonar en la administracion."
          }
        />

        <DocumentFooter
          signatureLabel={`${org.name} — Administracion`}
          legend={
            `Liquidacion del periodo ${period} emitida el ${formatDate(liquidation.issueDate)} ` +
            "conforme a la Ley 941 de la Ciudad de Buenos Aires. El saldo anterior de cada unidad incluye " +
            "los pagos recibidos hasta la emision. Los intereses se calculan sobre el capital vencido e " +
            "impago, sin capitalizar intereses. Los comprobantes de los gastos estan a disposicion de los " +
            "copropietarios en la administracion."
          }
        />
      </article>
    </>
  );
}

function formatPct(points: number): string {
  return `${points.toLocaleString("es-AR", { maximumFractionDigits: 4 })}%`;
}

function Soft({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
      {children}
    </p>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="ml-1.5 text-[10px] uppercase" style={{ color: "var(--ink-faint)" }}>
      ({children})
    </span>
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

function Line({ label, value, emphasis }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <DocumentRow emphasis={emphasis}>
      <DocumentCell>{label}</DocumentCell>
      <DocumentCell align="right">{value}</DocumentCell>
    </DocumentRow>
  );
}

function CategoryRows({
  title,
  subtotal,
  children,
}: {
  title: string;
  subtotal: string;
  children: ReactNode;
}) {
  return (
    <>
      <DocumentRow emphasis>
        <DocumentCell colSpan={4}>{title}</DocumentCell>
        <DocumentCell align="right">{subtotal}</DocumentCell>
      </DocumentRow>
      {children}
    </>
  );
}
