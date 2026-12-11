import type { Metadata } from "next";
import Link from "next/link";
import { Trophy, UserPlus } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { getTeamPerformance, type MemberPerformance } from "@/backend/services/organization/team";
import { formatMoney } from "@/shared/utils/money";
import { addPeriods, civilDate, currentPeriod, formatDateLong, periodStart, today, type Period } from "@/shared/utils/dates";
import { STAFF_ROLES, USER_ROLE_LABELS, type UserRole } from "@/shared/domain/enums";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  Tr,
  cn,
} from "@/frontend/components/ui";
import {
  MemberActiveToggle,
  MemberProfileEdit,
  MemberResetPassword,
  MemberRoleSelect,
  NewMemberForm,
} from "./member-controls";

export const metadata: Metadata = { title: "Equipo" };

// --- Periodo ---------------------------------------------------------------

const PERIODOS = ["mes", "trimestre", "anio"] as const;
type Periodo = (typeof PERIODOS)[number];

const PERIODO_LABELS: Record<Periodo, string> = {
  mes: "Este mes",
  trimestre: "Este trimestre",
  anio: "Este anio",
};

function isPeriodo(value: string | undefined): value is Periodo {
  return !!value && (PERIODOS as readonly string[]).includes(value);
}

/** Rango [from, to) del periodo elegido, en fechas civiles UTC. */
function rangeFor(periodo: Periodo): { from: Date; to: Date } {
  if (periodo === "anio") {
    const year = today().getUTCFullYear();
    return { from: civilDate(year, 1, 1), to: civilDate(year + 1, 1, 1) };
  }
  if (periodo === "trimestre") {
    const p = currentPeriod();
    const start: Period = { year: p.year, month: Math.floor((p.month - 1) / 3) * 3 + 1 };
    return { from: periodStart(start), to: periodStart(addPeriods(start, 3)) };
  }
  const p = currentPeriod();
  return { from: periodStart(p), to: periodStart(addPeriods(p, 1)) };
}

// --- Importes multi-moneda --------------------------------------------------

type ByCurrency = Record<string, number>;

function mergeCurrency(maps: ByCurrency[]): ByCurrency {
  const out: ByCurrency = {};
  for (const m of maps) {
    for (const [currency, cents] of Object.entries(m)) {
      out[currency] = (out[currency] ?? 0) + cents;
    }
  }
  return out;
}

function CurrencyAmounts({ amounts }: { amounts: ByCurrency }) {
  const entries = Object.entries(amounts).filter(([, cents]) => cents !== 0);
  if (entries.length === 0) {
    return <span style={{ color: "var(--text-subtle)" }}>-</span>;
  }
  return (
    <>
      {entries.map(([currency, cents], i) => (
        <span key={currency} className="tnum">
          {i > 0 ? " + " : ""}
          {formatMoney(cents, { currency, hideDecimals: true })}
        </span>
      ))}
    </>
  );
}

export default async function EquipoPage({ searchParams }: PageProps<"/equipo">) {
  const session = await requireStaff();
  const canManage = session.role === "ADMIN" || session.role === "MANAGER";
  const canGrantAdmin = session.role === "ADMIN";

  const sp = await searchParams;
  const periodoParam = typeof sp.periodo === "string" ? sp.periodo : undefined;
  const periodo: Periodo = isPeriodo(periodoParam) ? periodoParam : "mes";
  const { from, to } = rangeFor(periodo);

  const [performance, staffUsers] = await Promise.all([
    getTeamPerformance(session.orgId, from, to),
    db.user.findMany({
      where: { orgId: session.orgId, role: { in: STAFF_ROLES as string[] } },
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
      },
    }),
  ]);

  // Desempate del ranking sumando monedas distintas: solo para ordenar, nunca
  // se muestra. Si hace falta mas precision, comparar por la moneda principal
  // de la org en vez de sumarlas.
  const roughTotal = (m: ByCurrency) => Object.values(m).reduce((a, b) => a + b, 0);
  const ranked = [...performance].sort(
    (a, b) =>
      b.dealsClosed - a.dealsClosed ||
      roughTotal(b.feesClosedByCurrency) - roughTotal(a.feesClosedByCurrency),
  );
  const topPerformerId = ranked[0]?.dealsClosed ? ranked[0].userId : null;

  const dealsClosedTotal = performance.reduce((acc, m) => acc + m.dealsClosed, 0);
  const feesClosedTotal = mergeCurrency(performance.map((m) => m.feesClosedByCurrency));
  const commissionEarnedTotal = mergeCurrency(performance.map((m) => m.commissionEarnedByCurrency));
  const commissionPendingTotal = mergeCurrency(performance.map((m) => m.commissionPendingByCurrency));

  return (
    <>
      <PageHeader
        title="Equipo"
        subtitle="Ranking de captadores y closers, comisiones y alta de vendedores"
      />

      <div className="mb-6 flex flex-wrap gap-1.5">
        {PERIODOS.map((p) => {
          const active = p === periodo;
          return (
            <Link
              key={p}
              href={p === "mes" ? "/equipo" : `/equipo?periodo=${p}`}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                !active && "hover:bg-[var(--surface-2)]",
              )}
              style={
                active
                  ? { background: "var(--accent-soft)", color: "var(--accent-text)" }
                  : { color: "var(--text-muted)" }
              }
            >
              {PERIODO_LABELS[p]}
            </Link>
          );
        })}
      </div>

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Operaciones cerradas" value={dealsClosedTotal} tone="accent" />
        <Stat label="Honorarios cerrados" value={<CurrencyAmounts amounts={feesClosedTotal} />} />
        <Stat label="Comision ganada" value={<CurrencyAmounts amounts={commissionEarnedTotal} />} />
        <Stat label="Comision pendiente de pago" value={<CurrencyAmounts amounts={commissionPendingTotal} />} />
      </div>

      <Card className="mb-6">
        <CardHeader
          title="Ranking"
          subtitle={`${PERIODO_LABELS[periodo]} · ordenado por operaciones cerradas`}
        />
        <CardBody className="p-0">
          {ranked.length === 0 ? (
            <EmptyState
              title="Todavia no hay actividad"
              description="Cuando el equipo tenga prospectos, visitas u operaciones en el periodo, van a aparecer aca."
            />
          ) : (
            <Table>
              <thead>
                <Tr>
                  <Th>Vendedor</Th>
                  <Th align="right">Prospectos</Th>
                  <Th align="right">Visitas</Th>
                  <Th align="right">Pasados a cierre</Th>
                  <Th align="right">Operaciones</Th>
                  <Th align="right">Captaciones</Th>
                  <Th align="right">Honorarios cerrados</Th>
                  <Th align="right">Comision ganada</Th>
                  <Th align="right">Comision pendiente</Th>
                </Tr>
              </thead>
              <tbody>
                {ranked.map((m) => (
                  <RankingRow key={m.userId} member={m} isTop={m.userId === topPerformerId} />
                ))}
              </tbody>
            </Table>
          )}
        </CardBody>
      </Card>

      <Card className="mb-6">
        <CardHeader title="Miembros" subtitle="Todo el staff con acceso al sistema" />
        <CardBody className="p-0">
          <Table>
            <thead>
              <Tr>
                <Th>Nombre</Th>
                <Th>Contacto</Th>
                <Th>Rol</Th>
                <Th>Estado</Th>
                <Th>Ultimo ingreso</Th>
                {canManage ? <Th>Acciones</Th> : null}
              </Tr>
            </thead>
            <tbody>
              {staffUsers.map((u) => {
                const isSelf = u.id === session.userId;
                // Un MANAGER no administra a un ADMIN, y nadie se administra a
                // si mismo (evita autobloqueos: desactivarse o sacarse un rol).
                const canEditRow = canManage && !isSelf && !(session.role === "MANAGER" && u.role === "ADMIN");
                // Nombre y email SI se corrigen en la propia cuenta: arreglarse
                // el apellido no es un privilegio, y si no, un gerente queda con
                // su nombre mal escrito para siempre.
                const canEditProfile = canManage && !(session.role === "MANAGER" && u.role === "ADMIN");
                return (
                  <Tr key={u.id}>
                    <Td className="font-medium">{u.fullName}</Td>
                    <Td>
                      <div>{u.email}</div>
                      {u.phone ? (
                        <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {u.phone}
                        </div>
                      ) : null}
                    </Td>
                    <Td>
                      <Badge tone="neutral">{USER_ROLE_LABELS[u.role as UserRole] ?? u.role}</Badge>
                    </Td>
                    <Td>
                      <Badge tone={u.isActive ? "ok" : "neutral"}>
                        {u.isActive ? "Activo" : "Desactivado"}
                      </Badge>
                    </Td>
                    <Td>
                      <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {u.lastLoginAt ? formatDateLong(u.lastLoginAt) : "nunca"}
                      </span>
                    </Td>
                    {canManage ? (
                      <Td>
                        {canEditRow || canEditProfile ? (
                          <div className="flex flex-col items-start gap-1.5">
                            {canEditRow ? (
                              <MemberRoleSelect
                                userId={u.id}
                                role={u.role as UserRole}
                                canGrantAdmin={canGrantAdmin}
                              />
                            ) : null}
                            <div className="flex flex-wrap items-start gap-1.5">
                              {canEditProfile ? (
                                <MemberProfileEdit
                                  userId={u.id}
                                  fullName={u.fullName}
                                  email={u.email}
                                />
                              ) : null}
                              {canEditRow ? (
                                <>
                                  <MemberResetPassword userId={u.id} />
                                  <MemberActiveToggle userId={u.id} isActive={u.isActive} />
                                </>
                              ) : null}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                            -
                          </span>
                        )}
                      </Td>
                    ) : null}
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </CardBody>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader
            title="Sumar al equipo"
            subtitle="Crea el acceso y muestra una contrasena temporal"
            action={<UserPlus size={18} style={{ color: "var(--text-subtle)" }} />}
          />
          <CardBody>
            <NewMemberForm canGrantAdmin={canGrantAdmin} />
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}

function RankingRow({ member, isTop }: { member: MemberPerformance; isTop: boolean }) {
  const conversion =
    member.leadsAssigned > 0 ? Math.round((member.leadsWon / member.leadsAssigned) * 100) : null;

  return (
    <Tr>
      <Td>
        <div className="flex items-center gap-2">
          {isTop ? <Trophy size={14} style={{ color: "var(--warn)" }} /> : null}
          <div>
            <div className="font-medium">{member.fullName}</div>
            <Badge tone="neutral">{USER_ROLE_LABELS[member.role as UserRole] ?? member.role}</Badge>
          </div>
        </div>
      </Td>
      <Td align="right">
        {member.leadsWon} / {member.leadsAssigned}
        {conversion !== null ? (
          <span className="ml-1 text-xs" style={{ color: "var(--text-muted)" }}>
            ({conversion}%)
          </span>
        ) : null}
      </Td>
      <Td align="right">{member.visitsDone}</Td>
      <Td align="right">{member.handoffs}</Td>
      <Td align="right">
        {member.dealsOpened} / {member.dealsClosed}
      </Td>
      <Td align="right">{member.captures}</Td>
      <Td align="right">
        <Money>
          <CurrencyAmounts amounts={member.feesClosedByCurrency} />
        </Money>
      </Td>
      <Td align="right">
        <Money tone="ok">
          <CurrencyAmounts amounts={member.commissionEarnedByCurrency} />
        </Money>
      </Td>
      <Td align="right">
        <Money tone={Object.keys(member.commissionPendingByCurrency).length > 0 ? "warn" : undefined}>
          <CurrencyAmounts amounts={member.commissionPendingByCurrency} />
        </Money>
      </Td>
    </Tr>
  );
}
