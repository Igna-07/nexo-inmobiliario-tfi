/**
 * Formas y valores por defecto de los formularios de inmueble y unidad.
 *
 * Vive en un modulo SIN `"use client"` a proposito. Las paginas de servidor
 * arman el estado inicial y se lo pasan al formulario, que si es un componente
 * de cliente. Una funcion exportada desde un modulo marcado como cliente no se
 * puede invocar desde el servidor: Next lanza
 *
 *   "Attempted to call emptyUnit() from the server but emptyUnit is on the
 *    client."
 *
 * Tener los tipos y los defaults en un modulo neutral hace que ese error no
 * pueda volver a aparecer.
 */

export interface PropertyFormValues {
  id?: string;
  name: string;
  kind: string;
  addressLine: string;
  addressNumber: string;
  neighborhood: string;
  city: string;
  province: string;
  postalCode: string;
  latitude: string;
  longitude: string;
  hoaName: string;
  hoaContact: string;
  notes: string;
}

export const EMPTY_PROPERTY: PropertyFormValues = {
  name: "",
  kind: "APARTMENT_BUILDING",
  addressLine: "",
  addressNumber: "",
  neighborhood: "",
  city: "Ciudad Autonoma de Buenos Aires",
  province: "CABA",
  postalCode: "",
  latitude: "",
  longitude: "",
  hoaName: "",
  hoaContact: "",
  notes: "",
};

export interface OwnerOption {
  id: string;
  displayName: string;
}

export interface UnitFormValues {
  id?: string;
  propertyId: string;
  label: string;
  kind: string;
  status: string;
  rooms: string;
  bedrooms: string;
  bathrooms: string;
  floor: string;
  areaTotalM2: string;
  areaCoveredM2: string;
  hasGarage: boolean;
  furnished: boolean;
  petsAllowed: boolean;
  amenities: string;
  listPrice: string;
  cadastralId: string;
  notes: string;
  ownerships: { ownerId: string; sharePct: string }[];
  /**
   * Desde cuando rige un cambio de titularidad (aaaa-mm-dd). Solo al editar:
   * el reparto anterior se conserva hasta esa fecha para liquidar bien lo que
   * se cobro antes de la venta.
   */
  ownershipFrom?: string;
}

export function emptyUnit(propertyId: string): UnitFormValues {
  return {
    propertyId,
    label: "",
    kind: "APARTMENT",
    status: "AVAILABLE",
    rooms: "",
    bedrooms: "",
    bathrooms: "",
    floor: "",
    areaTotalM2: "",
    areaCoveredM2: "",
    hasGarage: false,
    furnished: false,
    petsAllowed: false,
    amenities: "",
    listPrice: "",
    cadastralId: "",
    notes: "",
    ownerships: [],
  };
}
