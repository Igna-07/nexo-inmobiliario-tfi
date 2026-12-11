import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CalendarDays,
  Handshake,
  Megaphone,
  Target,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { FINANCE_ROLES, SALES_ROLES } from "@/shared/domain/enums";
import { getDashboard } from "@/backend/services/reports/dashboard";
import { getListingStats } from "@/backend/services/sales/listings";
import { getDealStats } from "@/backend/services/sales/deals";
import { countOpenLeads } from "@/backend/services/sales/crm";
import { formatArgDateTime, listAgenda } from "@/backend/services/sales/agenda";
import { ACTIVITY_KIND_LABELS } from "@/shared/domain/enums";
import { formatMoney } from "@/shared/utils/money";
import { addDays, formatDate, formatPeriod, formatPeriodShort, daysBetween, today } from "@/shared/utils/dates";
import {
  Badge,
  Card,
  CardBody,
  Dot,
  CardHeader,
  EmptyState,
  Meter,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
} from "@/frontend/components/ui";
import { BillingChart } from "./billing-chart";
import { dismissNotificationAction } from "@/backend/actions/tablero";
import { db } from "@/backend/database/db";
import { getLeaseRisks } from "@/backend/services/rentals/risk";

export const metadata: Metadata = { title: "Tablero" };

export default async function TableroPage() {
  const session = await requireStaff();
  const now = today();
  const [data, listingStats, dealStats, leads, agenda, risks, notifications, setup] = await Promise.all([
    getDashboard(session.orgId),
    getListingStats(session.orgId),
    getDealStats(session.orgId),
    countOpenLeads(session.orgId, addDays(now, -7)),
    listAgenda(session.orgId, { userId: session.userId }),
    getLeaseRisks(session.orgId),
    // Avisos que dejan el bot (derivaciones) y el portal (emergencias): alguien
    // tiene que verlos, asi que quedan aca hasta que se marcan como atendidos.
    db.notification.findMany({
      // Los avisos generales importantes y los personales de quien mira.
      where: {
        orgId: session.orgId,
        readAt: null,
        OR: [{ userId: null, severity: "WARN" }, { userId: session.userId }],
      },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, title: true, body: true, link: true },
    }),
    getSetupSteps(session.orgId),
  ]);
  // Un vendedor ve lo comercial; la cobranza y los ajustes son de administracion.
  const finance = FINANCE_ROLES.includes(session.role);
  const highRisk = [...risks.values()].filter((r) => r.level === "HIGH").length;
  const staleDays = data.alertas.staleIndexDays;
  const attention = [
    ...notifications.map((n) => ({
      key: n.id,
      tone: "danger" as const,
      text: n.body ? `${n.title} · ${n.body}` : n.title,
      href: n.link ?? "/tablero",
      cta: "Ver",
      dismissId: n.id,
    })),
    finance && highRisk > 0 && {
      tone: "danger" as const,
      text: `${highRisk} ${highRisk === 1 ? "contrato viene" : "contratos vienen"} pagando tarde o con deuda vieja`,
      href: "/reportes/morosidad",
      cta: "Ver morosidad",
    },
    finance && data.alertas.pendingAdjustments > 0 && {
      tone: "warn" as const,
      text: `${data.alertas.pendingAdjustments} ${data.alertas.pendingAdjustments === 1 ? "contrato tiene" : "contratos tienen"} un ajuste vencido o proximo`,
      href: "/contratos?filtro=ajuste",
      cta: "Revisar ajustes",
    },
    finance && staleDays !== null && staleDays > 5 && {
      tone: "danger" as const,
      text: `La serie del ICL tiene ${staleDays} dias sin actualizar`,
      href: "/indices",
      cta: "Ver indices",
    },
  ].filter((a) => a !== false);
  const myPending = [...agenda.overdue, ...agenda.today];
  // Honorarios en curso por moneda, sin sumar nunca USD con ARS.
  const feesInProgress = Object.entries(dealStats.feesInProgressByCurrency)
    .filter(([, cents]) => cents > 0)
    .map(([currency, cents]) => formatMoney(cents, { currency, hideDecimals: true }))
    .join(" + ");

  const money = (c: number) => formatMoney(c, { hideDecimals: true });

  return (
    <>
      <PageHeader
        title="Tablero"
        subtitle={`Cartera al ${formatDate(now)} · periodo ${formatPeriod(data.period)}`}
      />

      {session.role === "ADMIN" && setup.some((s) => !s.done) ? <SetupCard steps={setup} /> : null}

      {/* Comercial: lo primero que mira una agencia al llegar a la oficina. */}
      {SALES_ROLES.includes(session.role) ? (
      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/publicaciones">
          <Stat
            label="Publicaciones activas"
            value={listingStats.forSale + listingStats.forRent}
            hint={`${listingStats.forSale} en venta · ${listingStats.forRent} en alquiler` +
              (listingStats.expiringSoon > 0
                ? ` · ${listingStats.expiringSoon} autorizaciones por vencer`
                : "")}
            tone={listingStats.expiringSoon > 0 ? "warn" : undefined}
            icon={<Megaphone size={16} />}
          />
        </Link>
        <Link href="/prospectos">
          <Stat
            label="Prospectos abiertos"
            value={leads.open}
            hint={`${leads.newThisWeek} nuevos esta semana · ${leads.unattended} sin contactar`}
            tone={leads.unattended > 0 ? "warn" : undefined}
            icon={<Target size={16} />}
          />
        </Link>
        <Link href="/operaciones">
          <Stat
            label="Operaciones en curso"
            value={dealStats.activeReserved + dealStats.signedCount}
            hint={
              `${dealStats.activeReserved} reservas · ${dealStats.signedCount} boletos` +
              (feesInProgress ? ` · honorarios ${feesInProgress}` : "")
            }
            tone="accent"
            icon={<Handshake size={16} />}
          />
        </Link>
        <Link href="/agenda">
          <Stat
            label="Tu agenda de hoy"
            value={myPending.length}
            hint={
              agenda.overdue.length > 0
                ? `${agenda.overdue.length} vencidas · ${agenda.today.length} para hoy`
                : `${agenda.next7.length} en los proximos 7 dias`
            }
            tone={agenda.overdue.length > 0 ? "danger" : undefined}
            icon={<CalendarDays size={16} />}
          />
        </Link>
      </div>
      ) : null}

      {/* Lo que pide una accion, en un solo bloque y debajo de las cifras:
          tres cajas de colores apiladas arriba tapaban el tablero. Solo
          aparece si hay algo que hacer. */}
      {attention.length > 0 ? (
        <Card className="rise mb-6">
          <CardHeader title="Requiere atencion" />
          <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
            {attention.map((a) => (
              <li key={"key" in a ? a.key : a.href} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                <span className="flex items-center gap-3">
                  <Dot tone={a.tone} />
                  {a.text}
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <Link
                    href={a.href}
                    className="text-xs font-semibold underline-offset-4 hover:underline"
                    style={{ color: "var(--accent-text)" }}
                  >
                    {a.cta}
                  </Link>
                  {"dismissId" in a ? (
                    <form action={dismissNotificationAction}>
                      <input type="hidden" name="id" value={a.dismissId} />
                      <button
                        type="submit"
                        className="text-xs underline-offset-4 hover:underline"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Listo
                      </button>
                    </form>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {myPending.length > 0 ? (
        <Card className="mb-6">
          <CardHeader title="Pendientes de hoy" subtitle="Vencidas primero" />
          <CardBody className="space-y-2">
            {myPending.slice(0, 6).map((a) => (
              <Link
                key={a.id}
                href="/agenda"
                className="flex items-center justify-between gap-3 text-sm hover:underline"
              >
                <span className="flex items-center gap-2">
                  <Badge tone={a.dueAt < now ? "danger" : "info"}>
                    {ACTIVITY_KIND_LABELS[a.kind]}
                  </Badge>
                  {a.subject}
                  {a.leadName ? (
                    <span style={{ color: "var(--text-muted)" }}>· {a.leadName}</span>
                  ) : null}
                </span>
                <span className="tnum text-xs" style={{ color: "var(--text-muted)" }}>
                  {formatArgDateTime(a.dueAt)}
                </span>
              </Link>
            ))}
          </CardBody>
        </Card>
      ) : null}

      {finance ? (
        <>
      {/* Metricas de la administracion */}
      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Facturado del mes"
          value={money(data.mes.billedCents)}
          hint={`${data.mes.invoiceCount} cuotas emitidas`}
          icon={<Wallet size={16} />}
        />
        <Stat
          label="Cobrado del mes"
          value={money(data.mes.collectedCents)}
          hint={`${(data.mes.collectionRate * 100).toFixed(1)}% de cobrabilidad`}
          tone="ok"
          icon={<TrendingUp size={16} />}
        />
        <Stat
          label="Deuda vencida"
          value={money(data.morosidad.overdueCents)}
          hint={`${data.morosidad.tenantsInDebt} contratos · ${data.morosidad.overdueCount} cuotas`}
          tone={data.morosidad.overdueCents > 0 ? "danger" : "ok"}
          icon={<AlertTriangle size={16} />}
        />
        <Stat
          label="Honorarios del mes"
          value={money(data.honorarios.monthCents)}
          hint={`${money(data.honorarios.pendingSettlementCents)} sin rendir`}
          tone="accent"
          icon={<Building2 size={16} />}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Serie de facturacion */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Facturado contra cobrado"
            subtitle="Ultimos seis meses"
          />
          <CardBody>
            <BillingChart
              data={data.serie.map((s) => ({
                label: formatPeriodShort(s.period),
                billed: s.billedCents,
                collected: s.collectedCents,
              }))}
            />
          </CardBody>
        </Card>

        {/* Ocupacion */}
        <Card>
          <CardHeader title="Ocupacion" subtitle="Estado de las unidades" />
          <CardBody className="space-y-5">
            <div>
              <p className="tnum text-3xl font-semibold tracking-tight">
                {(data.cartera.occupancyRate * 100).toFixed(0)}%
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                {data.cartera.occupied} de {data.cartera.units} unidades
                ocupadas
              </p>
            </div>
            <Meter value={data.cartera.occupancyRate} tone="ok" />

            <dl className="grid grid-cols-2 gap-3 pt-1">
              <Metric label="Contratos vigentes" value={data.cartera.activeLeases} />
              <Metric label="Unidades libres" value={data.cartera.available} />
              <Metric
                label="Por vencer (90 d)"
                value={data.alertas.expiringLeases}
                tone={data.alertas.expiringLeases > 0 ? "warn" : undefined}
              />
              <Metric
                label="Mantenimiento"
                value={data.alertas.openMaintenance}
                tone={data.alertas.openMaintenance > 0 ? "warn" : undefined}
              />
            </dl>
          </CardBody>
        </Card>

        {/* Proximos ajustes */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Proximos ajustes"
            subtitle="Contratos que hay que actualizar"
            action={
              <Link
                href="/contratos"
                className="text-xs font-medium"
                style={{ color: "var(--accent-text)" }}
              >
                Ver contratos
              </Link>
            }
          />
          {data.proximosAjustes.length === 0 ? (
            <EmptyState
              title="No hay ajustes pendientes"
              description="Todos los contratos estan actualizados al dia de hoy."
              icon={<CalendarClock size={28} />}
            />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Contrato</Th>
                  <Th>Unidad</Th>
                  <Th>Indice</Th>
                  <Th align="right">Alquiler vigente</Th>
                  <Th align="right">Fecha</Th>
                </tr>
              </thead>
              <tbody>
                {data.proximosAjustes.map((a) => {
                  const days = daysBetween(now, a.date);
                  return (
                    <Tr key={a.leaseId}>
                      <Td>
                        <Link
                          href={`/contratos/${a.leaseId}`}
                          className="tnum font-medium hover:underline"
                        >
                          {a.leaseNumber}
                        </Link>
                      </Td>
                      <Td>
                        <span className="text-[13px]">
                          {a.propertyName}{" "}
                          <span style={{ color: "var(--text-muted)" }}>
                            {a.unitLabel}
                          </span>
                        </span>
                      </Td>
                      <Td>
                        <Badge tone="info">{a.indexKind}</Badge>
                      </Td>
                      <Td align="right">
                        <Money>{money(a.currentRentCents)}</Money>
                      </Td>
                      <Td align="right">
                        <Badge tone={days < 0 ? "danger" : days <= 7 ? "warn" : "neutral"}>
                          {days < 0
                            ? `hace ${Math.abs(days)} d`
                            : days === 0
                              ? "hoy"
                              : `en ${days} d`}
                        </Badge>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>

        {/* Mayores deudores */}
        <Card>
          <CardHeader
            title="Mayores deudores"
            subtitle="Por deuda vencida acumulada"
          />
          {data.mayoresDeudores.length === 0 ? (
            <EmptyState
              title="Sin morosidad"
              description="No hay cuotas vencidas impagas."
            />
          ) : (
            <ul>
              {data.mayoresDeudores.map((d, i) => {
                const daysLate = -daysBetween(now, d.oldestDueDate);
                return (
                  <li
                    key={d.leaseId}
                    className={i > 0 ? "border-t" : undefined}
                    style={{ borderColor: "var(--border)" }}
                  >
                    <Link
                      href={`/contratos/${d.leaseId}`}
                      className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-[var(--surface-2)]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium">
                          {d.tenantName}
                        </p>
                        <p
                          className="truncate text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {d.propertyName} {d.unitLabel} · {daysLate} dias
                        </p>
                      </div>
                      <Money tone="danger" className="text-sm font-medium">
                        {money(d.debtCents)}
                      </Money>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
        </>
      ) : null}
    </>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "warn" | "danger";
}) {
  return (
    <div>
      <dt className="text-xs" style={{ color: "var(--text-muted)" }}>
        {label}
      </dt>
      <dd
        className="tnum mt-0.5 text-lg font-semibold"
        style={
          tone
            ? { color: tone === "warn" ? "var(--warn)" : "var(--danger)" }
            : undefined
        }
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Primeros pasos de una cuenta nueva. Una inmobiliaria recien registrada ve
 * un tablero con todo en cero y no sabe por donde empezar; esto se lo dice y
 * desaparece solo cuando esta todo hecho.
 */
async function getSetupSteps(orgId: string) {
  const [org, contacts, properties, listings, leases] = await Promise.all([
    db.organization.findUnique({ where: { id: orgId }, select: { taxId: true, addressLine: true } }),
    db.contact.count({ where: { orgId } }),
    db.property.count({ where: { orgId } }),
    db.listing.count({ where: { orgId } }),
    db.lease.count({ where: { orgId } }),
  ]);
  return [
    { label: "Completar los datos de la inmobiliaria (CUIT y domicilio salen en los recibos)", href: "/configuracion", done: Boolean(org?.taxId && org.addressLine) },
    { label: "Cargar o importar tus contactos", href: "/importar", done: contacts > 0 },
    { label: "Cargar tu primer inmueble", href: "/inmuebles/nuevo", done: properties > 0 },
    { label: "Publicar un aviso (sale en tu sitio publico)", href: "/publicaciones/nueva", done: listings > 0 },
    { label: "Cargar un contrato de alquiler", href: "/contratos/nuevo", done: leases > 0 },
  ];
}

function SetupCard({ steps }: { steps: Awaited<ReturnType<typeof getSetupSteps>> }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <Card className="rise mb-6">
      <CardHeader title="Primeros pasos" subtitle={`${done} de ${steps.length} hechos`} />
      <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
        {steps.map((s) => (
          <li key={s.href} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
            <span className="flex items-center gap-3" style={{ color: s.done ? "var(--text-subtle)" : undefined }}>
              <Dot tone={s.done ? "ok" : "neutral"} />
              <span className={s.done ? "line-through" : undefined}>{s.label}</span>
            </span>
            {s.done ? null : (
              <Link
                href={s.href}
                className="shrink-0 text-xs font-semibold underline-offset-4 hover:underline"
                style={{ color: "var(--accent-text)" }}
              >
                Empezar
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
