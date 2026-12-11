import { db } from "@/backend/database/db";
import { toCents, type Cents } from "@/shared/utils/money";
import { CLOSED_STATUSES } from "@/backend/services/sales/crm";
import type { ListingOperation, ListingStatus, LeadStatus } from "@/shared/domain/enums";

/**
 * PUBLICACIONES (captacion) y el cruce automatico con prospectos.
 *
 * Es la pieza que convierte el sistema en un CRM de agencia tipo Tokko: cada
 * publicacion nueva se cruza sola contra la cartera de prospectos abiertos, y
 * cada prospecto nuevo se cruza contra las publicaciones activas. La regla de
 * compatibilidad vive en UNA sola funcion pura (`isListingLeadMatch`) para que
 * las dos direcciones nunca puedan divergir.
 */

// --- La regla de compatibilidad, pura y compartida --------------------------

export interface ListingMatchInput {
  operation: string;
  currency: string;
  priceCents: Cents;
  unitKind: string;
  neighborhood: string | null;
  city: string;
  bedrooms: number | null;
}

export interface LeadMatchInput {
  interest: string;
  budgetCurrency: string;
  budgetCents: Cents | null;
  searchKinds: string | null;
  searchZones: string | null;
  minBedrooms: number | null;
}

function parseCsv(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Minusculas y sin acentos, para comparar "Nuñez" con "NUNEZ" o "Belgrano". */
function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/**
 * La regla de negocio completa, en una sola funcion sin efectos de lado.
 *
 * Se usa en las dos direcciones (publicacion -> prospectos, prospecto ->
 * publicaciones) para que no puedan divergir: si se corrigiera solo una de las
 * dos consultas, una pantalla mostraria matches que la otra no confirma.
 */
export function isListingLeadMatch(
  listing: ListingMatchInput,
  lead: LeadMatchInput,
): boolean {
  const operationMatches =
    (lead.interest === "BUY" && listing.operation === "SALE") ||
    (lead.interest === "RENT" && listing.operation === "RENT");
  if (!operationMatches) return false;

  // Sin presupuesto cargado, el prospecto es compatible con cualquier precio:
  // no hay dato para descartarlo. Con presupuesto, la moneda tiene que
  // coincidir (comparar USD contra ARS no dice nada) y alcanzar el precio.
  if (lead.budgetCents !== null) {
    if (lead.budgetCurrency !== listing.currency) return false;
    if (lead.budgetCents < listing.priceCents) return false;
  }

  const kinds = parseCsv(lead.searchKinds);
  if (kinds.length > 0 && !kinds.includes(listing.unitKind)) return false;

  const zones = parseCsv(lead.searchZones).map(normalizeText);
  if (zones.length > 0) {
    const listingZones = [listing.neighborhood, listing.city]
      .filter((z): z is string => !!z)
      .map(normalizeText);
    if (!zones.some((z) => listingZones.includes(z))) return false;
  }

  if (lead.minBedrooms !== null) {
    if (listing.bedrooms === null || listing.bedrooms < lead.minBedrooms) {
      return false;
    }
  }

  return true;
}

type ListingWithUnit = {
  operation: string;
  currency: string;
  priceCents: bigint;
  unit: { kind: string; bedrooms: number | null; property: { neighborhood: string | null; city: string } };
};

function toListingMatchInput(listing: ListingWithUnit): ListingMatchInput {
  return {
    operation: listing.operation,
    currency: listing.currency,
    priceCents: toCents(listing.priceCents),
    unitKind: listing.unit.kind,
    neighborhood: listing.unit.property.neighborhood,
    city: listing.unit.property.city,
    bedrooms: listing.unit.bedrooms,
  };
}

type LeadForMatch = {
  interest: string;
  budgetCurrency: string;
  budgetCents: bigint | null;
  searchKinds: string | null;
  searchZones: string | null;
  minBedrooms: number | null;
};

function toLeadMatchInput(lead: LeadForMatch): LeadMatchInput {
  return {
    interest: lead.interest,
    budgetCurrency: lead.budgetCurrency,
    budgetCents: lead.budgetCents !== null ? toCents(lead.budgetCents) : null,
    searchKinds: lead.searchKinds,
    searchZones: lead.searchZones,
    minBedrooms: lead.minBedrooms,
  };
}

// --- Listado y ficha ---------------------------------------------------------

export interface ListingFilters {
  operation?: string;
  status?: string;
  search?: string;
}

export interface ListingListItem {
  id: string;
  code: string;
  title: string;
  operation: ListingOperation;
  status: ListingStatus;
  priceCents: Cents;
  currency: string;
  expensesCents: Cents | null;
  neighborhood: string | null;
  city: string;
  bedrooms: number | null;
  areaTotalM2: number | null;
  unitLabel: string;
  propertyName: string;
  matchCount: number;
  authorizationUntil: Date | null;
  exclusive: boolean;
  publishedAt: Date | null;
}

const LEAD_MATCH_SELECT = {
  interest: true,
  budgetCurrency: true,
  budgetCents: true,
  searchKinds: true,
  searchZones: true,
  minBedrooms: true,
} as const;

/**
 * Listado con filtros y cantidad de interesados que matchean por publicacion.
 *
 * ponytail: el cruce se recalcula en memoria (listings x prospectos abiertos)
 * en cada consulta. Con una cartera chica es instantaneo; si la cantidad de
 * prospectos abiertos crece mucho, conviene cachear el resultado por listing.
 */
export async function listListings(
  orgId: string,
  filters: ListingFilters = {},
): Promise<ListingListItem[]> {
  const where: Record<string, unknown> = { orgId };

  if (filters.operation && filters.operation !== "todas") {
    where.operation = filters.operation;
  }
  if (filters.status && filters.status !== "todos") {
    where.status = filters.status;
  }
  if (filters.search?.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { code: { contains: q, mode: "insensitive" } },
      { title: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }

  const [listings, openLeads] = await Promise.all([
    db.listing.findMany({
      where,
      include: { unit: { include: { property: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.lead.findMany({
      where: { orgId, status: { notIn: [...CLOSED_STATUSES] } },
      select: LEAD_MATCH_SELECT,
    }),
  ]);

  return listings.map((l) => {
    const matchInput = toListingMatchInput(l);
    const matchCount = openLeads.filter((lead) =>
      isListingLeadMatch(matchInput, toLeadMatchInput(lead)),
    ).length;

    return {
      id: l.id,
      code: l.code,
      title: l.title,
      operation: l.operation as ListingOperation,
      status: l.status as ListingStatus,
      priceCents: toCents(l.priceCents),
      currency: l.currency,
      expensesCents: l.expensesCents !== null ? toCents(l.expensesCents) : null,
      neighborhood: l.unit.property.neighborhood,
      city: l.unit.property.city,
      bedrooms: l.unit.bedrooms,
      areaTotalM2: l.unit.areaTotalM2,
      unitLabel: l.unit.label,
      propertyName: l.unit.property.name,
      matchCount,
      authorizationUntil: l.authorizationUntil,
      exclusive: l.exclusive,
      publishedAt: l.publishedAt,
    };
  });
}

export interface ListingStats {
  forSale: number;
  forRent: number;
  reserved: number;
  /** Autorizaciones vencidas o que vencen dentro de 15 dias. */
  expiringSoon: number;
}

export async function getListingStats(orgId: string): Promise<ListingStats> {
  const soon = new Date();
  soon.setUTCDate(soon.getUTCDate() + 15);

  const [forSale, forRent, reserved, expiringSoon] = await Promise.all([
    db.listing.count({ where: { orgId, operation: "SALE", status: "ACTIVE" } }),
    db.listing.count({ where: { orgId, operation: "RENT", status: "ACTIVE" } }),
    db.listing.count({ where: { orgId, status: "RESERVED" } }),
    db.listing.count({
      where: {
        orgId,
        status: { notIn: ["CLOSED", "DRAFT"] },
        authorizationUntil: { not: null, lte: soon },
      },
    }),
  ]);

  return { forSale, forRent, reserved, expiringSoon };
}

/** Ficha completa: unidad, propiedad, agente, consultas y visitas. */
export async function getListing(orgId: string, id: string) {
  return db.listing.findFirst({
    where: { id, orgId },
    include: {
      unit: { include: { property: true } },
      agent: { select: { id: true, fullName: true } },
      leads: {
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
          status: true,
          createdAt: true,
        },
      },
      activities: {
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        include: { user: { select: { fullName: true } } },
      },
    },
  });
}

/** Unidades disponibles para elegir al crear o editar una publicacion. */
export async function listUnitsForListing(orgId: string) {
  return db.unit.findMany({
    where: { orgId },
    select: {
      id: true,
      label: true,
      kind: true,
      bedrooms: true,
      property: { select: { name: true, neighborhood: true, city: true } },
    },
    orderBy: [{ property: { name: "asc" } }, { label: "asc" }],
  });
}

/** Publicaciones no cerradas, para vincular un prospecto a la que consulto. */
export async function listActiveListingOptions(orgId: string) {
  return db.listing.findMany({
    where: { orgId, status: { not: "CLOSED" } },
    select: { id: true, code: true, title: true },
    orderBy: { createdAt: "desc" },
  });
}

/** Agentes (staff) entre los que elegir el responsable de la publicacion. */
export async function listStaffAgents(orgId: string) {
  return db.user.findMany({
    where: { orgId, isActive: true },
    select: { id: true, fullName: true },
    orderBy: { fullName: "asc" },
  });
}

// --- El cruce automatico -----------------------------------------------------

export interface MatchedLead {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  status: LeadStatus;
  budgetCents: Cents | null;
}

/** Prospectos abiertos compatibles con una publicacion. */
export async function matchLeadsForListing(
  orgId: string,
  listingId: string,
): Promise<MatchedLead[]> {
  const listing = await db.listing.findFirst({
    where: { id: listingId, orgId },
    include: { unit: { include: { property: true } } },
  });
  if (!listing) return [];

  const leads = await db.lead.findMany({
    where: { orgId, status: { notIn: [...CLOSED_STATUSES] } },
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      status: true,
      ...LEAD_MATCH_SELECT,
    },
  });

  const listingInput = toListingMatchInput(listing);

  return leads
    .filter((lead) => isListingLeadMatch(listingInput, toLeadMatchInput(lead)))
    .map((lead) => ({
      id: lead.id,
      fullName: lead.fullName,
      phone: lead.phone,
      email: lead.email,
      status: lead.status as LeadStatus,
      budgetCents: lead.budgetCents !== null ? toCents(lead.budgetCents) : null,
    }));
}

export interface MatchedListing {
  id: string;
  code: string;
  title: string;
  operation: ListingOperation;
  priceCents: Cents;
  currency: string;
  neighborhood: string | null;
  city: string;
  photoUrls: string | null;
}

/** Publicaciones activas compatibles con la busqueda de un prospecto. */
export async function matchListingsForLead(
  orgId: string,
  leadId: string,
): Promise<MatchedListing[]> {
  const lead = await db.lead.findFirst({
    where: { id: leadId, orgId },
    select: LEAD_MATCH_SELECT,
  });
  if (!lead) return [];

  const listings = await db.listing.findMany({
    where: { orgId, status: "ACTIVE" },
    include: { unit: { include: { property: true } } },
  });

  const leadInput = toLeadMatchInput(lead);

  return listings
    .filter((l) => isListingLeadMatch(toListingMatchInput(l), leadInput))
    .map((l) => ({
      id: l.id,
      code: l.code,
      title: l.title,
      operation: l.operation as ListingOperation,
      priceCents: toCents(l.priceCents),
      currency: l.currency,
      neighborhood: l.unit.property.neighborhood,
      city: l.unit.property.city,
      photoUrls: l.photoUrls,
    }));
}

// --- Cara publica (sin sesion) -----------------------------------------------
//
// `code` es unico por organizacion, no global (ver @@unique([orgId, code]) en
// el schema), asi que la ficha publica y el feed se buscan por slug + code, no
// por code solo. NUNCA exponen direccion exacta, propietario ni honorarios:
// eso se filtra explicitamente en el select, no confiando en que el llamador
// no muestre los campos de mas.

/** Publicacion visible desde afuera: solo lo que un portal puede mostrar. */
export async function getPublicListing(orgSlug: string, code: string) {
  const listing = await db.listing.findFirst({
    where: {
      code,
      isPublic: true,
      status: { in: ["ACTIVE", "RESERVED"] },
      org: { slug: orgSlug },
    },
    select: {
      id: true,
      code: true,
      status: true,
      operation: true,
      priceCents: true,
      currency: true,
      expensesCents: true,
      title: true,
      description: true,
      photoUrls: true,
      unit: {
        select: {
          kind: true,
          rooms: true,
          bedrooms: true,
          bathrooms: true,
          areaTotalM2: true,
          hasGarage: true,
          amenities: true,
          property: { select: { neighborhood: true, city: true } },
        },
      },
      org: { select: { name: true, phone: true } },
    },
  });
  if (!listing) return null;

  return {
    ...listing,
    priceCents: toCents(listing.priceCents),
    expensesCents: listing.expensesCents !== null ? toCents(listing.expensesCents) : null,
  };
}

/** Publicaciones activas y publicas de una organizacion, para el feed de portales. */
/**
 * Avisos publicos de una inmobiliaria. El feed para portales lleva solo los
 * activos (un portal no tiene como mostrar "reservada"); el sitio propio
 * muestra tambien los reservados, marcados, porque le dice al visitante que la
 * inmobiliaria se mueve.
 */
export async function listPublicActiveListings(
  orgSlug: string,
  options: { includeReserved?: boolean } = {},
) {
  const listings = await db.listing.findMany({
    where: {
      isPublic: true,
      status: options.includeReserved ? { in: ["ACTIVE", "RESERVED"] } : "ACTIVE",
      org: { slug: orgSlug },
    },
    select: {
      code: true,
      status: true,
      operation: true,
      priceCents: true,
      currency: true,
      title: true,
      description: true,
      photoUrls: true,
      unit: {
        select: {
          kind: true,
          rooms: true,
          bedrooms: true,
          bathrooms: true,
          areaTotalM2: true,
          hasGarage: true,
          property: { select: { neighborhood: true, city: true } },
        },
      },
    },
    orderBy: { publishedAt: "desc" },
  });

  return listings.map((l) => ({ ...l, priceCents: toCents(l.priceCents) }));
}

/** Datos publicos de la inmobiliaria para el encabezado del sitio. */
export async function getPublicOrg(orgSlug: string) {
  return db.organization.findFirst({
    where: { slug: orgSlug },
    select: { id: true, name: true, phone: true, email: true },
  });
}
