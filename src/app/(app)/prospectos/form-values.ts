/**
 * Formas y valores por defecto del formulario de prospecto.
 *
 * Modulo neutral (sin "use client"): la pagina de servidor arma el estado
 * inicial y se lo pasa al formulario de cliente. Ver la nota 25 de
 * docs/PROGRESS.md: una funcion exportada de un modulo "use client" no se puede
 * invocar desde el servidor.
 */

export interface LeadFormValues {
  id?: string;
  fullName: string;
  email: string;
  phone: string;
  source: string;
  interest: string;
  unitId: string;
  budget: string;
  budgetCurrency: string;
  /** Tipos de unidad que busca. Vacio = cualquiera. */
  searchKinds: string[];
  /** Barrios o ciudades, separados por coma. Vacio = cualquiera. */
  searchZones: string;
  minBedrooms: string;
  listingId: string;
  assignedToId: string;
  message: string;
}

export function emptyLead(defaultUnitId = ""): LeadFormValues {
  return {
    fullName: "",
    email: "",
    phone: "",
    source: "WEB",
    interest: "RENT",
    unitId: defaultUnitId,
    budget: "",
    budgetCurrency: "ARS",
    searchKinds: [],
    searchZones: "",
    minBedrooms: "",
    listingId: "",
    assignedToId: "",
    message: "",
  };
}
