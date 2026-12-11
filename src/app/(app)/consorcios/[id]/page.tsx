import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, PlayCircle, Pencil, Printer, UserPlus } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { coefficientsAreComplete, getUnitBalances, lastIssued } from "@/backend/services/consortium/consortium";
import { seniorityYears } from "@/backend/services/consortium/payroll";
import { formatMoney, formatRate, sumBy, toCents } from "@/shared/utils/money";
import { addPeriods, currentPeriod, formatDate, formatPeriod, periodIndex, toDateInput, today } from "@/shared/utils/dates";
import {
  CONSORTIUM_EXPENSE_CATEGORY_LABELS,
  CONSORTIUM_EXPENSE_KIND_LABELS,
  PAYMENT_METHOD_LABELS,
  type ConsortiumExpenseCategory,
  type ConsortiumExpenseKind,
  type PaymentMethod,
} from "@/shared/domain/enums";
import {
  Alert,
  Badge,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  LinkButton,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";
import {
  DeleteExpenseButton,
  ExpenseForm,
  PaymentForm,
  RemoveUnitButton,
  UnitsBulkAddForm,
  SendLiquidationEmailsButton,
  VoidLiquidationButton,
  VoidPaymentButton,
  VoidPayslipButton,
} from "./panels";

export const metadata: Metadata = { title: "Consorcio" };

const CAN_VOID_LIQUIDATION: readonly string[] = ["ADMIN", "MANAGER", "ACCOUNTANT"];

export default async function ConsorcioPage({ params }: PageProps<"/consorcios/[id]">) {
  const session = await requireStaff();
  const { id } = await params;

  const consortium = await db.consortium.findFirst({ where: { id, orgId: session.orgId } });
  if (!consortium) notFound();

  const [units, unitCounts, openExpenses, unrenderedPayments, liquidations, last, employees] = await Promise.all([
    getUnitBalances(id),
    db.consortiumUnit.findMany({
      where: { consortiumId: id },
      select: { id: true, _count: { select: { charges: true, payments: true } } },
    }),
    db.consortiumExpense.findMany({
      where: { consortiumId: id, liquidationId: null },
      orderBy: [{ date: "desc" }],
    }),
    db.consortiumPayment.findMany({
      where: { consortiumId: id, liquidationId: null, voidedAt: null },
      orderBy: [{ date: "desc" }],
      include: { unit: { select: { label: true } } },
    }),
    db.consortiumLiquidation.findMany({
      where: { consortiumId: id },
      orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
    }),
    lastIssued(id),
    db.consortiumEmployee.findMany({
      where: { consortiumId: id },
      orderBy: { fullName: "asc" },
      include: { payslips: { orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }] } },
    }),
  ]);

  const payrollPeriod = currentPeriod();
  const payslipCutoffIndex = periodIndex(addPeriods(payrollPeriod, -11));

  const money = (c: number) => formatMoney(c);
  const removableUnits = new Set(
    unitCounts.filter((u) => u._count.charges === 0 && u._count.payments === 0).map((u) => u.id),
  );

  const debtCents = sumBy(
    units.filter((u) => u.balanceCents > 0),
    (u) => u.balanceCents,
  );
  const cashCents = toCents(last?.cashClosingCents ?? consortium.openingCashCents);
  const reserveCents = toCents(last?.reserveClosingCents ?? consortium.openingReserveCents);
  const openExpensesCents = sumBy(openExpenses, (e) => toCents(e.amountCents));

  const coefficientSum = sumBy(units, (u) => u.coefficientPct);
  const coefficientsComplete = coefficientsAreComplete(units.map((u) => u.coefficientPct));

  const canVoidLiquidation = CAN_VOID_LIQUIDATION.includes(session.role);

  return (
    <>
      <Link
        href="/consorcios"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Consorcios
      </Link>

      <PageHeader
        title={consortium.name}
        subtitle={`${consortium.addressLine}, ${consortium.city}${consortium.cuit ? ` · CUIT ${consortium.cuit}` : ""}`}
        action={
          <div className="flex gap-2">
            <LinkButton href={`/consorcios/${id}/editar`} variant="secondary">
              <Pencil size={14} />
              Editar
            </LinkButton>
            <LinkButton href={`/consorcios/${id}/liquidar`} variant="primary">
              <PlayCircle size={15} />
              Liquidar expensas
            </LinkButton>
          </div>
        }
      />

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Deuda total" value={money(debtCents)} tone={debtCents > 0 ? "danger" : "ok"} />
        <Stat label="Caja actual" value={money(cashCents)} tone="accent" />
        <Stat label="Fondo de reserva" value={money(reserveCents)} tone="info" />
        <Stat
          label="Gastos sin liquidar"
          value={money(openExpensesCents)}
          tone={openExpensesCents > 0 ? "warn" : "ok"}
        />
      </div>

      <div className="space-y-6">
        {/* a. Unidades funcionales */}
        <Card>
          <CardHeader title="Unidades funcionales" subtitle={`${units.length} en el consorcio`} />
          <CardBody className="space-y-4">
            {!coefficientsComplete && units.length > 0 ? (
              <Alert tone="warn" title="Los coeficientes no suman 100%">
                Suman {formatRate(coefficientSum / 100, 4)}. Corregilos antes de liquidar.
              </Alert>
            ) : null}

            {units.length === 0 ? (
              <EmptyState title="Todavia no hay unidades cargadas" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Unidad</Th>
                    <Th align="right">Coeficiente</Th>
                    <Th>Propietario</Th>
                    <Th align="right">Saldo</Th>
                    <Th align="right">Vencido</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {units.map((u) => (
                    <Tr key={u.id}>
                      <Td>
                        <span className="text-[13px] font-medium">{u.label}</span>
                      </Td>
                      <Td align="right">
                        <span className="tnum text-[13px]">{formatRate(u.coefficientPct / 100, 4)}</span>
                      </Td>
                      <Td>
                        {u.owner ? (
                          <Link href={`/contactos/${u.owner.id}`} className="text-[13px] hover:underline">
                            {u.owner.displayName}
                          </Link>
                        ) : (
                          <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                            sin asignar
                          </span>
                        )}
                      </Td>
                      <Td align="right">
                        {u.balanceCents !== 0 ? (
                          <Money className="text-[13px] font-medium" tone={u.balanceCents > 0 ? "danger" : "ok"}>
                            {money(u.balanceCents)}
                          </Money>
                        ) : (
                          <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                            al dia
                          </span>
                        )}
                      </Td>
                      <Td align="right">
                        {u.overdueCents > 0 ? (
                          <Money className="text-[13px]" tone="danger">
                            {money(u.overdueCents)}
                          </Money>
                        ) : (
                          <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                            —
                          </span>
                        )}
                      </Td>
                      <Td align="right">
                        {removableUnits.has(u.id) ? <RemoveUnitButton unitId={u.id} /> : null}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <Td className="font-medium">Total</Td>
                    <Td align="right" className="font-medium">
                      <span className="tnum">{formatRate(coefficientSum / 100, 4)}</span>
                    </Td>
                    <Td colSpan={4} />
                  </tr>
                </tfoot>
              </Table>
            )}

            <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
              <p className="mb-2 text-xs font-medium tracking-wide uppercase" style={{ color: "var(--text-subtle)" }}>
                Cargar unidades
              </p>
              <UnitsBulkAddForm consortiumId={id} />
            </div>
          </CardBody>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* b. Registrar cobro */}
          <Card>
            <CardHeader title="Registrar cobro" />
            <CardBody>
              {units.length === 0 ? (
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  Cargá unidades antes de registrar un cobro.
                </p>
              ) : (
                <PaymentForm
                  units={units.map((u) => ({
                    id: u.id,
                    label: u.label,
                    ownerName: u.owner?.displayName ?? null,
                    balanceCents: u.balanceCents,
                  }))}
                  defaultDate={toDateInput(today())}
                />
              )}
            </CardBody>
          </Card>

          {/* d. Cobros sin rendir */}
          <Card>
            <CardHeader title="Cobros sin rendir" subtitle={`${unrenderedPayments.length} pendientes`} />
            {unrenderedPayments.length === 0 ? (
              <CardBody>
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  No hay cobros sin rendir.
                </p>
              </CardBody>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Recibo</Th>
                    <Th>UF</Th>
                    <Th>Medio</Th>
                    <Th align="right">Importe</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {unrenderedPayments.map((p) => (
                    <Tr key={p.id}>
                      <Td>
                        <span className="tnum text-[13px] font-medium">{p.number}</span>
                        <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                          {formatDate(p.date)}
                        </p>
                      </Td>
                      <Td>
                        <span className="text-[13px]">{p.unit.label}</span>
                      </Td>
                      <Td>
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ?? p.method}
                        </span>
                      </Td>
                      <Td align="right">
                        <Money className="text-[13px] font-medium" tone="ok">
                          {money(toCents(p.amountCents))}
                        </Money>
                      </Td>
                      <Td align="right">
                        <VoidPaymentButton paymentId={p.id} />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        {/* c. Gastos sin liquidar */}
        <Card>
          <CardHeader title="Gastos sin liquidar" subtitle={`${openExpenses.length} cargados`} />
          <CardBody className="space-y-4">
            {openExpenses.length > 0 ? (
              <Table>
                <thead>
                  <tr>
                    <Th>Rubro</Th>
                    <Th>Tipo</Th>
                    <Th>Descripcion</Th>
                    <Th>Proveedor</Th>
                    <Th>Factura</Th>
                    <Th>Fecha</Th>
                    <Th align="right">Importe</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {openExpenses.map((e) => (
                    <Tr key={e.id}>
                      <Td>
                        <span className="text-[13px]">
                          {CONSORTIUM_EXPENSE_CATEGORY_LABELS[e.category as ConsortiumExpenseCategory] ?? e.category}
                        </span>
                      </Td>
                      <Td>
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {CONSORTIUM_EXPENSE_KIND_LABELS[e.kind as ConsortiumExpenseKind] ?? e.kind}
                        </span>
                      </Td>
                      <Td>
                        <span className="text-[13px]">{e.description}</span>
                        {e.paidFromReserve ? (
                          <span className="ml-1.5">
                            <Badge tone="info">Fondo de reserva</Badge>
                          </span>
                        ) : null}
                      </Td>
                      <Td>
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {e.vendorName ?? "—"}
                          {e.vendorCuit ? ` · ${e.vendorCuit}` : ""}
                        </span>
                      </Td>
                      <Td>
                        <span className="tnum text-xs">{e.invoiceNumber ?? "—"}</span>
                      </Td>
                      <Td>
                        <span className="tnum text-xs">{formatDate(e.date)}</span>
                      </Td>
                      <Td align="right">
                        <Money className="text-[13px] font-medium">{money(toCents(e.amountCents))}</Money>
                      </Td>
                      <Td align="right">
                        <DeleteExpenseButton expenseId={e.id} />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            ) : (
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                No hay gastos sin liquidar.
              </p>
            )}

            <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
              <p className="mb-2 text-xs font-medium tracking-wide uppercase" style={{ color: "var(--text-subtle)" }}>
                Cargar gasto
              </p>
              <ExpenseForm consortiumId={id} defaultDate={toDateInput(today())} />
            </div>
          </CardBody>
        </Card>

        {/* Personal */}
        <Card>
          <CardHeader
            title="Personal"
            subtitle={`${employees.length} en el consorcio`}
            action={
              <LinkButton href={`/consorcios/${id}/personal/nuevo`} variant="secondary" size="sm">
                <UserPlus size={14} />
                Agregar empleado
              </LinkButton>
            }
          />
          <CardBody className="space-y-6">
            {employees.length === 0 ? (
              <EmptyState title="Todavia no hay personal cargado" />
            ) : (
              employees.map((e) => {
                const years = seniorityYears(e.startDate, payrollPeriod);
                const recentPayslips = e.payslips.filter(
                  (p) => periodIndex({ year: p.periodYear, month: p.periodMonth }) >= payslipCutoffIndex,
                );
                return (
                  <div
                    key={e.id}
                    className="space-y-3 border-b pb-6 last:border-b-0 last:pb-0"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium">{e.fullName}</p>
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          CUIL {e.cuil} · {e.category} · ingreso {formatDate(e.startDate)} · antiguedad {years}{" "}
                          {years === 1 ? "ano" : "anos"} · basico {money(toCents(e.basicCents))}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <LinkButton href={`/consorcios/${id}/personal/${e.id}`} variant="ghost" size="sm">
                          <Pencil size={13} />
                          Editar
                        </LinkButton>
                        <LinkButton href={`/consorcios/${id}/personal/${e.id}/liquidar`} variant="secondary" size="sm">
                          <PlayCircle size={13} />
                          Liquidar sueldo
                        </LinkButton>
                      </div>
                    </div>

                    {recentPayslips.length === 0 ? (
                      <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                        Sin recibos en los ultimos 12 meses.
                      </p>
                    ) : (
                      <Table>
                        <thead>
                          <tr>
                            <Th>Numero</Th>
                            <Th>Periodo</Th>
                            <Th align="right">Neto</Th>
                            <Th>Estado</Th>
                            <Th />
                          </tr>
                        </thead>
                        <tbody>
                          {recentPayslips.map((p) => (
                            <Tr key={p.id}>
                              <Td>
                                <span className="tnum text-[13px] font-medium">{p.number}</span>
                              </Td>
                              <Td>
                                <span className="text-[13px]">
                                  {formatPeriod({ year: p.periodYear, month: p.periodMonth })}
                                </span>
                              </Td>
                              <Td align="right">
                                <Money className="text-[13px] font-medium">{money(toCents(p.netCents))}</Money>
                              </Td>
                              <Td>
                                <Badge tone={p.status === "ISSUED" ? "ok" : "neutral"}>
                                  {p.status === "ISSUED" ? "Emitido" : "Anulado"}
                                </Badge>
                              </Td>
                              <Td align="right">
                                <div className="flex flex-col items-end gap-1.5">
                                  <a
                                    href={`/recibo-sueldo/${p.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-xs font-medium"
                                    style={{ color: "var(--text-muted)" }}
                                  >
                                    <Printer size={12} />
                                    Recibo
                                  </a>
                                  {p.status === "ISSUED" ? <VoidPayslipButton payslipId={p.id} /> : null}
                                </div>
                              </Td>
                            </Tr>
                          ))}
                        </tbody>
                      </Table>
                    )}
                  </div>
                );
              })
            )}
          </CardBody>
        </Card>

        {/* e. Liquidaciones */}
        <Card>
          <CardHeader title="Liquidaciones" subtitle={`${liquidations.length} emitidas o anuladas`} />
          {liquidations.length === 0 ? (
            <CardBody>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                Todavia no se emitio ninguna liquidacion.
              </p>
            </CardBody>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Numero</Th>
                  <Th>Periodo</Th>
                  <Th>Emision</Th>
                  <Th>Vencimiento</Th>
                  <Th align="right">Total del mes</Th>
                  <Th>Estado</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {liquidations.map((l) => {
                  const monthTotal =
                    toCents(l.ordinaryCents) +
                    toCents(l.extraordinaryCents) +
                    toCents(l.reserveCents) +
                    toCents(l.interestCents);
                  const isLastIssued = l.status === "ISSUED" && l.id === last?.id;
                  return (
                    <Tr key={l.id}>
                      <Td>
                        <span className="tnum text-[13px] font-medium">{l.number}</span>
                      </Td>
                      <Td>
                        <span className="text-[13px]">{formatPeriod({ year: l.periodYear, month: l.periodMonth })}</span>
                      </Td>
                      <Td>
                        <span className="tnum text-xs">{formatDate(l.issueDate)}</span>
                      </Td>
                      <Td>
                        <span className="tnum text-xs">{formatDate(l.dueDate)}</span>
                      </Td>
                      <Td align="right">
                        <Money className="text-[13px] font-medium">{money(monthTotal)}</Money>
                      </Td>
                      <Td>
                        <Badge tone={l.status === "ISSUED" ? "ok" : "neutral"}>
                          {l.status === "ISSUED" ? "Emitida" : "Anulada"}
                        </Badge>
                      </Td>
                      <Td align="right">
                        <div className="flex flex-col items-end gap-1.5">
                          <a
                            href={`/expensas/${l.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium"
                            style={{ color: "var(--text-muted)" }}
                          >
                            <Printer size={12} />
                            Imprimir
                          </a>
                          {l.status === "ISSUED" ? (
                            <SendLiquidationEmailsButton liquidationId={l.id} />
                          ) : null}
                          {isLastIssued && canVoidLiquidation ? (
                            <VoidLiquidationButton liquidationId={l.id} consortiumId={id} />
                          ) : null}
                        </div>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
