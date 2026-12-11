import { z } from "zod";
import {
  PROPERTY_KINDS,
  UNIT_KINDS,
  UNIT_STATUSES,
} from "@/shared/domain/enums";
import { parseAmount } from "@/shared/utils/money";

/**
 * Validacion de inmuebles, unidades y titularidad.
 *
 * Mismo patron que `contact.ts`: se valida en el servidor, dentro de la Server
 * Action, y se devuelven errores por campo.
 */

const emptyToNull = (v: unknown) =>
  typeof v === "string" && v.trim() === "" ? null : v;

const optionalText = (max = 200) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable());

/** Numero opcional que llega como texto del formulario. */
const optionalNumber = (min: number, max: number) =>
  z.preprocess((v) => {
    if (typeof v !== "string" || v.trim() === "") return null;
    const n = Number(v.replace(",", "."));
    return Number.isFinite(n) ? n : v;
  }, z.number().min(min).max(max).nullable());

const optionalInt = (min: number, max: number) =>
  z.preprocess((v) => {
    if (typeof v !== "string" || v.trim() === "") return null;
    const n = Number(v);
    return Number.isInteger(n) ? n : v;
  }, z.number().int().min(min).max(max).nullable());

// ---------------------------------------------------------------------------
//  INMUEBLE
// ---------------------------------------------------------------------------

export const propertySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "El nombre es obligatorio.")
    .max(160),
  kind: z.enum(PROPERTY_KINDS),
  addressLine: z
    .string()
    .trim()
    .min(2, "La direccion es obligatoria.")
    .max(200),
  addressNumber: optionalText(20),
  neighborhood: optionalText(80),
  city: z.string().trim().min(2, "La ciudad es obligatoria.").max(80),
  province: optionalText(80),
  postalCode: optionalText(20),

  latitude: optionalNumber(-90, 90),
  longitude: optionalNumber(-180, 180),

  hoaName: optionalText(160),
  hoaContact: optionalText(160),
  notes: optionalText(2000),
});

export type PropertyInput = z.infer<typeof propertySchema>;

// ---------------------------------------------------------------------------
//  UNIDAD
// ---------------------------------------------------------------------------

export const unitSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, "La identificacion de la unidad es obligatoria.")
      .max(40),
    kind: z.enum(UNIT_KINDS),
    status: z.enum(UNIT_STATUSES),

    rooms: optionalInt(0, 60),
    bedrooms: optionalInt(0, 40),
    bathrooms: optionalInt(0, 30),
    floor: optionalText(20),

    areaTotalM2: optionalNumber(0, 100_000),
    areaCoveredM2: optionalNumber(0, 100_000),

    hasGarage: z.coerce.boolean(),
    furnished: z.coerce.boolean(),
    petsAllowed: z.coerce.boolean(),
    amenities: optionalText(500),

    /** Precio de lista para publicacion, como lo escribe el operador. */
    listPrice: optionalText(30),
    cadastralId: optionalText(60),
    notes: optionalText(2000),
  })
  .superRefine((data, ctx) => {
    // La superficie cubierta no puede superar la total: es un error de carga
    // que despues distorsiona cualquier calculo de precio por metro.
    if (
      data.areaTotalM2 !== null &&
      data.areaCoveredM2 !== null &&
      data.areaCoveredM2 > data.areaTotalM2
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["areaCoveredM2"],
        message: "La superficie cubierta no puede superar la total.",
      });
    }

    if (
      data.bedrooms !== null &&
      data.rooms !== null &&
      data.bedrooms > data.rooms
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["bedrooms"],
        message: "Los dormitorios no pueden superar la cantidad de ambientes.",
      });
    }

    if (data.listPrice) {
      const cents = parseAmount(data.listPrice);
      if (cents === null || cents < 0) {
        ctx.addIssue({
          code: "custom",
          path: ["listPrice"],
          message: "El precio de lista no es un numero valido.",
        });
      }
    }
  });

export type UnitInput = z.infer<typeof unitSchema>;

// ---------------------------------------------------------------------------
//  TITULARIDAD
// ---------------------------------------------------------------------------

export interface OwnershipRow {
  ownerId: string;
  /** Porcentaje tal como lo escribe el operador: "50", "33,33". */
  sharePct: string;
}

export interface OwnershipValidation {
  ok: boolean;
  /** Fracciones normalizadas (0..1) listas para guardar. */
  rows: { ownerId: string; share: number }[];
  error?: string;
}

/**
 * Valida el reparto de titularidad de una unidad.
 *
 * REGLA DEL DOMINIO: las fracciones tienen que sumar exactamente 1. Si sumaran
 * menos, habria una parte del alquiler que no se le liquida a nadie; si sumaran
 * mas, se rendiria mas plata de la que entro. La liquidacion depende de esto
 * (`distribute()` reparte el bruto cobrado segun estas fracciones), asi que el
 * control va aca y no en la pantalla.
 *
 * Se acepta una tolerancia de una centesima de punto porcentual para poder
 * cargar 33,33 / 33,33 / 33,34 sin pelear con el formulario. El redondeo fino
 * lo resuelve `distribute()` al liquidar, que garantiza que las partes sumen el
 * total al centavo.
 */
export function validateOwnership(
  rows: OwnershipRow[],
): OwnershipValidation {
  const cleaned = rows.filter((r) => r.ownerId && r.sharePct.trim() !== "");

  if (cleaned.length === 0) {
    // Una unidad sin titular es valida: se puede cargar el inmueble antes de
    // saber quien es el dueño, o administrar una unidad de la propia agencia.
    return { ok: true, rows: [] };
  }

  const parsed: { ownerId: string; share: number }[] = [];

  for (const row of cleaned) {
    const pct = Number(row.sharePct.replace(",", "."));
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return {
        ok: false,
        rows: [],
        error: `El porcentaje "${row.sharePct}" no es valido. Tiene que estar entre 0 y 100.`,
      };
    }
    parsed.push({ ownerId: row.ownerId, share: pct / 100 });
  }

  const duplicates = parsed.length !== new Set(parsed.map((p) => p.ownerId)).size;
  if (duplicates) {
    return {
      ok: false,
      rows: [],
      error: "Hay un propietario repetido. Sumale el porcentaje en una sola fila.",
    };
  }

  const total = parsed.reduce((acc, p) => acc + p.share, 0);
  const TOLERANCE = 0.0001; // una centesima de punto porcentual

  if (Math.abs(total - 1) > TOLERANCE) {
    return {
      ok: false,
      rows: [],
      error: `Los porcentajes suman ${(total * 100).toFixed(2)}% y tienen que sumar 100%.`,
    };
  }

  return { ok: true, rows: parsed };
}

/** Lee las filas de titularidad de un FormData con campos indexados. */
export function readOwnershipRows(formData: FormData): OwnershipRow[] {
  const rows: OwnershipRow[] = [];
  let i = 0;

  for (;;) {
    const ownerId = formData.get(`ownership_${i}_ownerId`);
    const sharePct = formData.get(`ownership_${i}_sharePct`);
    if (ownerId === null && sharePct === null) break;

    rows.push({
      ownerId: typeof ownerId === "string" ? ownerId : "",
      sharePct: typeof sharePct === "string" ? sharePct : "",
    });

    i++;
    if (i > 50) break; // corte de seguridad
  }

  return rows;
}
