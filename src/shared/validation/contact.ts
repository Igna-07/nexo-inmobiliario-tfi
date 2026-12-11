import { z } from "zod";
import {
  CONTACT_KINDS,
  DOC_TYPES,
  TAX_STATUSES,
} from "@/shared/domain/enums";

/**
 * Validacion de la ficha de contacto.
 *
 * Se valida en el servidor, dentro de la Server Action, y no solo con los
 * atributos del formulario: `required` en un input es una ayuda para el usuario,
 * no un control. Una Server Action es un endpoint y hay que tratarla como tal.
 *
 * Los campos opcionales usan `emptyToNull` porque un formulario HTML manda
 * cadena vacia, no `undefined`, y guardar "" en vez de NULL rompe despues las
 * consultas por campo ausente.
 */

const emptyToNull = (v: unknown) =>
  typeof v === "string" && v.trim() === "" ? null : v;

const optionalText = (max = 200) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable());

/**
 * Valida el digito verificador de un CUIT/CUIL argentino.
 *
 * Se valida de verdad y no solo la longitud: un CUIT mal tipeado que entra al
 * sistema reaparece meses despues en una factura electronica rechazada por
 * ARCA, y para entonces ya nadie se acuerda de donde salio.
 */
export function isValidCuit(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce(
    (acc, w, i) => acc + w * Number(digits[i]),
    0,
  );

  const remainder = 11 - (sum % 11);
  const check = remainder === 11 ? 0 : remainder === 10 ? 9 : remainder;

  return check === Number(digits[10]);
}

/** Normaliza un CUIT a 20-12345678-9. */
export function formatCuit(value: string): string {
  const d = value.replace(/\D/g, "");
  if (d.length !== 11) return value;
  return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
}

export const contactSchema = z
  .object({
    kind: z.enum(CONTACT_KINDS),
    firstName: optionalText(80),
    lastName: optionalText(80),
    companyName: optionalText(160),

    docType: z.preprocess(
      emptyToNull,
      z.enum(DOC_TYPES).nullable(),
    ),
    docNumber: optionalText(40),
    taxStatus: z.preprocess(
      emptyToNull,
      z.enum(TAX_STATUSES).nullable(),
    ),

    email: z.preprocess(
      emptyToNull,
      z.string().trim().email("El email no tiene un formato valido.").nullable(),
    ),
    phone: optionalText(40),
    altPhone: optionalText(40),

    addressLine: optionalText(200),
    city: optionalText(80),
    province: optionalText(80),
    postalCode: optionalText(20),

    isOwner: z.coerce.boolean(),
    isTenant: z.coerce.boolean(),
    isGuarantor: z.coerce.boolean(),
    isVendor: z.coerce.boolean(),

    bankName: optionalText(80),
    bankCbu: optionalText(30),
    bankAlias: optionalText(40),
    bankHolder: optionalText(120),

    notes: optionalText(2000),
  })
  .superRefine((data, ctx) => {
    // Una persona necesita apellido; una empresa, razon social.
    if (data.kind === "PERSON" && !data.lastName) {
      ctx.addIssue({
        code: "custom",
        path: ["lastName"],
        message: "El apellido es obligatorio.",
      });
    }
    if (data.kind === "COMPANY" && !data.companyName) {
      ctx.addIssue({
        code: "custom",
        path: ["companyName"],
        message: "La razon social es obligatoria.",
      });
    }

    if (
      data.docNumber &&
      (data.docType === "CUIT" || data.docType === "CUIL") &&
      !isValidCuit(data.docNumber)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["docNumber"],
        message: "El digito verificador del CUIT/CUIL no es correcto.",
      });
    }

    if (data.docNumber && data.docType === "DNI") {
      const digits = data.docNumber.replace(/\D/g, "");
      if (digits.length < 7 || digits.length > 8) {
        ctx.addIssue({
          code: "custom",
          path: ["docNumber"],
          message: "Un DNI tiene 7 u 8 digitos.",
        });
      }
    }

    // El CBU argentino tiene 22 digitos y dos digitos verificadores propios.
    if (data.bankCbu) {
      const digits = data.bankCbu.replace(/\D/g, "");
      if (digits.length !== 22) {
        ctx.addIssue({
          code: "custom",
          path: ["bankCbu"],
          message: "El CBU tiene 22 digitos.",
        });
      }
    }

    if (
      !data.isOwner &&
      !data.isTenant &&
      !data.isGuarantor &&
      !data.isVendor
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["isOwner"],
        message: "Elegi al menos un rol para el contacto.",
      });
    }
  });

export type ContactInput = z.infer<typeof contactSchema>;

/**
 * Denominacion visible. Se calcula al guardar y se persiste para que los
 * listados y las busquedas no tengan que armarla en cada consulta.
 */
export function buildDisplayName(data: {
  kind: string;
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
}): string {
  if (data.kind === "COMPANY") return data.companyName?.trim() ?? "Sin nombre";

  const last = data.lastName?.trim() ?? "";
  const first = data.firstName?.trim() ?? "";

  if (last && first) return `${last}, ${first}`;
  return last || first || "Sin nombre";
}
