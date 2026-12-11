import { db } from "@/backend/database/db";
import { type Cents, sumBy } from "@/shared/utils/money";
import { today } from "@/shared/utils/dates";

/**
 * INQUILINOS
 *
 * El resto del sistema piensa en contratos: un contrato ata una unidad con una
 * persona. Pero la inmobiliaria piensa en inquilinos ("quien vive en el 3 B",
 * "el del 2 A debe dos meses"), asi que esta capa da vuelta la consulta y mira
 * la cartera desde la persona.
 *
 * El piso y el departamento viven separados en la unidad (`Unit.floor` y
 * `Unit.number`) y juntos arman su nombre (`Unit.label`), que es lo que se
 * muestra en el resto de las pantallas.
 */

/** "3" + "B" -> "3 B". Una casa o un lote no tienen piso y quedan con su nombre. */
export function composeUnitLabel(floor: string | null, number: string | null): string {
  const f = floor?.trim() ?? "";
  const n = number?.trim() ?? "";
  if (f && n) return `${f} ${n}`;
  return f || n;
}

/** Ordena pisos como los lee una persona: subsuelo, PB, 1, 2, 10. */
export function compareFloors(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const rank = (v: string) => {
    const t = v.trim().toUpperCase();
    if (t.startsWith("SS") || t.startsWith("SUBSUELO")) return -2;
    if (t === "PB" || t === "PLANTA BAJA") return -1;
    const digits = t.replace(/\D/g, "");
    return digits ? Number(digits) : 9999;
  };
  const diff = rank(a) - rank(b);
  return diff !== 0 ? diff : a.localeCompare(b, "es");
}

export interface UnitChoice {
  id: string;
  label: string;
  floor: string | null;
  number: string | null;
  kind: string;
  status: string;
  /** Tiene un contrato vigente: no se le puede asignar otro inquilino. */
  occupied: boolean;
  tenantName: string | null;
}

export interface PropertyChoice {
  id: string;
  name: string;
  addressLine: string | null;
  neighborhood: string | null;
  floors: { floor: string | null; units: UnitChoice[] }[];
}

/**
 * Edificios con sus pisos y departamentos, para elegir en cascada.
 *
 * Trae tambien quien vive en cada unidad ocupada: al asignar un departamento,
 * ver que ya esta alquilado evita el error antes de que el formulario lo
 * rechace.
 */
export async function getUnitTree(orgId: string): Promise<PropertyChoice[]> {
  const properties = await db.property.findMany({
    where: { orgId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      addressLine: true,
      neighborhood: true,
      units: {
        where: { status: { not: "INACTIVE" } },
        select: {
          id: true,
          label: true,
          floor: true,
          number: true,
          kind: true,
          status: true,
          leases: {
            where: { status: { in: ["DRAFT", "ACTIVE", "ENDING"] } },
            select: {
              parties: {
                where: { role: "TENANT" },
                orderBy: { isPrimary: "desc" },
                take: 1,
                select: { contact: { select: { displayName: true } } },
              },
            },
          },
        },
      },
    },
  });

  return properties.map((p) => {
    const units: UnitChoice[] = p.units.map((u) => ({
      id: u.id,
      label: u.label,
      floor: u.floor,
      number: u.number,
      kind: u.kind,
      status: u.status,
      occupied: u.leases.length > 0,
      tenantName: u.leases[0]?.parties[0]?.contact.displayName ?? null,
    }));

    const byFloor = new Map<string, UnitChoice[]>();
    for (const u of units) {
      const key = u.floor ?? "";
      const list = byFloor.get(key) ?? [];
      list.push(u);
      byFloor.set(key, list);
    }

    return {
      id: p.id,
      name: p.name,
      addressLine: p.addressLine,
      neighborhood: p.neighborhood,
      floors: [...byFloor.entries()]
        .map(([floor, list]) => ({
          floor: floor || null,
          units: list.sort((a, b) =>
            (a.number ?? a.label).localeCompare(b.number ?? b.label, "es"),
          ),
        }))
        .sort((a, b) => compareFloors(a.floor, b.floor)),
    };
  });
}

export interface TenantListItem {
  contactId: string;
  displayName: string;
  docNumber: string | null;
  phone: string | null;
  email: string | null;
  /** Donde vive hoy. Null si todavia no tiene contrato. */
  home: {
    propertyName: string;
    floor: string | null;
    number: string | null;
    unitLabel: string;
    leaseId: string;
    leaseNumber: string;
    leaseStatus: string;
    endDate: Date;
  } | null;
  /** Saldo impago del contrato. */
  balanceCents: Cents;
  overdueCents: Cents;
  /** Acceso al portal: si tiene usuario, si tiene PIN y si esta activo. */
  access: { hasUser: boolean; hasPin: boolean; isActive: boolean; lastLoginAt: Date | null };
}

export interface TenantFilters {
  /** Nombre, documento, telefono o nombre de la unidad. */
  search?: string;
  /** todos | con-contrato | sin-contrato | con-deuda | sin-acceso */
  focus?: string;
}

/**
 * Inquilinos de la cartera con su departamento, su saldo y su acceso.
 *
 * Una sola agregacion de cuotas para toda la cartera y el cruce en memoria, el
 * mismo criterio que usa `listLeases`: con 400 inquilinos la diferencia entre
 * las dos formas es de tres consultas contra mil doscientas.
 */
export async function listTenants(
  orgId: string,
  filters: TenantFilters = {},
): Promise<TenantListItem[]> {
  const now = today();

  const [contacts, invoices] = await Promise.all([
    db.contact.findMany({
      where: { orgId, isTenant: true },
      orderBy: { displayName: "asc" },
      select: {
        id: true,
        displayName: true,
        docNumber: true,
        phone: true,
        email: true,
        user: { select: { isActive: true, pinHash: true, lastLoginAt: true } },
        leaseParties: {
          where: { role: "TENANT" },
          select: {
            lease: {
              select: {
                id: true,
                number: true,
                status: true,
                endDate: true,
                unit: {
                  select: {
                    label: true,
                    floor: true,
                    number: true,
                    property: { select: { name: true } },
                  },
                },
              },
            },
          },
        },
      },
    }),
    db.invoice.findMany({
      where: { orgId, status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] } },
      select: { leaseId: true, totalCents: true, paidCents: true, dueDate: true },
    }),
  ]);

  const debt = new Map<string, { balance: number; overdue: number }>();
  for (const inv of invoices) {
    const pending = Number(inv.totalCents) - Number(inv.paidCents);
    if (pending <= 0) continue;
    const row = debt.get(inv.leaseId) ?? { balance: 0, overdue: 0 };
    row.balance += pending;
    if (inv.dueDate < now) row.overdue += pending;
    debt.set(inv.leaseId, row);
  }

  const items: TenantListItem[] = contacts.map((c) => {
    // El contrato que cuenta es el vigente; si no hay, el ultimo que termino.
    const leases = c.leaseParties.map((p) => p.lease);
    const live = leases.find((l) => ["DRAFT", "ACTIVE", "ENDING"].includes(l.status));
    const lease =
      live ?? [...leases].sort((a, b) => b.endDate.getTime() - a.endDate.getTime())[0];
    const money = lease ? debt.get(lease.id) : undefined;

    return {
      contactId: c.id,
      displayName: c.displayName,
      docNumber: c.docNumber,
      phone: c.phone,
      email: c.email,
      home: lease
        ? {
            propertyName: lease.unit.property.name,
            floor: lease.unit.floor,
            number: lease.unit.number,
            unitLabel: lease.unit.label,
            leaseId: lease.id,
            leaseNumber: lease.number,
            leaseStatus: lease.status,
            endDate: lease.endDate,
          }
        : null,
      balanceCents: money?.balance ?? 0,
      overdueCents: money?.overdue ?? 0,
      access: {
        hasUser: c.user !== null,
        hasPin: Boolean(c.user?.pinHash),
        isActive: c.user?.isActive ?? false,
        lastLoginAt: c.user?.lastLoginAt ?? null,
      },
    };
  });

  const search = filters.search?.trim().toLowerCase();
  const focus = filters.focus ?? "todos";

  return items.filter((t) => {
    if (focus === "con-contrato" && !t.home) return false;
    if (focus === "sin-contrato" && t.home) return false;
    if (focus === "con-deuda" && t.overdueCents <= 0) return false;
    if (focus === "sin-acceso" && t.access.hasUser) return false;
    if (!search) return true;

    const haystack = [
      t.displayName,
      t.docNumber ?? "",
      t.phone ?? "",
      t.email ?? "",
      t.home ? `${t.home.propertyName} ${t.home.unitLabel}` : "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(search);
  });
}

/** Totales del encabezado de la pantalla. */
export function tenantTotals(items: TenantListItem[]) {
  return {
    total: items.length,
    withLease: items.filter((t) => t.home !== null).length,
    withoutLease: items.filter((t) => t.home === null).length,
    inDebt: items.filter((t) => t.overdueCents > 0).length,
    overdueCents: sumBy(items, (t) => t.overdueCents),
    withoutAccess: items.filter((t) => !t.access.hasUser).length,
  };
}
