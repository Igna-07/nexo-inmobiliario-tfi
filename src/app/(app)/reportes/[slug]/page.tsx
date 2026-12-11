import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import {
  getComercial,
  getFlujoDeCaja,
  getMorosidad,
  getRentRoll,
  getRentabilidadPorUnidad,
  parseDateRange,
} from "@/backend/services/reports/reports";
import { formatMoney, formatRate } from "@/shared/utils/money";
import { formatDate, toDateInput } from "@/shared/utils/dates";
import { INDEX_KIND_LABELS, type IndexKind } from "@/shared/domain/enums";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  LinkButton,
  Meter,
  Money,
  PageHeader,
  Select,
  Stat,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";

const SLUGS = [
  "rent-roll",
  "morosidad",
  "flujo-de-caja",
  "rentabilidad-por-unidad",
  "comercial",
] as const;
type Slug = (typeof SLUGS)[number];

const TITLES: Record<Slug, { title: string; subtitle: string }> = {
  "rent-roll": {
    title: "Rent roll",
    subtitle: "Contratos vigentes (ACTIVE/ENDING) con alquiler, saldo y proximo ajuste.",
  },
  morosidad: {
    title: "Morosidad",
    subtitle: "Deuda vencida por antiguedad, ordenada por la deuda mas vieja primero.",
  },
  "flujo-de-caja": {
    title: "Flujo de caja",
    subtitle: "Facturado, cobrado, liquidado a propietarios y honorarios, mes a mes.",
  },
  "rentabilidad-por-unidad": {
    title: "Rentabilidad por unidad",
    subtitle: "Cobrado, honorarios y reparaciones por unidad en el rango elegido.",
  },
  comercial: {
    title: "Comercial",
    subtitle: "Publicaciones, prospectos y operaciones en el rango elegido.",
  },
};

function isSlug(value: string): value is Slug {
  return (SLUGS as readonly string[]).includes(value);
}

export async function generateMetadata({
  params,
}: PageProps<"/reportes/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return { title: isSlug(slug) ? TITLES[slug].title : "Reporte" };
}

const money = (c: number) => formatMoney(c, { hideDecimals: true });

export default async function ReportePage({
  params,
  searchParams,
}: PageProps<"/reportes/[slug]">) {
  const session = await requireStaff();
  const { slug } = await params;
  if (!isSlug(slug)) notFound();

  const sp = await searchParams;
  const get = (key: string) => {
    const v = sp[key];
    return typeof v === "string" ? v : undefined;
  };

  const { title, subtitle } = TITLES[slug];

  // Cada reporte arma su propia query string para el boton de exportar, con
  // los filtros REALMENTE aplicados (no los crudos de la URL): asi la
  // pantalla y el CSV siempre muestran exactamente lo mismo, incluso cuando
  // el usuario no eligio ningun filtro y se usa el valor por defecto.
  let csvQuery = "";
  let body: React.ReactNode;

  if (slug === "rent-roll") {
    const report = await getRentRoll(session.orgId);
    body = <RentRollTable rows={report.rows} />;
  } else if (slug === "morosidad") {
    const report = await getMorosidad(session.orgId);
    body = <MorosidadTable report={report} />;
  } else if (slug === "flujo-de-caja") {
    const meses = Number(get("meses") ?? "12");
    const months = [6, 12, 24].includes(meses) ? meses : 12;
    csvQuery = `?meses=${months}`;
    const report = await getFlujoDeCaja(session.orgId, months);
    body = (
      <>
        <MonthsFilter slug={slug} months={months} />
        <FlujoDeCajaTable rows={report.rows} />
      </>
    );
  } else if (slug === "rentabilidad-por-unidad") {
    const { from, to } = parseDateRange({ desde: get("desde"), hasta: get("hasta") });
    csvQuery = `?desde=${toDateInput(from)}&hasta=${toDateInput(to)}`;
    const report = await getRentabilidadPorUnidad(session.orgId, from, to);
    body = (
      <>
        <RangeFilter slug={slug} from={from} to={to} />
        <RentabilidadTable rows={report.rows} />
      </>
    );
  } else {
    const { from, to } = parseDateRange({ desde: get("desde"), hasta: get("hasta") });
    csvQuery = `?desde=${toDateInput(from)}&hasta=${toDateInput(to)}`;
    const report = await getComercial(session.orgId, from, to);
    body = (
      <>
        <RangeFilter slug={slug} from={from} to={to} />
        <ComercialSections report={report} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={title}
        subtitle={subtitle}
        action={
          <LinkButton href={`/reportes/${slug}/csv${csvQuery}`} variant="secondary">
            <Download size={15} />
            Exportar CSV
          </LinkButton>
        }
      />
      {body}
    </>
  );
}

// --- Filtros -----------------------------------------------------------

function MonthsFilter({ slug, months }: { slug: Slug; months: number }) {
  return (
    <form
      method="get"
      action={`/reportes/${slug}`}
      className="mb-4 flex items-end gap-3"
    >
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium">Periodo</span>
        <Select name="meses" defaultValue={String(months)} className="w-40">
          <option value="6">Ultimos 6 meses</option>
          <option value="12">Ultimos 12 meses</option>
          <option value="24">Ultimos 24 meses</option>
        </Select>
      </label>
      <button
        type="submit"
        className="h-9 rounded-lg border px-3.5 text-sm font-medium hover:bg-[var(--surface-2)]"
        style={{ borderColor: "var(--border-strong)" }}
      >
        Aplicar
      </button>
    </form>
  );
}

function RangeFilter({ slug, from, to }: { slug: Slug; from: Date; to: Date }) {
  return (
    <form
      method="get"
      action={`/reportes/${slug}`}
      className="mb-4 flex flex-wrap items-end gap-3"
    >
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium">Desde</span>
        <Input type="date" name="desde" defaultValue={toDateInput(from)} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium">Hasta</span>
        <Input type="date" name="hasta" defaultValue={toDateInput(to)} />
      </label>
      <button
        type="submit"
        className="h-9 rounded-lg border px-3.5 text-sm font-medium hover:bg-[var(--surface-2)]"
        style={{ borderColor: "var(--border-strong)" }}
      >
        Aplicar
      </button>
    </form>
  );
}

// --- 1. Rent roll --------------------------------------------------------

function RentRollTable({
  rows,
}: {
  rows: Awaited<ReturnType<typeof getRentRoll>>["rows"];
}) {
  if (rows.length === 0) {
    return (
      <Card>
        <EmptyState
          title="No hay contratos vigentes"
          description="Cuando haya contratos ACTIVE o ENDING, van a aparecer aca."
        />
      </Card>
    );
  }

  return (
    <Card>
      <Table>
        <thead>
          <Tr>
            <Th>Contrato</Th>
            <Th>Inmueble / unidad</Th>
            <Th>Inquilino</Th>
            <Th>Propietario(s)</Th>
            <Th align="right">Alquiler</Th>
            <Th>Inicio</Th>
            <Th>Fin</Th>
            <Th>Proximo ajuste</Th>
            <Th align="right">Saldo</Th>
            <Th align="right">Atraso</Th>
          </Tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Tr key={r.leaseId}>
              <Td>{r.number}</Td>
              <Td>
                {r.propertyName} · {r.unitLabel}
              </Td>
              <Td>{r.tenantName}</Td>
              <Td className="max-w-56 truncate">
                <span title={r.ownerNames}>{r.ownerNames}</span>
              </Td>
              <Td align="right">
                <Money>
                  {formatMoney(r.currentRentCents, { currency: r.currency, hideDecimals: true })}
                </Money>
              </Td>
              <Td>{formatDate(r.startDate)}</Td>
              <Td>{formatDate(r.endDate)}</Td>
              <Td>
                {r.nextAdjustmentDate ? (
                  <>
                    {formatDate(r.nextAdjustmentDate)}
                    <span className="ml-1 text-xs" style={{ color: "var(--text-subtle)" }}>
                      ({INDEX_KIND_LABELS[r.adjustmentIndex as IndexKind] ?? r.adjustmentIndex})
                    </span>
                  </>
                ) : (
                  "-"
                )}
              </Td>
              <Td align="right">
                <Money tone={r.balanceCents > 0 ? "warn" : undefined}>{money(r.balanceCents)}</Money>
              </Td>
              <Td align="right">
                {r.oldestOverdueDays > 0 ? (
                  <Badge tone={r.oldestOverdueDays > 30 ? "danger" : "warn"}>
                    {r.oldestOverdueDays} dias
                  </Badge>
                ) : (
                  "-"
                )}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

// --- 2. Morosidad ----------------------------------------------------------

function MorosidadTable({
  report,
}: {
  report: Awaited<ReturnType<typeof getMorosidad>>;
}) {
  if (report.rows.length === 0) {
    return (
      <Card>
        <EmptyState
          title="No hay deuda vencida"
          description="Ningun contrato tiene cuotas vencidas al dia de hoy."
        />
      </Card>
    );
  }

  return (
    <Card>
      <Table>
        <thead>
          <Tr>
            <Th>Contrato</Th>
            <Th>Inquilino</Th>
            <Th>Inmueble / unidad</Th>
            <Th align="right">0-30 dias</Th>
            <Th align="right">31-60 dias</Th>
            <Th align="right">61-90 dias</Th>
            <Th align="right">+90 dias</Th>
            <Th align="right">Total</Th>
          </Tr>
        </thead>
        <tbody>
          {report.rows.map((r) => (
            <Tr key={r.leaseId}>
              <Td>{r.leaseNumber}</Td>
              <Td>{r.tenantName}</Td>
              <Td>
                {r.propertyName} · {r.unitLabel}
              </Td>
              <Td align="right">{r.d0to30Cents > 0 ? money(r.d0to30Cents) : "-"}</Td>
              <Td align="right">{r.d31to60Cents > 0 ? money(r.d31to60Cents) : "-"}</Td>
              <Td align="right">{r.d61to90Cents > 0 ? money(r.d61to90Cents) : "-"}</Td>
              <Td align="right">
                {r.dOver90Cents > 0 ? <Money tone="danger">{money(r.dOver90Cents)}</Money> : "-"}
              </Td>
              <Td align="right">
                <Money tone="warn">{money(r.totalCents)}</Money>
              </Td>
            </Tr>
          ))}
          <Tr className="font-semibold">
            <Td colSpan={3}>Total general</Td>
            <Td align="right">{money(report.totals.d0to30Cents)}</Td>
            <Td align="right">{money(report.totals.d31to60Cents)}</Td>
            <Td align="right">{money(report.totals.d61to90Cents)}</Td>
            <Td align="right">{money(report.totals.dOver90Cents)}</Td>
            <Td align="right">{money(report.totals.totalCents)}</Td>
          </Tr>
        </tbody>
      </Table>
    </Card>
  );
}

// --- 3. Flujo de caja --------------------------------------------------

function FlujoDeCajaTable({
  rows,
}: {
  rows: Awaited<ReturnType<typeof getFlujoDeCaja>>["rows"];
}) {
  if (rows.every((r) => r.billedCents === 0 && r.collectedCents === 0)) {
    return (
      <Card>
        <EmptyState title="Todavia no hay movimientos" description="No se emitieron cuotas ni se registraron cobros en el rango." />
      </Card>
    );
  }

  return (
    <Card>
      <Table>
        <thead>
          <Tr>
            <Th>Periodo</Th>
            <Th align="right">Facturado</Th>
            <Th align="right">Cobrado</Th>
            <Th>Cobrabilidad</Th>
            <Th align="right">Liquidado a propietarios</Th>
            <Th align="right">Honorarios</Th>
          </Tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Tr key={`${r.period.year}-${r.period.month}`}>
              <Td>
                {String(r.period.month).padStart(2, "0")}/{r.period.year}
              </Td>
              <Td align="right">{money(r.billedCents)}</Td>
              <Td align="right">{money(r.collectedCents)}</Td>
              <Td className="min-w-32">
                <Meter value={r.collectionRate} tone={r.collectionRate < 0.8 ? "warn" : "ok"} />
              </Td>
              <Td align="right">{money(r.settledCents)}</Td>
              <Td align="right">{money(r.commissionCents)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

// --- 4. Rentabilidad por unidad ------------------------------------------

function RentabilidadTable({
  rows,
}: {
  rows: Awaited<ReturnType<typeof getRentabilidadPorUnidad>>["rows"];
}) {
  if (rows.length === 0) {
    return (
      <Card>
        <EmptyState
          title="No hay datos en el rango elegido"
          description="No hay liquidaciones emitidas ni reparaciones terminadas en el periodo. Ajusta el rango de fechas."
        />
      </Card>
    );
  }

  return (
    <Card>
      <Table>
        <thead>
          <Tr>
            <Th>Inmueble / unidad</Th>
            <Th align="right">Cobrado</Th>
            <Th align="right">Honorarios</Th>
            <Th align="right">Reparaciones</Th>
            <Th align="right">Neto para el propietario</Th>
          </Tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Tr key={r.unitId}>
              <Td>
                {r.propertyName} · {r.unitLabel}
              </Td>
              <Td align="right">{money(r.collectedCents)}</Td>
              <Td align="right">{money(r.commissionCents)}</Td>
              <Td align="right">{r.repairsCents > 0 ? money(r.repairsCents) : "-"}</Td>
              <Td align="right">
                <Money tone={r.netCents >= 0 ? "ok" : "danger"}>{money(r.netCents)}</Money>
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

// --- 5. Comercial ----------------------------------------------------------

function ComercialSections({
  report,
}: {
  report: Awaited<ReturnType<typeof getComercial>>;
}) {
  const { listings, leads, deals } = report;
  const noListings =
    listings.activeByOperation.length === 0 &&
    listings.reservedCount === 0 &&
    listings.closedByOperation.length === 0;
  const noLeads = leads.byStage.length === 0;
  const noDeals = deals.byStatus.length === 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Publicaciones" subtitle="Activas, reservadas y cerradas en el periodo" />
        <CardBody>
          {noListings ? (
            <EmptyState
              title="Todavia no hay publicaciones"
              description="Cuando se carguen publicaciones de venta o alquiler, van a aparecer aca."
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {(["SALE", "RENT"] as const).map((op) => (
                <Stat
                  key={op}
                  label={`Activas · ${op === "SALE" ? "Venta" : "Alquiler"}`}
                  value={listings.activeByOperation.find((r) => r.operation === op)?.count ?? 0}
                />
              ))}
              <Stat label="Reservadas" value={listings.reservedCount} />
              <Stat
                label="Dias promedio publicada"
                value={listings.avgDaysPublished === null ? "-" : listings.avgDaysPublished}
                hint="De las publicaciones cerradas en el periodo"
              />
              {listings.closedByOperation.map((r) => (
                <Stat
                  key={r.operation}
                  label={`Cerradas · ${r.operation === "SALE" ? "Venta" : "Alquiler"}`}
                  value={r.count}
                />
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Prospectos" subtitle="Por etapa y por fuente, con tasa de conversion" />
        <CardBody className="space-y-5">
          {noLeads ? (
            <EmptyState
              title="Todavia no hay prospectos"
              description="Cuando se carguen prospectos en el periodo, van a aparecer aca."
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {leads.byStage.map((r) => (
                  <Badge key={r.status} tone="info">
                    {r.status}: {r.count}
                  </Badge>
                ))}
              </div>
              <Table>
                <thead>
                  <Tr>
                    <Th>Fuente</Th>
                    <Th align="right">Prospectos</Th>
                    <Th align="right">Ganados</Th>
                    <Th align="right">Conversion</Th>
                  </Tr>
                </thead>
                <tbody>
                  {leads.bySource.map((r) => (
                    <Tr key={r.source}>
                      <Td>{r.source}</Td>
                      <Td align="right">{r.total}</Td>
                      <Td align="right">{r.won}</Td>
                      <Td align="right">{formatRate(r.conversionRate)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Operaciones" subtitle="Por estado, y honorarios estimados de las cerradas" />
        <CardBody className="space-y-5">
          {noDeals ? (
            <EmptyState
              title="Todavia no hay operaciones"
              description="Cuando se cierre una reserva o venta en el periodo, va a aparecer aca."
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {deals.byStatus.map((r) => (
                  <Badge key={r.status} tone="accent">
                    {r.status}: {r.count}
                  </Badge>
                ))}
              </div>
              {deals.closedFeesByCurrency.length > 0 && (
                <Table>
                  <thead>
                    <Tr>
                      <Th>Moneda</Th>
                      <Th align="right">Honorarios estimados (cerradas)</Th>
                    </Tr>
                  </thead>
                  <tbody>
                    {deals.closedFeesByCurrency.map((r) => (
                      <Tr key={r.currency}>
                        <Td>{r.currency}</Td>
                        <Td align="right">
                          <Money>{formatMoney(r.feeCents, { currency: r.currency, hideDecimals: true })}</Money>
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
