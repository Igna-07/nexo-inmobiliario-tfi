/**
 * Formas y valores por defecto del formulario de contrato.
 *
 * Modulo neutral (sin `"use client"`) para que las paginas de servidor puedan
 * armar el estado inicial. Ver la nota 25 de docs/PROGRESS.md: una funcion exportada
 * desde un modulo de cliente no se puede invocar desde el servidor.
 */

export interface UnitOption {
  id: string;
  label: string;
  propertyName: string;
  /** Ya tiene un contrato vigente: se muestra pero advertido. */
  occupied: boolean;
}

export interface ContactOption {
  id: string;
  displayName: string;
}

export interface LeaseFormValues {
  id?: string;
  unitId: string;
  startDate: string;
  endDate: string;
  moveInDate: string;

  rent: string;
  currency: string;

  adjustmentIndex: string;
  adjustmentMonths: string;
  adjustmentFixedPct: string;

  dueDay: string;
  graceDays: string;
  punitiveRatePct: string;

  commissionRatePct: string;
  commissionMode: string;
  commissionFixed: string;

  deposit: string;
  depositMonths: string;
  guaranteeKind: string;
  guaranteeNotes: string;

  rentIncludesExpensas: boolean;
  notes: string;

  parties: { contactId: string; role: string }[];
  charges: { kind: string; label: string; amount: string; payableTo: string }[];
}

/**
 * Valores por defecto de un contrato nuevo.
 *
 * Se toman de la configuracion de la organizacion (honorarios, punitorios, dia
 * de vencimiento) en vez de constantes fijas: cada inmobiliaria trabaja con sus
 * propias condiciones y volver a escribirlas en cada contrato es una fuente de
 * errores de tipeo.
 */
export function emptyLease(defaults: {
  startDate: string;
  endDate: string;
  commissionRatePct: number;
  punitiveRatePct: number;
  graceDays: number;
  dueDay: number;
}): LeaseFormValues {
  return {
    unitId: "",
    startDate: defaults.startDate,
    endDate: defaults.endDate,
    moveInDate: defaults.startDate,

    rent: "",
    currency: "ARS",

    adjustmentIndex: "ICL",
    adjustmentMonths: "3",
    adjustmentFixedPct: "",

    dueDay: String(defaults.dueDay),
    graceDays: String(defaults.graceDays),
    punitiveRatePct: String(defaults.punitiveRatePct).replace(".", ","),

    commissionRatePct: String(defaults.commissionRatePct).replace(".", ","),
    commissionMode: "PERCENT_OF_COLLECTED",
    commissionFixed: "",

    deposit: "",
    depositMonths: "1",
    guaranteeKind: "SURETY_BOND",
    guaranteeNotes: "",

    rentIncludesExpensas: false,
    notes: "",

    parties: [{ contactId: "", role: "TENANT" }],
    charges: [],
  };
}
