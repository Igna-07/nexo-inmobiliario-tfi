"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { parseAmount } from "@/shared/utils/money";
import { formatDate, fromDateInput, today } from "@/shared/utils/dates";
import { CURRENT_OWNERSHIP, SINCE_ALWAYS } from "@/backend/services/properties/ownership";
import { LIVE_LEASE_STATUSES, unitStatusError } from "@/backend/services/rentals/leases";
import {
  propertySchema,
  readOwnershipRows,
  unitSchema,
  validateOwnership,
} from "@/shared/validation/property";

export interface FormState {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
}

function readForm(formData: FormData, booleans: string[] = []) {
  const raw: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") raw[key] = value;
  }
  for (const flag of booleans) {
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

function collectFieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "_");
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

// ---------------------------------------------------------------------------
//  INMUEBLE
// ---------------------------------------------------------------------------

async function persistProperty(
  orgId: string,
  formData: FormData,
  propertyId: string | null,
): Promise<FormState> {
  const parsed = propertySchema.safeParse(readForm(formData));

  if (!parsed.success) {
    return {
      error: "Revisa los campos marcados.",
      fieldErrors: collectFieldErrors(parsed.error.issues),
      values: keptValues(formData),
    };
  }

  const data = parsed.data;
  let id = propertyId;

  if (propertyId) {
    const existing = await db.property.findFirst({
      where: { id: propertyId, orgId },
      select: { id: true },
    });
    if (!existing) return { error: "No existe el inmueble que se quiere editar." };

    await db.property.update({ where: { id: propertyId }, data });
  } else {
    const created = await db.property.create({
      data: { orgId, ...data },
      select: { id: true },
    });
    id = created.id;
  }

  revalidatePath("/inmuebles");
  revalidatePath(`/inmuebles/${id}`);
  revalidatePath("/tablero");

  redirect(`/inmuebles/${id}`);
}

export async function createPropertyAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireStaff();
  return persistProperty(session.orgId, formData, null);
}

export async function updatePropertyAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireStaff();
  const propertyId = String(formData.get("propertyId") ?? "");
  if (!propertyId) return { error: "Falta el inmueble a editar." };
  return persistProperty(session.orgId, formData, propertyId);
}

/**
 * Baja de un inmueble.
 *
 * Se niega si alguna unidad tiene contratos: borrarlo arrastraria en cascada
 * las unidades y dejaria contratos apuntando al vacio. El modelo protege la
 * relacion Lease -> Unit con `Restrict`, pero conviene explicar el motivo.
 */
export async function deletePropertyAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireStaff();
  const propertyId = String(formData.get("propertyId") ?? "");
  if (!propertyId) return { error: "Falta el inmueble." };

  const property = await db.property.findFirst({
    where: { id: propertyId, orgId: session.orgId },
    select: {
      name: true,
      units: { select: { _count: { select: { leases: true } } } },
    },
  });
  if (!property) return { error: "No existe el inmueble." };

  const withLeases = property.units.filter((u) => u._count.leases > 0).length;
  if (withLeases > 0) {
    return {
      error: `No se puede eliminar ${property.name}: ${withLeases} unidad(es) tienen contratos asociados.`,
    };
  }

  await db.property.delete({ where: { id: propertyId } });
  revalidatePath("/inmuebles");
  redirect("/inmuebles");
}

// ---------------------------------------------------------------------------
//  UNIDAD
// ---------------------------------------------------------------------------

const UNIT_BOOLEANS = ["hasGarage", "furnished", "petsAllowed"];

async function persistUnit(
  orgId: string,
  formData: FormData,
  propertyId: string,
  unitId: string | null,
): Promise<FormState> {
  const parsed = unitSchema.safeParse(readForm(formData, UNIT_BOOLEANS));

  if (!parsed.success) {
    return {
      error: "Revisa los campos marcados.",
      fieldErrors: collectFieldErrors(parsed.error.issues),
      values: keptValues(formData),
    };
  }

  const property = await db.property.findFirst({
    where: { id: propertyId, orgId },
    select: { id: true },
  });
  if (!property) return { error: "No existe el inmueble." };

  const data = parsed.data;

  // La etiqueta es unica dentro del inmueble (restriccion en la base). Se
  // verifica antes para dar un mensaje util en vez de un error de constraint.
  const duplicate = await db.unit.findFirst({
    where: {
      propertyId,
      label: data.label,
      ...(unitId ? { NOT: { id: unitId } } : {}),
    },
    select: { id: true },
  });
  if (duplicate) {
    return {
      error: `Ya existe una unidad "${data.label}" en este inmueble.`,
      fieldErrors: { label: "Identificacion repetida." },
      values: keptValues(formData),
    };
  }

  // --- El estado elegido no puede contradecir a los contratos --------------
  //
  // El estado se guardaba tal cual venia del formulario, sin mirar los
  // contratos: marcar "Disponible" el 3B con un contrato vigente lo mostraba
  // vacante en el tablero y lo ofrecia en el selector de contrato nuevo. El
  // contrato se busca acotado a la organizacion: el unitId llega del form.
  const liveLease = unitId
    ? await db.lease.findFirst({
        where: { unitId, orgId, status: { in: [...LIVE_LEASE_STATUSES] } },
        select: { number: true },
      })
    : null;

  const statusError = unitStatusError(
    data.status,
    liveLease !== null,
    liveLease?.number,
  );
  if (statusError) {
    return {
      error: statusError,
      fieldErrors: { status: "El estado no coincide con los contratos." },
      values: keptValues(formData),
    };
  }

  // --- Titularidad ---------------------------------------------------------
  const ownershipRows = readOwnershipRows(formData);
  const ownership = validateOwnership(ownershipRows);
  if (!ownership.ok) {
    return {
      error: ownership.error,
      fieldErrors: { ownership: ownership.error ?? "" },
      values: keptValues(formData),
    };
  }

  // Se controla que los propietarios existan y pertenezcan a la organizacion:
  // el id llega del formulario y no hay que confiar en el.
  if (ownership.rows.length > 0) {
    const ids = ownership.rows.map((r) => r.ownerId);
    const found = await db.contact.count({
      where: { id: { in: ids }, orgId, isOwner: true },
    });
    if (found !== ids.length) {
      return {
        error: "Alguno de los propietarios elegidos no existe o no esta marcado como propietario.",
        values: keptValues(formData),
      };
    }
  }

  const listPriceCents = data.listPrice ? parseAmount(data.listPrice) : null;

  const payload = {
    label: data.label,
    kind: data.kind,
    status: data.status,
    rooms: data.rooms,
    bedrooms: data.bedrooms,
    bathrooms: data.bathrooms,
    floor: data.floor,
    areaTotalM2: data.areaTotalM2,
    areaCoveredM2: data.areaCoveredM2,
    hasGarage: data.hasGarage,
    furnished: data.furnished,
    petsAllowed: data.petsAllowed,
    amenities: data.amenities,
    listPriceCents:
      listPriceCents !== null && listPriceCents > 0
        ? BigInt(listPriceCents)
        : null,
    cadastralId: data.cadastralId,
    notes: data.notes,
  };

  // Fecha desde la que rige un cambio de dueno. Solo existe al editar.
  const ownershipFromRaw = formData.get("ownershipFrom");
  const ownershipFrom =
    typeof ownershipFromRaw === "string" && ownershipFromRaw
      ? fromDateInput(ownershipFromRaw)
      : today();
  if (!ownershipFrom) {
    return {
      error: "La fecha del cambio de titularidad no es valida.",
      fieldErrors: { ownershipFrom: "Fecha invalida." },
      values: keptValues(formData),
    };
  }

  if (unitId && (await ownershipChanged(unitId, ownership.rows))) {
    const blocked = await settledAfter(unitId, ownershipFrom);
    if (blocked) {
      return {
        error:
          `Ya se liquidaron al propietario cobros del ${formatDate(blocked)}, posteriores a esa fecha. ` +
          "Elegi una fecha posterior o anula primero esas liquidaciones: si no, esa plata se rendiria dos veces.",
        fieldErrors: { ownershipFrom: "Hay liquidaciones posteriores." },
        values: keptValues(formData),
      };
    }
  }

  await db.$transaction(async (tx) => {
    let id = unitId;

    if (unitId) {
      const existing = await tx.unit.findFirst({
        where: { id: unitId, orgId },
        select: { id: true },
      });
      if (!existing) throw new Error("No existe la unidad que se quiere editar.");
      await tx.unit.update({ where: { id: unitId }, data: payload });
    } else {
      const created = await tx.unit.create({
        data: { orgId, propertyId, ...payload },
        select: { id: true },
      });
      id = created.id;
    }

    await saveOwnership(tx, id!, ownership.rows, ownershipFrom);
    unitId = id;
  });

  revalidatePath("/inmuebles");
  revalidatePath(`/inmuebles/${propertyId}`);
  revalidatePath("/tablero");

  redirect(`/inmuebles/${propertyId}`);
}

export async function createUnitAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireStaff();
  const propertyId = String(formData.get("propertyId") ?? "");
  if (!propertyId) return { error: "Falta el inmueble." };
  return persistUnit(session.orgId, formData, propertyId, null);
}

export async function updateUnitAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireStaff();
  const propertyId = String(formData.get("propertyId") ?? "");
  const unitId = String(formData.get("unitId") ?? "");
  if (!propertyId || !unitId) return { error: "Faltan datos de la unidad." };
  return persistUnit(session.orgId, formData, propertyId, unitId);
}

/** Baja de una unidad. Se niega si tiene contratos, aunque esten finalizados. */
export async function deleteUnitAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requireStaff();
  const unitId = String(formData.get("unitId") ?? "");
  if (!unitId) return { error: "Falta la unidad." };

  const unit = await db.unit.findFirst({
    where: { id: unitId, orgId: session.orgId },
    select: {
      label: true,
      propertyId: true,
      _count: { select: { leases: true } },
    },
  });
  if (!unit) return { error: "No existe la unidad." };

  if (unit._count.leases > 0) {
    return {
      error: `No se puede eliminar la unidad ${unit.label}: tiene ${unit._count.leases} contrato(s) asociado(s). Un contrato es la prueba de una relacion que existio y no se borra.`,
    };
  }

  await db.unit.delete({ where: { id: unitId } });
  revalidatePath("/inmuebles");
  revalidatePath(`/inmuebles/${unit.propertyId}`);
  redirect(`/inmuebles/${unit.propertyId}`);
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/**
 * Guarda el reparto de titularidad CONSERVANDO LA HISTORIA (ROADMAP 3.7).
 *
 * - Si no cambio nada, no toca nada: guardar la ficha por otro motivo no puede
 *   partir la titularidad en dos tramos identicos.
 * - Si la unidad no tenia titulares, el reparto vale desde siempre.
 * - Si la fecha es anterior o igual al inicio del reparto vigente, es una
 *   correccion de carga: se reemplaza conservando su fecha de inicio.
 * - Si no, es un cambio de dueno: el reparto vigente se cierra en esa fecha
 *   (fin exclusivo) y el nuevo empieza ese dia.
 */
async function saveOwnership(
  tx: Tx,
  unitId: string,
  rows: { ownerId: string; share: number }[],
  from: Date,
): Promise<void> {
  const current = await tx.ownership.findMany({
    where: { unitId, ...CURRENT_OWNERSHIP },
    select: { id: true, ownerId: true, share: true, startDate: true },
  });

  if (sameOwnership(current, rows)) return;

  let startDate = from;
  if (current.length === 0) {
    startDate = SINCE_ALWAYS;
  } else {
    const currentStart = current[0]!.startDate;
    if (from.getTime() <= currentStart.getTime()) {
      startDate = currentStart;
      await tx.ownership.deleteMany({ where: { id: { in: current.map((c) => c.id) } } });
    } else {
      await tx.ownership.updateMany({
        where: { id: { in: current.map((c) => c.id) } },
        data: { endDate: from },
      });
    }
  }

  for (const row of rows) {
    await tx.ownership.create({
      data: {
        unitId,
        ownerId: row.ownerId,
        share: row.share,
        isPrimary: row.share >= 0.5,
        startDate,
      },
    });
  }
}

/**
 * Fecha del ultimo cobro de la unidad que ya se le rindio a algun propietario,
 * si es igual o posterior a `from`. Cambiar la titularidad hacia atras de esa
 * fecha haria que el titular nuevo vuelva a cobrar lo que ya se le giro al
 * anterior.
 */
async function settledAfter(unitId: string, from: Date): Promise<Date | null> {
  const last = await db.settledShare.findFirst({
    where: {
      allocation: {
        payment: { paymentDate: { gte: from }, status: { not: "VOID" } },
        invoice: { lease: { unitId } },
      },
    },
    orderBy: { allocation: { payment: { paymentDate: "desc" } } },
    select: { allocation: { select: { payment: { select: { paymentDate: true } } } } },
  });
  return last?.allocation.payment.paymentDate ?? null;
}

function sameOwnership(
  current: { ownerId: string; share: number }[],
  rows: { ownerId: string; share: number }[],
): boolean {
  return (
    current.length === rows.length &&
    rows.every((r) =>
      current.some((c) => c.ownerId === r.ownerId && Math.abs(c.share - r.share) < 1e-9),
    )
  );
}

/**
 * Si el formulario trae un reparto distinto del vigente. El control de
 * liquidaciones posteriores solo aplica a un cambio de titularidad: editar el
 * piso de la unidad no puede quedar bloqueado por un cobro ya rendido.
 */
async function ownershipChanged(
  unitId: string,
  rows: { ownerId: string; share: number }[],
): Promise<boolean> {
  const current = await db.ownership.findMany({
    where: { unitId, ...CURRENT_OWNERSHIP },
    select: { ownerId: true, share: true },
  });
  return !sameOwnership(current, rows);
}
