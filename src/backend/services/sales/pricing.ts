import { db } from "@/backend/database/db";
import { toCents, type Cents } from "@/shared/utils/money";

/**
 * SUGERENCIA DE PRECIO POR COMPARABLES (ROADMAP 6.6)
 *
 * Precio por metro cuadrado de lo parecido que la inmobiliaria ya tiene:
 * avisos (activos, reservados o cerrados) y, en alquiler, los contratos
 * vigentes, que son precios reales y no pedidos. Mediana y cuartiles, no
 * promedio: un aviso mal cargado no mueve la sugerencia.
 *
 * Se busca de lo mas parecido a lo mas general (mismo barrio y tipo, mismo
 * tipo, todo) y se dice cual se uso: una sugerencia con dos comparables de
 * otro barrio no vale lo mismo que una con diez de la misma cuadra.
 */

export interface Comparable {
  label: string;
  source: "LISTING" | "LEASE";
  priceCents: Cents;
  areaM2: number;
  neighborhood: string | null;
  kind: string;
}

export interface PriceSuggestion {
  suggestedCents: Cents;
  lowCents: Cents;
  highCents: Cents;
  pricePerM2Cents: Cents;
  basis: "BARRIO_Y_TIPO" | "TIPO" | "TODO";
  used: Comparable[];
}

const MIN_SAMPLES = 3;

function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Redondea a un precio "de aviso": miles en pesos, centenas en dolares. */
function roundPrice(cents: number, currency: string): Cents {
  const step = currency === "USD" ? 100_00 : 1_000_00;
  return Math.round(cents / step) * step;
}

export function suggestPrice(
  target: { areaM2: number; neighborhood: string | null; kind: string; currency: string },
  comparables: readonly Comparable[],
): PriceSuggestion | null {
  if (!(target.areaM2 > 0)) return null;
  const valid = comparables.filter((c) => c.areaM2 > 0 && c.priceCents > 0);

  const tiers: [PriceSuggestion["basis"], Comparable[]][] = [
    ["BARRIO_Y_TIPO", valid.filter((c) => c.kind === target.kind && !!target.neighborhood && c.neighborhood === target.neighborhood)],
    ["TIPO", valid.filter((c) => c.kind === target.kind)],
    ["TODO", valid],
  ];
  const tier = tiers.find(([, list]) => list.length >= MIN_SAMPLES);
  if (!tier) return null;
  const [basis, used] = tier;

  const perM2 = used.map((c) => c.priceCents / c.areaM2).sort((a, b) => a - b);
  const median = quantile(perM2, 0.5);
  return {
    suggestedCents: roundPrice(median * target.areaM2, target.currency),
    lowCents: roundPrice(quantile(perM2, 0.25) * target.areaM2, target.currency),
    highCents: roundPrice(quantile(perM2, 0.75) * target.areaM2, target.currency),
    pricePerM2Cents: Math.round(median),
    basis,
    used,
  };
}

/** Superficie que se compara: la cubierta si esta, si no la total. */
const areaOf = (u: { areaCoveredM2: number | null; areaTotalM2: number | null }) =>
  u.areaCoveredM2 ?? u.areaTotalM2 ?? 0;

/** Sugerencia para una publicacion, con los comparables de la misma operacion y moneda. */
export async function getPriceSuggestion(orgId: string, listingId: string) {
  const listing = await db.listing.findFirst({
    where: { id: listingId, orgId },
    select: {
      operation: true,
      currency: true,
      priceCents: true,
      unitId: true,
      unit: {
        select: {
          kind: true,
          areaTotalM2: true,
          areaCoveredM2: true,
          property: { select: { neighborhood: true } },
        },
      },
    },
  });
  if (!listing) return null;

  const [listings, leases] = await Promise.all([
    db.listing.findMany({
      where: {
        orgId,
        operation: listing.operation,
        currency: listing.currency,
        status: { in: ["ACTIVE", "RESERVED", "CLOSED"] },
        unitId: { not: listing.unitId },
      },
      select: {
        code: true,
        priceCents: true,
        unit: {
          select: { kind: true, areaTotalM2: true, areaCoveredM2: true, property: { select: { neighborhood: true } } },
        },
      },
    }),
    listing.operation === "RENT"
      ? db.lease.findMany({
          where: {
            orgId,
            currency: listing.currency,
            status: { in: ["ACTIVE", "ENDING"] },
            unitId: { not: listing.unitId },
          },
          select: {
            number: true,
            currentRentCents: true,
            unit: {
              select: { kind: true, areaTotalM2: true, areaCoveredM2: true, property: { select: { neighborhood: true } } },
            },
          },
        })
      : [],
  ]);

  const comparables: Comparable[] = [
    ...listings.map((l) => ({
      label: l.code,
      source: "LISTING" as const,
      priceCents: toCents(l.priceCents),
      areaM2: areaOf(l.unit),
      neighborhood: l.unit.property.neighborhood,
      kind: l.unit.kind,
    })),
    ...leases.map((l) => ({
      label: l.number,
      source: "LEASE" as const,
      priceCents: toCents(l.currentRentCents),
      areaM2: areaOf(l.unit),
      neighborhood: l.unit.property.neighborhood,
      kind: l.unit.kind,
    })),
  ];

  const suggestion = suggestPrice(
    {
      areaM2: areaOf(listing.unit),
      neighborhood: listing.unit.property.neighborhood,
      kind: listing.unit.kind,
      currency: listing.currency,
    },
    comparables,
  );

  return {
    currency: listing.currency,
    currentCents: toCents(listing.priceCents),
    areaM2: areaOf(listing.unit),
    suggestion,
  };
}
