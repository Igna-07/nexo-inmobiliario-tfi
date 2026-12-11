import "dotenv/config";
import { isListingLeadMatch, type ListingMatchInput, type LeadMatchInput } from "@/backend/services/sales/listings";

/**
 * Pruebas de la regla de compatibilidad publicacion <-> prospecto.
 *
 * Es una funcion pura (sin base de datos), asi que se prueba directo con
 * casos de borde. Es la misma funcion que usan matchLeadsForListing y
 * matchListingsForLead: si esto pasa, las dos direcciones del cruce estan bien.
 */
let pass = 0;
let fail = 0;

function check(name: string, actual: boolean, expected: boolean) {
  const ok = actual === expected;
  console.log(`  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${expected}, dio ${actual}`}`);
  if (ok) pass++;
  else fail++;
}

const baseListing: ListingMatchInput = {
  operation: "RENT",
  currency: "ARS",
  priceCents: 40_000_00,
  unitKind: "APARTMENT",
  neighborhood: "Belgrano",
  city: "Ciudad Autonoma de Buenos Aires",
  bedrooms: 2,
};

const baseLead: LeadMatchInput = {
  interest: "RENT",
  budgetCurrency: "ARS",
  budgetCents: 45_000_00,
  searchKinds: null,
  searchZones: null,
  minBedrooms: null,
};

check("caso base: alquiler, moneda igual, presupuesto alcanza", isListingLeadMatch(baseListing, baseLead), true);

check(
  "operacion cruzada: prospecto busca alquilar, publicacion es venta",
  isListingLeadMatch({ ...baseListing, operation: "SALE" }, baseLead),
  false,
);
check(
  "operacion cruzada: prospecto busca comprar, publicacion es venta -> compatible",
  isListingLeadMatch({ ...baseListing, operation: "SALE" }, { ...baseLead, interest: "BUY" }),
  true,
);

check(
  "moneda distinta con presupuesto cargado: incompatible aunque el numero alcance",
  isListingLeadMatch({ ...baseListing, currency: "USD", priceCents: 100_00 }, baseLead),
  false,
);

check(
  "presupuesto insuficiente",
  isListingLeadMatch(baseListing, { ...baseLead, budgetCents: 20_000_00 }),
  false,
);

check(
  "sin presupuesto cargado: compatible con cualquier precio",
  isListingLeadMatch({ ...baseListing, priceCents: 999_999_00 }, { ...baseLead, budgetCents: null }),
  true,
);
check(
  "sin presupuesto: la moneda ni se compara",
  isListingLeadMatch({ ...baseListing, currency: "USD" }, { ...baseLead, budgetCents: null }),
  true,
);

check(
  "tipo de unidad: coincide con searchKinds",
  isListingLeadMatch(baseListing, { ...baseLead, searchKinds: "HOUSE,APARTMENT" }),
  true,
);
check(
  "tipo de unidad: no coincide con searchKinds",
  isListingLeadMatch(baseListing, { ...baseLead, searchKinds: "HOUSE,OFFICE" }),
  false,
);
check(
  "tipo de unidad vacio: cualquiera compatible",
  isListingLeadMatch(baseListing, { ...baseLead, searchKinds: "" }),
  true,
);

check(
  "zona: coincide con mayusculas y tilde distinta",
  isListingLeadMatch(baseListing, { ...baseLead, searchZones: "BÉLGRANO" }),
  true,
);
check(
  "zona: coincide por ciudad en vez de barrio",
  isListingLeadMatch(baseListing, { ...baseLead, searchZones: "palermo, Ciudad Autonoma de Buenos Aires" }),
  true,
);
check(
  "zona: no coincide ninguna",
  isListingLeadMatch(baseListing, { ...baseLead, searchZones: "Palermo, Caballito" }),
  false,
);
check(
  "zona: publicacion sin barrio cargado, busca por barrio",
  isListingLeadMatch({ ...baseListing, neighborhood: null }, { ...baseLead, searchZones: "Belgrano" }),
  false,
);

check(
  "dormitorios: unidad alcanza el minimo",
  isListingLeadMatch(baseListing, { ...baseLead, minBedrooms: 2 }),
  true,
);
check(
  "dormitorios: unidad no alcanza el minimo",
  isListingLeadMatch(baseListing, { ...baseLead, minBedrooms: 3 }),
  false,
);
check(
  "dormitorios: publicacion sin dato de dormitorios y el prospecto pide minimo",
  isListingLeadMatch({ ...baseListing, bedrooms: null }, { ...baseLead, minBedrooms: 1 }),
  false,
);

check(
  "todos los filtros combinados y compatibles",
  isListingLeadMatch(baseListing, {
    interest: "RENT",
    budgetCurrency: "ARS",
    budgetCents: 40_000_00,
    searchKinds: "APARTMENT",
    searchZones: "belgrano",
    minBedrooms: 2,
  }),
  true,
);

console.log(`\n${pass} pasaron, ${fail} fallaron`);
if (fail > 0) process.exit(1);
