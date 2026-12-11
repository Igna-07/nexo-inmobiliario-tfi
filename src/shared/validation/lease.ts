import { z } from "zod";
import {
  CHARGE_KINDS,
  COMMISSION_MODES,
  CURRENCIES,
  GUARANTEE_KINDS,
  INDEX_KINDS,
  PAYABLE_TO,
} from "@/shared/domain/enums";
import { parseAmount } from "@/shared/utils/money";
import { fromDateInput } from "@/shared/utils/dates";

/**
 * Validacion del contrato de locacion.
 *
 * Es el formulario mas complejo del sistema porque un contrato define el
 * comportamiento de tres motores a la vez: el de ajuste (indice, frecuencia,
 * ancla), el de devengo (dia de vencimiento, conceptos recurrentes) y el de
 * liquidacion (honorarios, modalidad). Un dato mal cargado aca no se nota hoy:
 * aparece dentro de tres meses en un aumento mal calculado.
 */

const emptyToNull = (v: unknown) =>
  typeof v === "string" && v.trim() === "" ? null : v;

const optionalText = (max = 200) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable());

/** Fecha civil de un <input type="date">. */
const civilDateField = (label: string) =>
  z.preprocess(
    (v) => (typeof v === "string" ? fromDateInput(v) : v),
    z.date({ message: `${label} es obligatoria.` }),
  );

const optionalCivilDate = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? fromDateInput(v) : null),
  z.date().nullable(),
);

/** Porcentaje escrito por el operador ("8", "8,5") a fraccion (0.08, 0.085). */
const percentToRate = (label: string, max = 100) =>
  z.preprocess(
    (v) => {
      if (typeof v !== "string" || v.trim() === "") return null;
      const n = Number(v.replace(",", "."));
      return Number.isFinite(n) ? n : v;
    },
    z
      .number()
      .min(0, `${label} no puede ser negativo.`)
      .max(max, `${label} no puede superar ${max}.`)
      .nullable(),
  );

export const leaseSchema = z
  .object({
    unitId: z.string().min(1, "Elegi la unidad que se alquila."),

    startDate: civilDateField("La fecha de inicio"),
    endDate: civilDateField("La fecha de fin"),
    moveInDate: optionalCivilDate,

    /** Alquiler inicial, como lo escribe el operador. */
    rent: z.string().min(1, "Ingresa el alquiler inicial."),
    /**
     * Enum y no texto libre: la moneda del contrato se copia tal cual a cada
     * cuota y a cada cobro, asi que un post adulterado con "USD" dejaria
     * importes en pesos etiquetados en dolares (y cualquier otro string
     * directamente romperia los totales por moneda).
     */
    currency: z.enum(CURRENCIES).default("ARS"),

    // --- Ajuste ------------------------------------------------------------
    adjustmentIndex: z.enum(INDEX_KINDS),
    adjustmentMonths: z.coerce
      .number()
      .int()
      .min(1, "La frecuencia minima es un mes.")
      .max(60),
    /** Solo si adjustmentIndex = FIXED_PCT. */
    adjustmentFixedPct: percentToRate("El porcentaje de ajuste"),

    // --- Cobranza ----------------------------------------------------------
    dueDay: z.coerce
      .number()
      .int()
      .min(1, "El dia de vencimiento va de 1 a 31.")
      .max(31, "El dia de vencimiento va de 1 a 31."),
    graceDays: z.coerce.number().int().min(0).max(60),
    /** Tasa punitoria DIARIA, en porcentaje ("0,1" = 0,1% por dia). */
    punitiveRatePct: percentToRate("La tasa punitoria", 10),

    // --- Honorarios --------------------------------------------------------
    commissionRatePct: percentToRate("Los honorarios", 50),
    commissionMode: z.enum(COMMISSION_MODES),
    commissionFixed: optionalText(30),

    // --- Garantia ----------------------------------------------------------
    deposit: optionalText(30),
    depositMonths: z.coerce.number().int().min(0).max(12),
    guaranteeKind: z.preprocess(emptyToNull, z.enum(GUARANTEE_KINDS).nullable()),
    guaranteeNotes: optionalText(500),

    rentIncludesExpensas: z.coerce.boolean(),
    notes: optionalText(2000),
  })
  .superRefine((data, ctx) => {
    if (data.endDate <= data.startDate) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "La fecha de fin tiene que ser posterior a la de inicio.",
      });
    }

    const rentCents = parseAmount(data.rent);
    if (rentCents === null || rentCents <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["rent"],
        message: "El alquiler tiene que ser un importe mayor a cero.",
      });
    }

    if (data.adjustmentIndex === "FIXED_PCT" && data.adjustmentFixedPct === null) {
      ctx.addIssue({
        code: "custom",
        path: ["adjustmentFixedPct"],
        message: "Indica el porcentaje pactado para cada ajuste.",
      });
    }

    if (data.commissionMode === "FIXED") {
      const fixed = data.commissionFixed
        ? parseAmount(data.commissionFixed)
        : null;
      if (fixed === null || fixed <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["commissionFixed"],
          message: "Con honorarios fijos hace falta el importe mensual.",
        });
      }
    } else if (data.commissionRatePct === null) {
      ctx.addIssue({
        code: "custom",
        path: ["commissionRatePct"],
        message: "Indica el porcentaje de honorarios.",
      });
    }

    if (data.deposit) {
      const cents = parseAmount(data.deposit);
      if (cents === null || cents < 0) {
        ctx.addIssue({
          code: "custom",
          path: ["deposit"],
          message: "El deposito no es un importe valido.",
        });
      }
    }

    if (data.moveInDate && data.moveInDate < data.startDate) {
      ctx.addIssue({
        code: "custom",
        path: ["moveInDate"],
        message: "La entrega de llaves no puede ser anterior al inicio.",
      });
    }

    // Un contrato de menos de un mes no tiene periodo que devengar.
    const days =
      (data.endDate.getTime() - data.startDate.getTime()) / 86_400_000;
    if (days < 28) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "El contrato tiene que durar al menos un mes.",
      });
    }
  });

export type LeaseInput = z.infer<typeof leaseSchema>;

// ---------------------------------------------------------------------------
//  PARTES Y CONCEPTOS
// ---------------------------------------------------------------------------

export interface PartyRow {
  contactId: string;
  role: string;
}

export interface PartyValidation {
  ok: boolean;
  rows: { contactId: string; role: string; isPrimary: boolean }[];
  error?: string;
}

/**
 * Valida las partes del contrato.
 *
 * Al menos un inquilino es obligatorio: un contrato sin inquilino no tiene a
 * quien facturarle. El primer inquilino queda marcado como principal, que es a
 * quien se le emiten los avisos; la responsabilidad sigue siendo solidaria.
 */
export function validateParties(rows: PartyRow[]): PartyValidation {
  const cleaned = rows.filter((r) => r.contactId && r.role);

  const tenants = cleaned.filter((r) => r.role === "TENANT");
  if (tenants.length === 0) {
    return {
      ok: false,
      rows: [],
      error: "El contrato necesita al menos un inquilino.",
    };
  }

  const seen = new Set<string>();
  for (const row of cleaned) {
    const key = `${row.contactId}|${row.role}`;
    if (seen.has(key)) {
      return {
        ok: false,
        rows: [],
        error: "Hay una persona repetida con el mismo rol.",
      };
    }
    seen.add(key);
  }

  let primaryAssigned = false;
  const result = cleaned.map((row) => {
    const isPrimary = row.role === "TENANT" && !primaryAssigned;
    if (isPrimary) primaryAssigned = true;
    return { contactId: row.contactId, role: row.role, isPrimary };
  });

  return { ok: true, rows: result };
}

export function readPartyRows(formData: FormData): PartyRow[] {
  const rows: PartyRow[] = [];
  let i = 0;

  for (;;) {
    const contactId = formData.get(`party_${i}_contactId`);
    const role = formData.get(`party_${i}_role`);
    if (contactId === null && role === null) break;

    rows.push({
      contactId: typeof contactId === "string" ? contactId : "",
      role: typeof role === "string" ? role : "TENANT",
    });

    i++;
    if (i > 30) break;
  }

  return rows;
}

export interface ChargeRow {
  kind: string;
  label: string;
  amount: string;
  payableTo: string;
}

export interface ChargeValidation {
  ok: boolean;
  rows: { kind: string; label: string; amountCents: number; payableTo: string }[];
  error?: string;
}

/** Valida los conceptos que se facturan todos los meses ademas del alquiler. */
export function validateCharges(rows: ChargeRow[]): ChargeValidation {
  const cleaned = rows.filter((r) => r.kind && r.amount.trim() !== "");
  const result: ChargeValidation["rows"] = [];

  for (const row of cleaned) {
    if (!(CHARGE_KINDS as readonly string[]).includes(row.kind)) {
      return { ok: false, rows: [], error: `Concepto invalido: ${row.kind}.` };
    }
    if (!(PAYABLE_TO as readonly string[]).includes(row.payableTo)) {
      return { ok: false, rows: [], error: "Destinatario invalido." };
    }

    const amountCents = parseAmount(row.amount);
    if (amountCents === null || amountCents < 0) {
      return {
        ok: false,
        rows: [],
        error: `El importe de "${row.label || row.kind}" no es valido.`,
      };
    }

    result.push({
      kind: row.kind,
      label: row.label.trim() || row.kind,
      amountCents,
      payableTo: row.payableTo,
    });
  }

  return { ok: true, rows: result };
}

export function readChargeRows(formData: FormData): ChargeRow[] {
  const rows: ChargeRow[] = [];
  let i = 0;

  for (;;) {
    const kind = formData.get(`charge_${i}_kind`);
    const amount = formData.get(`charge_${i}_amount`);
    if (kind === null && amount === null) break;

    rows.push({
      kind: typeof kind === "string" ? kind : "",
      label: String(formData.get(`charge_${i}_label`) ?? ""),
      amount: typeof amount === "string" ? amount : "",
      payableTo: String(formData.get(`charge_${i}_payableTo`) ?? "THIRD_PARTY"),
    });

    i++;
    if (i > 30) break;
  }

  return rows;
}
