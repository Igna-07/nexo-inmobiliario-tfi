import { db } from "@/backend/database/db";
import { today } from "@/shared/utils/dates";
import { type Cents, sumBy } from "@/shared/utils/money";
import { nextNumber } from "@/backend/services/organization/numbering";
import type {
  CostResponsibility,
  MaintenancePriority,
  MaintenanceStatus,
  WorkOrderStatus,
} from "@/shared/domain/enums";

/**
 * MANTENIMIENTO
 *
 * Un reclamo (`MaintenanceRequest`) es lo que reporta el inquilino: "pierde
 * agua en la cocina". Una orden de trabajo (`WorkOrder`) es lo que se le
 * encarga a un proveedor, con su costo. Un reclamo puede necesitar varias
 * ordenes (el plomero y despues el pintor) y por eso son entidades separadas.
 *
 * La pieza que conecta esto con la plata es `chargeToOwner`: si la reparacion
 * corre por cuenta del propietario, su costo se le descuenta en la liquidacion
 * del mes. Ver `findDeductibleWorkOrders`.
 */

export interface RequestListItem {
  id: string;
  number: string;
  title: string;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  costResponsibility: CostResponsibility;
  openedAt: Date;
  resolvedAt: Date | null;
  propertyName: string | null;
  unitLabel: string | null;
  reporterName: string | null;
  workOrderCount: number;
  /** Costo real acumulado de las ordenes cerradas. */
  costCents: Cents;
  /** Dias que lleva abierto. Null si ya se resolvio. */
  ageDays: number | null;
}

export interface MaintenanceFilters {
  status?: string;
  priority?: string;
  search?: string;
}

/** Estados que cuentan como "todavia hay algo que hacer". */
export const OPEN_STATUSES = [
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
  "ON_HOLD",
] as const;

/** Un reclamo se corrige mientras siga abierto; cerrado es historia. */
export function canEditRequest(status: string): boolean {
  return (OPEN_STATUSES as readonly string[]).includes(status);
}

/**
 * Por que un reclamo no siempre se puede corregir.
 *
 * Dos reglas, y las dos son de plata o de historia:
 *   - cerrado o cancelado no se edita: lo que se rindio al propietario quedo
 *     atado a ese reclamo tal como estaba. Se reabre cambiandole el estado.
 *   - no se cambia de unidad si alguna de sus ordenes ya se desconto en una
 *     liquidacion vigente: mover el reclamo moveria un gasto YA rendido a otra
 *     propiedad, y el propietario anterior se queda con un descuento que no
 *     corresponde a nada. Mismo criterio que `updateWorkOrderAction`.
 *
 * Devuelve el motivo del rechazo, o null si el cambio se puede guardar.
 */
export function requestEditBlock(params: {
  status: string;
  /** El formulario apunta a otra unidad que la actual. */
  changingUnit: boolean;
  /** Ordenes del reclamo ya incluidas en una liquidacion no anulada. */
  settledOrderCount: number;
}): string | null {
  if (!canEditRequest(params.status)) {
    return (
      "Este reclamo ya esta cerrado: para corregirlo volvelo a un estado " +
      "abierto desde el panel de estado."
    );
  }
  if (params.changingUnit && params.settledOrderCount > 0) {
    return (
      "Una orden de este reclamo ya fue descontada en una liquidacion al " +
      "propietario. Cambiarlo de unidad moveria plata ya rendida: hay que " +
      "anular esa liquidacion primero."
    );
  }
  return null;
}

export async function listRequests(
  orgId: string,
  filters: MaintenanceFilters = {},
): Promise<RequestListItem[]> {
  const where: Record<string, unknown> = { orgId };

  if (filters.status === "abiertos") {
    where.status = { in: [...OPEN_STATUSES] };
  } else if (filters.status === "resueltos") {
    where.status = { in: ["RESOLVED", "CLOSED"] };
  } else if (filters.status && filters.status !== "todos") {
    where.status = filters.status;
  }

  if (filters.priority && filters.priority !== "todas") {
    where.priority = filters.priority;
  }

  if (filters.search?.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { title: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
      { unit: { label: { contains: q, mode: "insensitive" } } },
      { property: { name: { contains: q, mode: "insensitive" } } },
    ];
  }

  const requests = await db.maintenanceRequest.findMany({
    where,
    select: {
      id: true,
      number: true,
      title: true,
      priority: true,
      status: true,
      costResponsibility: true,
      openedAt: true,
      resolvedAt: true,
      reporterContactId: true,
      property: { select: { name: true } },
      unit: { select: { label: true } },
      workOrders: {
        select: { actualCents: true, quotedCents: true, status: true },
      },
    },
    // Urgencias primero, y dentro de cada prioridad las mas viejas arriba: un
    // reclamo que lleva tres semanas abierto importa mas que uno de hoy.
    orderBy: [{ status: "asc" }, { openedAt: "asc" }],
  });

  // Se usa el reloj real y no `today()` (medianoche UTC): un reclamo abierto
  // hoy a las 16:00 comparado contra la medianoche de hoy da MENOS un dia. La
  // antiguedad es tiempo transcurrido, no una diferencia de fechas civiles.
  const nowMs = Date.now();

  // Los nombres de quienes reportaron se traen de una sola vez.
  const reporterIds = [
    ...new Set(requests.map((r) => r.reporterContactId).filter(Boolean)),
  ] as string[];

  const reporters = reporterIds.length
    ? await db.contact.findMany({
        where: { id: { in: reporterIds } },
        select: { id: true, displayName: true },
      })
    : [];
  const reporterName = new Map(reporters.map((c) => [c.id, c.displayName]));

  const items = requests.map((r): RequestListItem => {
    const isOpen = (OPEN_STATUSES as readonly string[]).includes(r.status);

    return {
      id: r.id,
      number: r.number,
      title: r.title,
      priority: r.priority as MaintenancePriority,
      status: r.status as MaintenanceStatus,
      costResponsibility: r.costResponsibility as CostResponsibility,
      openedAt: r.openedAt,
      resolvedAt: r.resolvedAt,
      propertyName: r.property?.name ?? null,
      unitLabel: r.unit?.label ?? null,
      reporterName: r.reporterContactId
        ? (reporterName.get(r.reporterContactId) ?? null)
        : null,
      workOrderCount: r.workOrders.length,
      costCents: sumBy(r.workOrders, (w) =>
        Number(w.actualCents ?? w.quotedCents ?? BigInt(0)),
      ),
      ageDays: isOpen
        ? Math.max(
            0,
            Math.floor((nowMs - r.openedAt.getTime()) / 86_400_000),
          )
        : null,
    };
  });

  // Se reordena en memoria por urgencia real: EMERGENCY primero.
  const PRIORITY_RANK: Record<string, number> = {
    EMERGENCY: 0,
    HIGH: 1,
    MEDIUM: 2,
    LOW: 3,
  };

  return items.sort((a, b) => {
    const aOpen = a.ageDays !== null ? 0 : 1;
    const bOpen = b.ageDays !== null ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;

    const rank =
      (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
    if (rank !== 0) return rank;

    return a.openedAt.getTime() - b.openedAt.getTime();
  });
}

/**
 * Dias que lleva abierto un reclamo.
 *
 * Vive en la capa de datos y no en el componente porque leer el reloj durante
 * el render viola la regla de pureza de React: el valor cambiaria entre dos
 * renders del mismo contenido. Aca es simplemente un dato derivado de la
 * consulta, calculado una vez.
 *
 * Usa el reloj real y no `today()` (medianoche UTC): un reclamo abierto hoy a
 * las 16:00 comparado contra la medianoche de hoy daria MENOS un dia.
 */
export function ageInDays(openedAt: Date, resolvedAt: Date | null): number | null {
  if (resolvedAt) return null;
  return Math.max(0, Math.floor((Date.now() - openedAt.getTime()) / 86_400_000));
}

/** Ficha de un reclamo con sus ordenes de trabajo. */
export async function getRequest(orgId: string, requestId: string) {
  return db.maintenanceRequest.findFirst({
    where: { id: requestId, orgId },
    include: {
      property: true,
      unit: {
        include: {
          property: { select: { id: true, name: true } },
          leases: {
            where: { status: { in: ["ACTIVE", "ENDING"] } },
            take: 1,
            include: {
              parties: {
                where: { role: "TENANT" },
                orderBy: { isPrimary: "desc" },
                take: 1,
                include: { contact: { select: { id: true, displayName: true, phone: true } } },
              },
            },
          },
          ownerships: {
            where: { OR: [{ endDate: null }, { endDate: { gt: today() } }] },
            include: { owner: { select: { id: true, displayName: true } } },
          },
        },
      },
      workOrders: {
        orderBy: { createdAt: "desc" },
        include: { vendor: { select: { id: true, displayName: true, phone: true } } },
      },
    },
  });
}

/** Totales para las tarjetas del listado. */
export async function getMaintenanceTotals(orgId: string) {
  const nowMs = Date.now();

  const [open, emergencies, requests, orders] = await Promise.all([
    db.maintenanceRequest.count({
      where: { orgId, status: { in: [...OPEN_STATUSES] } },
    }),
    db.maintenanceRequest.count({
      where: {
        orgId,
        status: { in: [...OPEN_STATUSES] },
        priority: "EMERGENCY",
      },
    }),
    db.maintenanceRequest.findMany({
      where: { orgId, status: { in: [...OPEN_STATUSES] } },
      select: { openedAt: true },
    }),
    db.workOrder.aggregate({
      where: { orgId, status: { in: ["DONE", "INVOICED", "PAID"] } },
      _sum: { actualCents: true },
      _count: { _all: true },
    }),
  ]);

  // Antiguedad promedio de lo que sigue abierto: es la metrica que muestra si
  // el equipo se esta atrasando, mejor que la cantidad de tickets.
  const avgAgeDays =
    requests.length > 0
      ? Math.max(
          0,
          Math.round(
            requests.reduce(
              (acc, r) =>
                acc + Math.max(0, nowMs - r.openedAt.getTime()) / 86_400_000,
              0,
            ) / requests.length,
          ),
        )
      : 0;

  return {
    open,
    emergencies,
    avgAgeDays,
    completedOrders: orders._count._all,
    spentCents: Number(orders._sum.actualCents ?? BigInt(0)),
  };
}

// ---------------------------------------------------------------------------
//  ORDENES DE TRABAJO Y LIQUIDACION
// ---------------------------------------------------------------------------

export interface DeductibleWorkOrder {
  id: string;
  number: string;
  description: string | null;
  completedAt: Date | null;
  costCents: Cents;
  vendorName: string | null;
  propertyName: string;
  unitLabel: string;
  /** Fraccion de titularidad de este propietario en la unidad. */
  share: number;
  /** Lo que le corresponde descontar a este propietario. */
  ownerShareCents: Cents;
}

/**
 * Ordenes de trabajo que corresponde descontarle a un propietario.
 *
 * Cierra la deuda D2. Antes el descuento se cargaba a mano, y nada impedia
 * descontarlo dos veces: el operador que rehacia una liquidacion volvia a
 * escribir el importe.
 *
 * Criterios:
 *   - `chargeToOwner` en true (si la rotura es del inquilino, no se descuenta);
 *   - la orden esta terminada y con costo real cargado (una orden presupuestada
 *     pero no ejecutada no se le cobra a nadie);
 *   - todavia no fue incluida en ninguna liquidacion vigente;
 *   - el costo se reparte por fraccion de titularidad, igual que el alquiler.
 */
export async function findDeductibleWorkOrders(params: {
  orgId: string;
  ownerId: string;
  /** Solo las terminadas hasta esta fecha. */
  upTo?: Date;
}): Promise<DeductibleWorkOrder[]> {
  const { orgId, ownerId } = params;
  const upTo = params.upTo ?? today();

  const orders = await db.workOrder.findMany({
    where: {
      orgId,
      chargeToOwner: true,
      status: { in: ["DONE", "INVOICED", "PAID"] },
      actualCents: { not: null },
      completedAt: { lte: upTo },
      request: {
        unit: {
          ownerships: {
            some: {
              ownerId,
              startDate: { lte: upTo },
              OR: [{ endDate: null }, { endDate: { gt: upTo } }],
            },
          },
        },
      },
      // La clave de la deuda D2: se excluyen las que ya estan en una
      // liquidacion vigente DE ESTE propietario. En un condominio cada
      // cotitular paga su parte en su propia liquidacion.
      settlementLines: {
        none: { settlement: { ownerId, status: { not: "VOID" } } },
      },
    },
    select: {
      id: true,
      number: true,
      description: true,
      completedAt: true,
      actualCents: true,
      vendor: { select: { displayName: true } },
      request: {
        select: {
          unit: {
            select: {
              label: true,
              property: { select: { name: true } },
              ownerships: {
                where: {
                  startDate: { lte: upTo },
                  OR: [{ endDate: null }, { endDate: { gt: upTo } }],
                },
                select: { ownerId: true, share: true },
              },
            },
          },
        },
      },
    },
    orderBy: { completedAt: "asc" },
  });

  const result: DeductibleWorkOrder[] = [];

  for (const order of orders) {
    const unit = order.request.unit;
    if (!unit) continue;

    const ownership = unit.ownerships.find((o) => o.ownerId === ownerId);
    if (!ownership) continue;

    const costCents = Number(order.actualCents ?? BigInt(0));
    if (costCents <= 0) continue;

    result.push({
      id: order.id,
      number: order.number,
      description: order.description,
      completedAt: order.completedAt,
      costCents,
      vendorName: order.vendor?.displayName ?? null,
      propertyName: unit.property.name,
      unitLabel: unit.label,
      share: ownership.share,
      ownerShareCents: Math.round(costCents * ownership.share),
    });
  }

  return result;
}

/** Numero siguiente de reclamo o de orden de trabajo. */
export async function nextRequestNumber(orgId: string): Promise<string> {
  return db.$transaction((tx) => nextNumber(tx, orgId, "MAINTENANCE"));
}

export async function nextWorkOrderNumber(orgId: string): Promise<string> {
  return db.$transaction((tx) => nextNumber(tx, orgId, "WORK_ORDER"));
}

/** Estados de orden que ya no admiten cambios de costo. */
export const CLOSED_ORDER_STATUSES: readonly WorkOrderStatus[] = [
  "PAID",
  "CANCELLED",
];

export const REQUEST_PRIORITIES_FOR_TENANT = ["LOW", "MEDIUM", "HIGH", "EMERGENCY"] as const;

/**
 * Reclamo abierto por un inquilino, desde el bot o desde el portal.
 *
 * Una emergencia deja ademas un aviso en el panel: no puede esperar a que
 * alguien entre a mirar la lista de reclamos.
 */
export async function openTenantRequest(params: {
  orgId: string;
  lease: { unitId: string; propertyId: string };
  contactId: string | null;
  title: string;
  description: string;
  priority: string;
  channelNote: string;
}) {
  const priority = (REQUEST_PRIORITIES_FOR_TENANT as readonly string[]).includes(params.priority)
    ? params.priority
    : "MEDIUM";

  const request = await db.$transaction(async (tx) => {
    const number = await nextNumber(tx, params.orgId, "MAINTENANCE");
    return tx.maintenanceRequest.create({
      data: {
        orgId: params.orgId,
        propertyId: params.lease.propertyId,
        unitId: params.lease.unitId,
        number,
        title: params.title.slice(0, 200),
        description: `${params.description}\n\n(${params.channelNote})`,
        priority,
        status: "OPEN",
        reportedBy: "TENANT",
        reporterContactId: params.contactId,
        costResponsibility: "UNDECIDED",
      },
      select: { id: true, number: true },
    });
  });

  if (priority === "EMERGENCY") {
    await db.notification.create({
      data: {
        orgId: params.orgId,
        kind: "MAINTENANCE",
        title: `Emergencia: ${params.title.slice(0, 80)}`,
        body: `Reclamo ${request.number}. ${params.channelNote}.`,
        link: `/mantenimiento/${request.id}`,
        severity: "WARN",
      },
    });
  }

  return { ...request, priority };
}
