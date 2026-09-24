/**
 * Formas y valores por defecto del formulario de publicacion.
 *
 * Modulo neutral (sin "use client"): la pagina de servidor arma el estado
 * inicial y se lo pasa al formulario de cliente. Ver la nota 25 de
 * docs/PROGRESS.md: una funcion exportada de un modulo "use client" no se puede
 * invocar desde el servidor.
 */

export interface UnitOption {
  id: string;
  label: string;
  propertyName: string;
  zone: string;
}

export interface AgentOption {
  id: string;
  fullName: string;
}

export interface ListingFormValues {
  id?: string;
  unitId: string;
  operation: string;
  status: string;
  price: string;
  currency: string;
  expenses: string;
  title: string;
  description: string;
  photoUrls: string;
  isPublic: boolean;
  exclusive: boolean;
  authorizationUntil: string;
  commissionPct: string;
  agentId: string;
}

export function emptyListing(): ListingFormValues {
  return {
    unitId: "",
    operation: "RENT",
    status: "ACTIVE",
    price: "",
    currency: "ARS",
    expenses: "",
    title: "",
    description: "",
    photoUrls: "",
    isPublic: true,
    exclusive: false,
    authorizationUntil: "",
    commissionPct: "",
    agentId: "",
  };
}
