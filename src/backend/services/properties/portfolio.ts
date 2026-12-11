import { db } from "@/backend/database/db";
import { startOfDayUTC, today } from "@/shared/utils/dates";
import { type Cents, sumBy } from "@/shared/utils/money";

/**
 * Consultas de cartera: inmuebles, unidades y contactos.
 *
 * Igual que `leases.ts`, esta capa solo lee. La regla del proyecto es que una
 * consulta de listado nunca dispara un calculo con efectos: si una pantalla
 * necesita un numero derivado, se calcula aca sobre lo leido, no llamando a un
 * motor que escribe.
 */

// ---------------------------------------------------------------------------
//  INMUEBLES
// ---------------------------------------------------------------------------

export interface PropertyListItem {
  id: string;
  name: string;
  kind: string;
  addressLine: string;
  addressNumber: string | null;
  neighborhood: string | null;
  city: string;
  hoaName: string | null;
  unitCount: number;
  occupiedCount: number;
  availableCount: number;
  occupancyRate: number;
  /** Alquiler mensual sumado de los contratos vigentes del inmueble. */
  monthlyRentCents: Cents;
  /** Propietarios distintos con titularidad sobre alguna unidad. */
  ownerNames: string[];
}

/** Unidades vigentes de un contrato: los estados que ocupan la unidad. */
const ACTIVE_LEASE_STATUSES = ["ACTIVE", "ENDING"] as const;

export async function listProperties(
  orgId: string,
  search?: string,
): Promise<PropertyListItem[]> {
  const where: Record<string, unknown> = { orgId };

  if (search?.trim()) {
    const q = search.trim();
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { addressLine: { contains: q, mode: "insensitive" } },
      { neighborhood: { contains: q, mode: "insensitive" } },
      { city: { contains: q, mode: "insensitive" } },
    ];
  }

  const properties = await db.property.findMany({
    where,
    select: {
      id: true,
      name: true,
      kind: true,
      addressLine: true,
      addressNumber: true,
      neighborhood: true,
      city: true,
      hoaName: true,
      units: {
        select: {
          status: true,
          ownerships: {
            where: { OR: [{ endDate: null }, { endDate: { gt: today() } }] },
            select: { owner: { select: { displayName: true } } },
          },
          leases: {
            where: { status: { in: [...ACTIVE_LEASE_STATUSES] } },
            select: { currentRentCents: true },
          },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  return properties.map((p) => {
    const occupied = p.units.filter((u) => u.status === "OCCUPIED").length;
    const owners = new Set<string>();
    for (const unit of p.units) {
      for (const o of unit.ownerships) owners.add(o.owner.displayName);
    }

    return {
      id: p.id,
      name: p.name,
      kind: p.kind,
      addressLine: p.addressLine,
      addressNumber: p.addressNumber,
      neighborhood: p.neighborhood,
      city: p.city,
      hoaName: p.hoaName,
      unitCount: p.units.length,
      occupiedCount: occupied,
      availableCount: p.units.filter((u) => u.status === "AVAILABLE").length,
      occupancyRate: p.units.length > 0 ? occupied / p.units.length : 0,
      monthlyRentCents: sumBy(p.units, (u) =>
        sumBy(u.leases, (l) => Number(l.currentRentCents)),
      ),
      ownerNames: [...owners].sort(),
    };
  });
}

/** Ficha de un inmueble con el detalle de cada unidad. */
export async function getProperty(orgId: string, propertyId: string) {
  const now = today();

  return db.property.findFirst({
    where: { id: propertyId, orgId },
    include: {
      units: {
        orderBy: { label: "asc" },
        include: {
          ownerships: {
            where: { OR: [{ endDate: null }, { endDate: { gt: now } }] },
            include: { owner: { select: { id: true, displayName: true } } },
          },
          leases: {
            where: { status: { in: [...ACTIVE_LEASE_STATUSES] } },
            orderBy: { startDate: "desc" },
            take: 1,
            include: {
              parties: {
                where: { role: "TENANT" },
                orderBy: { isPrimary: "desc" },
                take: 1,
                include: { contact: { select: { id: true, displayName: true } } },
              },
              invoices: {
                where: { status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] } },
                select: { totalCents: true, paidCents: true, dueDate: true },
              },
            },
          },
        },
      },
      maintenance: {
        where: { status: { in: ["OPEN", "ASSIGNED", "IN_PROGRESS"] } },
        orderBy: { openedAt: "desc" },
        select: {
          id: true,
          number: true,
          title: true,
          priority: true,
          status: true,
          openedAt: true,
          unit: { select: { label: true } },
        },
      },
    },
  });
}

/** Saldo pendiente de un contrato a partir de sus cuotas abiertas. */
export function balanceOf(
  invoices: { totalCents: bigint; paidCents: bigint; dueDate: Date }[],
): { balanceCents: Cents; overdueCents: Cents } {
  const now = today();
  let balanceCents = 0;
  let overdueCents = 0;

  for (const i of invoices) {
    const debt = Math.max(Number(i.totalCents) - Number(i.paidCents), 0);
    balanceCents += debt;
    if (startOfDayUTC(i.dueDate) < now) overdueCents += debt;
  }

  return { balanceCents, overdueCents };
}

// ---------------------------------------------------------------------------
//  CONTACTOS
// ---------------------------------------------------------------------------

export interface ContactListItem {
  id: string;
  displayName: string;
  kind: string;
  docType: string | null;
  docNumber: string | null;
  email: string | null;
  phone: string | null;
  roles: { owner: boolean; tenant: boolean; guarantor: boolean; vendor: boolean };
  /** Unidades de las que es titular. */
  ownedUnits: number;
  /** Contratos vigentes en los que es inquilino. */
  activeLeases: number;
  /** Alquiler mensual que genera (si es propietario) o paga (si es inquilino). */
  monthlyCents: Cents;
}

export type ContactRoleFilter =
  | "todos"
  | "propietarios"
  | "inquilinos"
  | "garantes"
  | "proveedores";

export async function listContacts(
  orgId: string,
  role: ContactRoleFilter = "todos",
  search?: string,
): Promise<ContactListItem[]> {
  const now = today();
  const where: Record<string, unknown> = { orgId };

  if (role === "propietarios") where.isOwner = true;
  else if (role === "inquilinos") where.isTenant = true;
  else if (role === "garantes") where.isGuarantor = true;
  else if (role === "proveedores") where.isVendor = true;

  if (search?.trim()) {
    const q = search.trim();
    where.OR = [
      { displayName: { contains: q, mode: "insensitive" } },
      { docNumber: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { phone: { contains: q, mode: "insensitive" } },
    ];
  }

  const contacts = await db.contact.findMany({
    where,
    select: {
      id: true,
      displayName: true,
      kind: true,
      docType: true,
      docNumber: true,
      email: true,
      phone: true,
      isOwner: true,
      isTenant: true,
      isGuarantor: true,
      isVendor: true,
      ownerships: {
        where: { OR: [{ endDate: null }, { endDate: { gt: now } }] },
        select: {
          share: true,
          unit: {
            select: {
              leases: {
                where: { status: { in: [...ACTIVE_LEASE_STATUSES] } },
                select: { currentRentCents: true },
              },
            },
          },
        },
      },
      leaseParties: {
        where: {
          role: "TENANT",
          lease: { status: { in: [...ACTIVE_LEASE_STATUSES] } },
        },
        select: { lease: { select: { currentRentCents: true } } },
      },
    },
    orderBy: { displayName: "asc" },
  });

  return contacts.map((c): ContactListItem => {
    // Para un propietario, lo que le genera la cartera es su fraccion del
    // alquiler de cada unidad de la que es titular.
    const ownerMonthly = sumBy(c.ownerships, (o) =>
      Math.round(
        sumBy(o.unit.leases, (l) => Number(l.currentRentCents)) * o.share,
      ),
    );
    const tenantMonthly = sumBy(c.leaseParties, (p) =>
      Number(p.lease.currentRentCents),
    );

    return {
      id: c.id,
      displayName: c.displayName,
      kind: c.kind,
      docType: c.docType,
      docNumber: c.docNumber,
      email: c.email,
      phone: c.phone,
      roles: {
        owner: c.isOwner,
        tenant: c.isTenant,
        guarantor: c.isGuarantor,
        vendor: c.isVendor,
      },
      ownedUnits: c.ownerships.length,
      activeLeases: c.leaseParties.length,
      monthlyCents: c.isOwner ? ownerMonthly : tenantMonthly,
    };
  });
}

/** Ficha de un contacto con todo lo que lo vincula a la cartera. */
export async function getContact(orgId: string, contactId: string) {
  const now = today();

  return db.contact.findFirst({
    where: { id: contactId, orgId },
    include: {
      // Usuario de portal, si tiene. Alcanza con esto para mostrar el bloque
      // de acceso en la ficha sin traer el hash de la contrasena.
      user: {
        select: {
          id: true,
          email: true,
          role: true,
          isActive: true,
          lastLoginAt: true,
        },
      },
      ownerships: {
        where: { OR: [{ endDate: null }, { endDate: { gt: now } }] },
        include: {
          unit: {
            include: {
              property: { select: { id: true, name: true, neighborhood: true } },
              leases: {
                where: { status: { in: [...ACTIVE_LEASE_STATUSES] } },
                orderBy: { startDate: "desc" },
                take: 1,
                select: {
                  id: true,
                  number: true,
                  currentRentCents: true,
                  endDate: true,
                },
              },
            },
          },
        },
      },
      leaseParties: {
        include: {
          lease: {
            include: {
              unit: {
                include: {
                  property: { select: { name: true, neighborhood: true } },
                },
              },
              invoices: {
                where: { status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] } },
                select: { totalCents: true, paidCents: true, dueDate: true },
              },
            },
          },
        },
      },
      settlements: {
        orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
        take: 12,
        select: {
          id: true,
          number: true,
          periodYear: true,
          periodMonth: true,
          grossCents: true,
          commissionCents: true,
          netCents: true,
          status: true,
          issueDate: true,
        },
      },
      payments: {
        where: { status: { not: "VOID" } },
        orderBy: { paymentDate: "desc" },
        take: 10,
        select: {
          id: true,
          receiptNumber: true,
          paymentDate: true,
          amountCents: true,
          method: true,
        },
      },
    },
  });
}

/** Totales para las tarjetas del listado de contactos. */
export async function getContactTotals(orgId: string) {
  const [owners, tenants, guarantors, vendors] = await Promise.all([
    db.contact.count({ where: { orgId, isOwner: true } }),
    db.contact.count({ where: { orgId, isTenant: true } }),
    db.contact.count({ where: { orgId, isGuarantor: true } }),
    db.contact.count({ where: { orgId, isVendor: true } }),
  ]);

  return { owners, tenants, guarantors, vendors };
}
