import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireSession } from "@/backend/auth/auth";
import { isStaffRole } from "@/shared/domain/enums";
import { ownerOwnsSettlement } from "@/backend/services/rentals/portal";
import { db } from "@/backend/database/db";
import { formatMoney } from "@/shared/utils/money";
import { formatDate, formatDateLong, formatPeriod } from "@/shared/utils/dates";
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

export const metadata: Metadata = { title: "Liquidacion" };

/**
 * Liquidacion al propietario.
 *
 * Es el papel mas importante que entrega una inmobiliaria: demuestra que lo
 * que se cobro se rindio. Por eso muestra la cuenta completa —bruto cobrado,
 * honorarios retenidos, descuentos, neto— y no solo el importe a transferir.
 * Un propietario tiene que poder rehacer la cuenta con una calculadora.
 */
export default async function LiquidacionPage({
  params,
}: PageProps<"/liquidaciones/[id]">) {
  const session = await requireSession();
  const { id } = await params;

  // Un propietario ve SU liquidacion, y solo la suya. Ver la nota del recibo.
  if (!isStaffRole(session.role)) {
    const allowed =
      session.contactId !== null &&
      (await ownerOwnsSettlement(session.orgId, session.contactId, id));
    if (!allowed) notFound();
  }

  const settlement = await db.ownerSettlement.findFirst({
    where: { id, orgId: session.orgId },
    include: {
      org: true,
      owner: true,
      lines: {
        orderBy: [{ kind: "asc" }, { label: "asc" }],
        include: {
          lease: {
            select: {
              number: true,
              unit: {
                select: { label: true, property: { select: { name: true } } },
              },
            },
          },
        },
      },
    },
  });

  if (!settlement) notFound();

  const collected = settlement.lines.filter((l) => l.kind === "COLLECTED");
  const commissions = settlement.lines.filter((l) => l.kind === "COMMISSION");
  const deductions = settlement.lines.filter(
    (l) => l.kind === "DEDUCTION" || l.kind === "ADJUSTMENT",
  );

  const period = formatPeriod({
    year: settlement.periodYear,
    month: settlement.periodMonth,
  });

  const isVoid = settlement.status === "VOID";

  return (
    <>
      {/* Ver la nota del recibo. */}
      <PrintBar
        backHref={isStaffRole(session.role) ? "/liquidaciones" : "/portal/propietario"}
        backLabel={
          isStaffRole(session.role) ? "Volver al sistema" : "Volver a mis propiedades"
        }
      />

      <article className="sheet">
        <DocumentHeader
          org={settlement.org}
          title="Liquidacion a propietario"
          number={settlement.number}
          date={formatDateLong(settlement.issueDate)}
          subtitle={`Periodo ${period}`}
        />

        {isVoid ? (
          <div
            className="mb-6 rounded-lg px-4 py-3 text-sm font-semibold"
            style={{ background: "#fef2f2", color: "#b91c1c" }}
          >
            LIQUIDACION ANULADA — sin validez
          </div>
        ) : null}

        <div className="mb-8 grid grid-cols-2 gap-8">
          <DocumentBlock label="Propietario">
            <p className="font-medium">{settlement.owner.displayName}</p>
            {settlement.owner.docNumber ? (
              <p className="tnum text-xs" style={{ color: "var(--ink-soft)" }}>
                {settlement.owner.docType} {settlement.owner.docNumber}
              </p>
            ) : null}
            {settlement.owner.email ? (
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                {settlement.owner.email}
              </p>
            ) : null}
          </DocumentBlock>

          <DocumentBlock label="Transferencia">
            {settlement.owner.bankCbu || settlement.owner.bankAlias ? (
              <>
                {settlement.owner.bankName ? (
                  <p className="font-medium">{settlement.owner.bankName}</p>
                ) : null}
                {settlement.owner.bankCbu ? (
                  <p className="tnum text-xs" style={{ color: "var(--ink-soft)" }}>
                    CBU {settlement.owner.bankCbu}
                  </p>
                ) : null}
                {settlement.owner.bankAlias ? (
                  <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                    Alias {settlement.owner.bankAlias}
                  </p>
                ) : null}
                {settlement.paidAt ? (
                  <p className="tnum mt-1 text-xs" style={{ color: "var(--ink-soft)" }}>
                    Transferida el {formatDate(settlement.paidAt)}
                  </p>
                ) : null}
              </>
            ) : (
              <p style={{ color: "var(--ink-soft)" }}>Sin datos bancarios cargados</p>
            )}
          </DocumentBlock>
        </div>

        {/* --- Cobrado -------------------------------------------------- */}
        <section className="mb-6">
          <h2
            className="mb-2 text-[10px] font-semibold tracking-widest uppercase"
            style={{ color: "var(--ink-faint)" }}
          >
            Cobrado en el periodo
          </h2>
          <DocumentTable
            columns={[
              { label: "Unidad" },
              { label: "Contrato" },
              { label: "Importe", align: "right" },
            ]}
          >
            {collected.length === 0 ? (
              <DocumentRow>
                <DocumentCell colSpan={3} muted>
                  Sin cobranzas en el periodo.
                </DocumentCell>
              </DocumentRow>
            ) : (
              collected.map((l) => (
                <DocumentRow key={l.id}>
                  <DocumentCell>
                    {l.lease
                      ? `${l.lease.unit.property.name} — ${l.lease.unit.label}`
                      : l.label}
                  </DocumentCell>
                  <DocumentCell muted>
                    <span className="tnum text-xs">{l.lease?.number ?? "—"}</span>
                  </DocumentCell>
                  <DocumentCell align="right">
                    {formatMoney(Number(l.amountCents))}
                  </DocumentCell>
                </DocumentRow>
              ))
            )}

            <DocumentRow emphasis>
              <DocumentCell colSpan={2}>Total cobrado</DocumentCell>
              <DocumentCell align="right">
                {formatMoney(Number(settlement.grossCents))}
              </DocumentCell>
            </DocumentRow>
          </DocumentTable>
        </section>

        {/* --- Retenciones ---------------------------------------------- */}
        {commissions.length > 0 || deductions.length > 0 ? (
          <section className="mb-6">
            <h2
              className="mb-2 text-[10px] font-semibold tracking-widest uppercase"
              style={{ color: "var(--ink-faint)" }}
            >
              Deducciones
            </h2>
            <DocumentTable
              columns={[
                { label: "Concepto" },
                { label: "Importe", align: "right" },
              ]}
            >
              {commissions.map((l) => (
                <DocumentRow key={l.id}>
                  <DocumentCell>{l.label}</DocumentCell>
                  <DocumentCell align="right">
                    {formatMoney(Number(l.amountCents))}
                  </DocumentCell>
                </DocumentRow>
              ))}

              {deductions.map((l) => (
                <DocumentRow key={l.id}>
                  <DocumentCell>{l.label}</DocumentCell>
                  <DocumentCell align="right">
                    {formatMoney(Number(l.amountCents))}
                  </DocumentCell>
                </DocumentRow>
              ))}

              <DocumentRow emphasis>
                <DocumentCell>Total deducciones</DocumentCell>
                <DocumentCell align="right">
                  {formatMoney(
                    -(
                      Number(settlement.commissionCents) +
                      Number(settlement.deductionCents)
                    ),
                  )}
                </DocumentCell>
              </DocumentRow>
            </DocumentTable>
          </section>
        ) : null}

        <DocumentTotal
          label="Neto a transferir"
          value={formatMoney(Number(settlement.netCents))}
          note={`${formatMoney(Number(settlement.grossCents))} cobrados menos ${formatMoney(
            Number(settlement.commissionCents) + Number(settlement.deductionCents),
          )} de deducciones`}
        />

        {settlement.notes ? (
          <p className="mt-6 text-xs" style={{ color: "var(--ink-soft)" }}>
            {settlement.notes}
          </p>
        ) : null}

        <DocumentFooter
          signatureLabel={settlement.org.name}
          legend={
            "Esta liquidacion rinde exclusivamente los importes efectivamente cobrados al inquilino durante el " +
            `periodo ${period}. Las cuotas devengadas y no cobradas no se incluyen y quedan pendientes para la ` +
            "liquidacion del periodo en que se perciban. Los honorarios de administracion se calculan sobre lo " +
            `cobrado. Emitida el ${formatDate(settlement.createdAt)}.`
          }
        />
      </article>
    </>
  );
}
