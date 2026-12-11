"use server";

import { appUrl } from "@/backend/utils/app-url";
import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { emailEnabled, sendEmail } from "@/backend/integrations/email";
import { requireRole, requireStaff, revokeSessionsNow } from "@/backend/auth/auth";
import { hashPassword } from "@/backend/auth/password";
import { db } from "@/backend/database/db";
import {
  buildDisplayName,
  contactSchema,
  formatCuit,
} from "@/shared/validation/contact";

/**
 * Alta y edicion de contactos.
 *
 * El estado que devuelven incluye `fieldErrors` para poder marcar el campo
 * exacto que falla: un formulario de veinte campos que dice "hay un error"
 * arriba de todo obliga al operador a buscarlo a ojo.
 */
export interface ContactFormState {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  /** Valores enviados, para repoblar el formulario si algo falla. */
  values?: Record<string, string>;
}

function readForm(formData: FormData) {
  const raw: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") raw[key] = value;
  }
  // Los checkboxes ausentes no llegan en el FormData.
  for (const flag of ["isOwner", "isTenant", "isGuarantor", "isVendor"]) {
    raw[flag] = formData.get(flag) === "on" || formData.get(flag) === "true";
  }
  return raw;
}

function keptValues(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

async function persist(
  orgId: string,
  formData: FormData,
  contactId: string | null,
): Promise<ContactFormState> {
  const parsed = contactSchema.safeParse(readForm(formData));

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return {
      error: "Revisa los campos marcados.",
      fieldErrors,
      values: keptValues(formData),
    };
  }

  const data = parsed.data;

  const docNumber =
    data.docNumber && (data.docType === "CUIT" || data.docType === "CUIL")
      ? formatCuit(data.docNumber)
      : data.docNumber;

  const payload = {
    kind: data.kind,
    firstName: data.firstName,
    lastName: data.lastName,
    companyName: data.companyName,
    displayName: buildDisplayName(data),
    docType: data.docType,
    docNumber,
    taxStatus: data.taxStatus,
    email: data.email,
    phone: data.phone,
    altPhone: data.altPhone,
    addressLine: data.addressLine,
    city: data.city,
    province: data.province,
    postalCode: data.postalCode,
    isOwner: data.isOwner,
    isTenant: data.isTenant,
    isGuarantor: data.isGuarantor,
    isVendor: data.isVendor,
    bankName: data.bankName,
    bankCbu: data.bankCbu?.replace(/\D/g, "") ?? null,
    bankAlias: data.bankAlias,
    bankHolder: data.bankHolder,
    notes: data.notes,
  };

  // Duplicado por documento: no se bloquea con una restriccion en la base
  // porque hay contactos legitimos sin documento, pero se avisa antes de crear
  // una segunda ficha de la misma persona, que despues es un dolor de cabeza
  // para unificar.
  if (docNumber) {
    const duplicate = await db.contact.findFirst({
      where: {
        orgId,
        docNumber,
        ...(contactId ? { NOT: { id: contactId } } : {}),
      },
      select: { id: true, displayName: true },
    });
    if (duplicate) {
      return {
        error: `Ya existe un contacto con ese documento: ${duplicate.displayName}.`,
        fieldErrors: { docNumber: "Documento ya registrado." },
        values: keptValues(formData),
      };
    }
  }

  let id = contactId;

  if (contactId) {
    const existing = await db.contact.findFirst({
      where: { id: contactId, orgId },
      select: { id: true },
    });
    if (!existing)
      return { error: "No existe el contacto que se quiere editar." };

    await db.contact.update({ where: { id: contactId }, data: payload });
  } else {
    const created = await db.contact.create({
      data: { orgId, ...payload },
      select: { id: true },
    });
    id = created.id;
  }

  revalidatePath("/contactos");
  revalidatePath(`/contactos/${id}`);
  revalidatePath("/tablero");

  redirect(`/contactos/${id}`);
}

export async function createContactAction(
  _prev: ContactFormState,
  formData: FormData,
): Promise<ContactFormState> {
  const session = await requireStaff();
  return persist(session.orgId, formData, null);
}

export async function updateContactAction(
  _prev: ContactFormState,
  formData: FormData,
): Promise<ContactFormState> {
  const session = await requireStaff();
  const contactId = String(formData.get("contactId") ?? "");
  if (!contactId) return { error: "Falta el contacto a editar." };
  return persist(session.orgId, formData, contactId);
}

/**
 * Baja de un contacto.
 *
 * Se niega si tiene vinculos: borrar un propietario con unidades a su nombre
 * dejaria liquidaciones huerfanas. El modelo ya lo impide con `onDelete:
 * Restrict`, pero conviene dar el motivo concreto en vez de un error de base.
 */
export async function deleteContactAction(
  _prev: ContactFormState,
  formData: FormData,
): Promise<ContactFormState> {
  const session = await requireStaff();
  const contactId = String(formData.get("contactId") ?? "");
  if (!contactId) return { error: "Falta el contacto." };

  const contact = await db.contact.findFirst({
    where: { id: contactId, orgId: session.orgId },
    select: {
      displayName: true,
      _count: {
        select: {
          ownerships: true,
          leaseParties: true,
          settlements: true,
          payments: true,
        },
      },
    },
  });

  if (!contact) return { error: "No existe el contacto." };

  const links: string[] = [];
  if (contact._count.ownerships > 0)
    links.push(`${contact._count.ownerships} unidad(es) a su nombre`);
  if (contact._count.leaseParties > 0)
    links.push(`${contact._count.leaseParties} contrato(s)`);
  if (contact._count.settlements > 0)
    links.push(`${contact._count.settlements} liquidacion(es)`);
  if (contact._count.payments > 0)
    links.push(`${contact._count.payments} cobro(s)`);

  if (links.length > 0) {
    return {
      error: `No se puede eliminar a ${contact.displayName}: tiene ${links.join(", ")}. Desvinculalo primero.`,
    };
  }

  await db.contact.delete({ where: { id: contactId } });
  revalidatePath("/contactos");
  redirect("/contactos");
}

// ---------------------------------------------------------------------------
//  ACCESO AL PORTAL (D21)
// ---------------------------------------------------------------------------

/**
 * Alta, restablecimiento y baja de usuarios de portal desde la interfaz.
 *
 * Solo ADMIN y MANAGER: quien crea un usuario de portal le da a un tercero
 * acceso a datos de cuenta corriente, y eso no es algo que un agente deba
 * poder hacer solo.
 *
 * La contrasena temporal se muestra en pantalla UNA sola vez y, si la
 * inmobiliaria tiene el email configurado, tambien se le manda al usuario. No
 * queda guardada en ningun lado en texto plano: por eso el email sale directo
 * y no por la cola de mensajes, que guarda el cuerpo de cada aviso.
 */
export interface PortalAccessState {
  ok?: boolean;
  error?: string;
  tempPassword?: string;
  email?: string;
  /** Resultado del envio por email: null si el email no esta configurado. */
  emailed?: { ok: boolean; error?: string } | null;
}

/** Manda la contrasena temporal al usuario, si la inmobiliaria tiene email. */
async function emailTempPassword(
  orgId: string,
  to: string,
  tempPassword: string,
): Promise<PortalAccessState["emailed"]> {
  if (!(await emailEnabled(orgId))) return null;
  const loginUrl = `${await appUrl()}/login`;
  const result = await sendEmail(orgId, {
    to,
    subject: "Tu acceso al portal",
    text:
      `Hola. Ya podes entrar al portal para ver tu cuenta, tus pagos y tus liquidaciones.

` +
      `Entrá en ${loginUrl}
Usuario: ${to}
Contraseña temporal: ${tempPassword}

` +
      `Al entrar, cambiala por una propia desde "Cambiar contraseña".`,
  });
  return { ok: result.ok, error: result.error };
}

/** Alfabeto sin caracteres ambiguos (0/O, 1/l/I): se dicta por telefono. */
const TEMP_PASSWORD_ALPHABET =
  "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

function generateTempPassword(length = 12): string {
  // randomInt y no un byte modulo el alfabeto: el modulo sesga hacia las
  // primeras letras.
  let out = "";
  for (let i = 0; i < length; i++) {
    out += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return out;
}

export async function grantPortalAccessAction(
  _prev: PortalAccessState,
  formData: FormData,
): Promise<PortalAccessState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const contactId = String(formData.get("contactId") ?? "");
  const role = String(formData.get("role") ?? "");
  if (!contactId) return { error: "Falta el contacto." };
  if (role !== "TENANT" && role !== "LANDLORD") {
    return { error: "Elegi si el acceso es como inquilino o propietario." };
  }

  const contact = await db.contact.findFirst({
    where: { id: contactId, orgId: session.orgId },
    select: {
      id: true,
      displayName: true,
      email: true,
      phone: true,
      isTenant: true,
      isOwner: true,
      user: { select: { id: true } },
    },
  });
  if (!contact) return { error: "No existe el contacto." };
  if (contact.user)
    return { error: "Este contacto ya tiene un usuario de portal." };
  if (!contact.email) {
    return {
      error:
        "El contacto no tiene email cargado. Agregaselo primero desde Editar.",
    };
  }
  if (role === "TENANT" && !contact.isTenant) {
    return { error: "El contacto no esta marcado como inquilino." };
  }
  if (role === "LANDLORD" && !contact.isOwner) {
    return { error: "El contacto no esta marcado como propietario." };
  }

  const email = contact.email.trim().toLowerCase();
  const existing = await db.user.findFirst({
    where: { orgId: session.orgId, email },
    select: { id: true },
  });
  if (existing) {
    return {
      error: `Ya existe un usuario con el email ${email} en esta organizacion.`,
    };
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);

  await db.user.create({
    data: {
      orgId: session.orgId,
      email,
      passwordHash,
      fullName: contact.displayName,
      phone: contact.phone,
      role,
      contactId: contact.id,
    },
  });

  revalidatePath(`/contactos/${contactId}`);
  revalidatePath("/contratos", "layout");
  const emailed = await emailTempPassword(session.orgId, email, tempPassword);
  return { ok: true, tempPassword, email, emailed };
}

export async function resetPortalPasswordAction(
  _prev: PortalAccessState,
  formData: FormData,
): Promise<PortalAccessState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { error: "Falta el usuario." };

  const user = await db.user.findFirst({
    // Solo usuarios de portal: sin este filtro, un gerente podria restablecer
    // la contrasena de un administrador y quedarse con su cuenta.
    where: {
      id: userId,
      orgId: session.orgId,
      role: { in: ["TENANT", "LANDLORD"] },
    },
    select: { id: true, email: true, contactId: true },
  });
  if (!user) return { error: "No existe el usuario." };

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash, sessionsRevokedAt: revokeSessionsNow() },
  });

  if (user.contactId) revalidatePath(`/contactos/${user.contactId}`);
  const emailed = await emailTempPassword(session.orgId, user.email, tempPassword);
  return { ok: true, tempPassword, email: user.email, emailed };
}

export async function deactivatePortalAccessAction(
  _prev: PortalAccessState,
  formData: FormData,
): Promise<PortalAccessState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { error: "Falta el usuario." };

  const user = await db.user.findFirst({
    where: {
      id: userId,
      orgId: session.orgId,
      role: { in: ["TENANT", "LANDLORD"] },
    },
    select: { id: true, contactId: true },
  });
  if (!user) return { error: "No existe el usuario." };

  await db.user.update({
    where: { id: user.id },
    data: { isActive: false, sessionsRevokedAt: revokeSessionsNow() },
  });

  if (user.contactId) revalidatePath(`/contactos/${user.contactId}`);
  return { ok: true };
}

/**
 * Vuelve a habilitar un acceso de portal dado de baja.
 *
 * Faltaba, y la baja era definitiva: el usuario queda creado, asi que
 * `grantPortalAccessAction` se niega ("ya tiene un usuario de portal") y un
 * clic en "Desactivar" dejaba al inquilino afuera para siempre.
 *
 * Reactivar NO revive la contrasena vieja: se genera una temporal nueva y se
 * cortan las sesiones. Entre la baja y el alta pudo pasar cualquier cosa con
 * la anterior, y el motivo de la baja pudo ser justamente que se filtro.
 */
export async function reactivatePortalAccessAction(
  _prev: PortalAccessState,
  formData: FormData,
): Promise<PortalAccessState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { error: "Falta el usuario." };

  const user = await db.user.findFirst({
    where: {
      id: userId,
      orgId: session.orgId,
      role: { in: ["TENANT", "LANDLORD"] },
    },
    select: { id: true, email: true, contactId: true, isActive: true },
  });
  if (!user) return { error: "No existe el usuario." };
  if (user.isActive) return { error: "El acceso ya estaba activo." };

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  await db.user.update({
    where: { id: user.id },
    data: {
      isActive: true,
      passwordHash,
      sessionsRevokedAt: revokeSessionsNow(),
    },
  });

  if (user.contactId) revalidatePath(`/contactos/${user.contactId}`);
  const emailed = await emailTempPassword(session.orgId, user.email, tempPassword);
  return { ok: true, tempPassword, email: user.email, emailed };
}
