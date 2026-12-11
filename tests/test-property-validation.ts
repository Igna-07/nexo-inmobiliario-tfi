import "dotenv/config";
import {
  propertySchema,
  unitSchema,
  validateOwnership,
} from "@/shared/validation/property";

/** Casos de prueba del validador de inmuebles, unidades y titularidad. */
let pass = 0;
let fail = 0;

function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(
    `  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`,
  );
  if (ok) pass++;
  else fail++;
}

console.log("\nInmueble:");
const prop = {
  name: "Edificio Cabildo",
  kind: "APARTMENT_BUILDING",
  addressLine: "Av. Cabildo",
  addressNumber: "1875",
  neighborhood: "Belgrano",
  city: "CABA",
  province: "",
  postalCode: "",
  latitude: "",
  longitude: "",
  hoaName: "",
  hoaContact: "",
  notes: "",
};
check("caso valido", propertySchema.safeParse(prop).success, true);
check("sin nombre", propertySchema.safeParse({ ...prop, name: "" }).success, false);
check("sin direccion", propertySchema.safeParse({ ...prop, addressLine: "" }).success, false);
check("sin ciudad", propertySchema.safeParse({ ...prop, city: "" }).success, false);
check("latitud fuera de rango", propertySchema.safeParse({ ...prop, latitude: "120" }).success, false);
check("latitud valida", propertySchema.safeParse({ ...prop, latitude: "-34.5623" }).success, true);
check("tipo invalido", propertySchema.safeParse({ ...prop, kind: "CASTILLO" }).success, false);

console.log("\nUnidad:");
const unit = {
  label: "2 A",
  kind: "APARTMENT",
  status: "AVAILABLE",
  rooms: "3",
  bedrooms: "2",
  bathrooms: "1",
  floor: "2",
  areaTotalM2: "68",
  areaCoveredM2: "61",
  hasGarage: false,
  furnished: false,
  petsAllowed: false,
  amenities: "",
  listPrice: "",
  cadastralId: "",
  notes: "",
};
check("caso valido", unitSchema.safeParse(unit).success, true);
check("sin etiqueta", unitSchema.safeParse({ ...unit, label: "" }).success, false);
check("cubierta > total", unitSchema.safeParse({ ...unit, areaCoveredM2: "80" }).success, false);
check("cubierta = total", unitSchema.safeParse({ ...unit, areaCoveredM2: "68" }).success, true);
check("dormitorios > ambientes", unitSchema.safeParse({ ...unit, bedrooms: "5" }).success, false);
check("precio con puntos de miles", unitSchema.safeParse({ ...unit, listPrice: "350.000" }).success, true);
check("precio invalido", unitSchema.safeParse({ ...unit, listPrice: "abc" }).success, false);
check("estado invalido", unitSchema.safeParse({ ...unit, status: "VOLANDO" }).success, false);

console.log("\nTitularidad (la regla: tienen que sumar 100%):");
const own = (rows: [string, string][]) =>
  validateOwnership(rows.map(([ownerId, sharePct]) => ({ ownerId, sharePct })));

check("propietario unico al 100", own([["a", "100"]]).ok, true);
check("sin titular es valido", own([]).ok, true);
check("condominio 50/50", own([["a", "50"], ["b", "50"]]).ok, true);
check("condominio 33,33 x3 (tolerancia)", own([["a", "33,33"], ["b", "33,33"], ["c", "33,34"]]).ok, true);
check("suman 90 -> rechaza", own([["a", "50"], ["b", "40"]]).ok, false);
check("suman 110 -> rechaza", own([["a", "60"], ["b", "50"]]).ok, false);
check("propietario repetido", own([["a", "50"], ["a", "50"]]).ok, false);
check("porcentaje negativo", own([["a", "-50"], ["b", "150"]]).ok, false);
check("porcentaje > 100", own([["a", "150"]]).ok, false);
check("normaliza a fraccion", own([["a", "50"], ["b", "50"]]).rows, [
  { ownerId: "a", share: 0.5 },
  { ownerId: "b", share: 0.5 },
]);
check(
  "mensaje explica cuanto falta",
  own([["a", "50"], ["b", "40"]]).error?.includes("90.00%"),
  true,
);

console.log(`\n${pass} pasaron, ${fail} fallaron.`);
process.exit(fail === 0 ? 0 : 1);
