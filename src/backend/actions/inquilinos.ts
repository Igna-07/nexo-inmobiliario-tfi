"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole, requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { hashPassword } from "@/backend/auth/password";
import { generatePin } from "@/backend/auth/pin";
import { DOC_TYPES, SALES_ROLES } from "@/shared/domain/enums";
import { buildDisplayName } from "@/shared/validation/contact";

/**
 * Alta de inquilinos y manejo de su PIN.
 *
 * El alta deja dos cosas listas de una: la ficha de la persona y el
 * departamento al que va. El contrato se carga despues, en su pantalla, que es
 * donde viven el alquiler, el ajuste y la cobranza; aca no se duplica nada de
 * eso.
 */

export interface TenantState {
  error?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
  ok?: boolean;
  /** Se muestra una sola vez, al crear el acceso. */
  pin?: string;
  contactId?: string;
  unitId?: string;
  unitName?: string;
}

const tenantSchema = z.object({
  firstName: z.string().trim().min(1, "Falta el nombre."),
  lastName: z.string().trim().min(1, "Falta el apellido."),
  docType: z.enum(DOC_TYPES).default("DNI"),
  docNumber: z.string().trim().min(6, "El documento es muy corto."),
  phone: z.string().trim().optional(),
  email: z.email("El email no parece valido.").optional().or(z.literal("")),
  unitId: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

function keptValues(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

/**
 * Crea el inquilino y, si se eligio departamento, lo deja listo para el
 * contrato. El acceso al portal viene marcado: un inquilino sin acceso vuelve
 * a llamar por telefono para preguntar cuanto debe.
 */
export async function createTenantAction(
  _prev: TenantState,
  formData: FormData,
): Promise<TenantState> {
  const session = await requireRole(...SALES_ROLES);

  const parsed = tenantSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Revisa los campos marcados.", fieldErrors, values: keptValues(formData) };
  }

  const data = parsed.data;
  const wantsAccess = formData.get("portalAccess") === "on";
  const digits = data.docNumber.replace(/\D/g, "");

  // Mismo documento = misma persona. Evita la ficha duplicada que despues
  // aparece dos veces en cobranzas.
  const duplicate = await db.contact.findFirst({
    where: { orgId: session.orgId, docNumber: { in: [data.docNumber, digits] } },
    select: { id: true, displayName: true },
  });
  if (duplicate) {
    return {
      error: `Ya existe una ficha con ese documento: ${duplicate.displayName}. Abrila y asignale el departamento desde ahi.`,
      fieldErrors: { docNumber: "Documento ya cargado." },
      values: keptValues(formData),
    };
  }

  // La unidad tiene que ser de esta inmobiliaria y estar libre.
  let unit: { id: string; label: string; propertyName: string } | null = null;
  if (data.unitId) {
    const found = await db.unit.findFirst({
      where: { id: data.unitId, orgId: session.orgId },
      select: {
        id: true,
        label: true,
        property: { select: { name: true } },
        leases: {
          where: { status: { in: ["DRAFT", "ACTIVE", "ENDING"] } },
          select: { number: true },
          take: 1,
        },
      },
    });
    if (!found) {
      return {
        error: "El departamento elegido no existe.",
        fieldErrors: { unitId: "Elegi otro." },
        values: keptValues(formData),
      };
    }
    if (found.leases.length > 0) {
      return {
        error: `Ese departamento ya tiene el contrato ${found.leases[0]!.number} vigente. Elegi otro o termina ese contrato primero.`,
        fieldErrors: { unitId: "Ocupado." },
        values: keptValues(formData),
      };
    }
    unit = { id: found.id, label: found.label, propertyName: found.property.name };
  }

  const displayName = buildDisplayName({
    kind: "PERSON",
    firstName: data.firstName,
    lastName: data.lastName,
    companyName: null,
  });

  const email = data.email?.trim() || null;
  if (wantsAccess && !email) {
    return {
      error:
        "Para darle acceso al portal hace falta un email: es por donde recupera la cuenta si pierde el PIN.",
      fieldErrors: { email: "Necesario para el acceso." },
      values: keptValues(formData),
    };
  }

  const pin = wantsAccess ? generatePin() : null;

  const contact = await db.$transaction(async (tx) => {
    const created = await tx.contact.create({
      data: {
        orgId: session.orgId,
        kind: "PERSON",
        firstName: data.firstName,
        lastName: data.lastName,
        displayName,
        docType: data.docType,
        docNumber: data.docNumber,
        phone: data.phone || null,
        email,
        notes: data.notes || null,
        isTenant: true,
      },
      select: { id: true },
    });

    if (pin && email) {
      // Nace con el PIN y con una contrasena al azar que nadie conoce: el
      // camino de entrada es el PIN, y si alguna vez hace falta la contrasena
      // se restablece desde la ficha del contacto.
      await tx.user.create({
        data: {
          orgId: session.orgId,
          email: email.toLowerCase(),
          passwordHash: await hashPassword(generatePin() + generatePin()),
          fullName: displayName,
          role: "TENANT",
          contactId: created.id,
          pinHash: await hashPassword(pin),
          pinSetAt: new Date(),
          pinMustChange: true,
        },
      });
    }

    return created;
  });

  revalidatePath("/inquilinos");
  revalidatePath("/contactos");

  return {
    ok: true,
    contactId: contact.id,
    unitId: unit?.id,
    unitName: unit ? `${unit.propertyName} ${unit.label}` : undefined,
    pin: pin ?? undefined,
  };
}

/**
 * Genera un PIN nuevo: para el que lo perdio y para el que ya tenia ficha pero
 * no tenia acceso. El anterior deja de valer en el momento.
 */
export async function resetPinAction(
  _prev: TenantState,
  formData: FormData,
): Promise<TenantState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const contactId = String(formData.get("contactId") ?? "");
  if (!contactId) return { error: "Falta el inquilino." };

  const contact = await db.contact.findFirst({
    where: { id: contactId, orgId: session.orgId },
    select: {
      id: true,
      displayName: true,
      email: true,
      docNumber: true,
      user: { select: { id: true } },
    },
  });
  if (!contact) return { error: "No existe el inquilino." };
  if (!contact.docNumber) {
    return { error: "Cargale el documento primero: es con lo que entra al portal." };
  }

  const pin = generatePin();
  const pinData = {
    pinHash: await hashPassword(pin),
    pinSetAt: new Date(),
    pinMustChange: true,
  };

  if (contact.user) {
    await db.user.update({ where: { id: contact.user.id }, data: pinData });
  } else {
    if (!contact.email) {
      return { error: "Cargale un email primero: es por donde recupera la cuenta si pierde el PIN." };
    }
    await db.user.create({
      data: {
        orgId: session.orgId,
        email: contact.email.toLowerCase(),
        passwordHash: await hashPassword(generatePin() + generatePin()),
        fullName: contact.displayName,
        role: "TENANT",
        contactId: contact.id,
        ...pinData,
      },
    });
  }

  revalidatePath("/inquilinos");
  return { ok: true, pin, contactId: contact.id };
}

/** Marca o desmarca a un contacto como inquilino desde la lista. */
export async function markAsTenantAction(
  _prev: TenantState,
  formData: FormData,
): Promise<TenantState> {
  const session = await requireStaff();

  const contactId = String(formData.get("contactId") ?? "");
  const value = formData.get("isTenant") === "on";
  if (!contactId) return { error: "Falta el contacto." };

  const updated = await db.contact.updateMany({
    where: { id: contactId, orgId: session.orgId },
    data: { isTenant: value },
  });
  if (updated.count === 0) return { error: "No existe el contacto." };

  revalidatePath("/inquilinos");
  return { ok: true };
}
