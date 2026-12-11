"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { findForeignRef } from "@/backend/services/organization/org-refs";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { nextNumber } from "@/backend/services/organization/numbering";
import { toBigInt, parseAmount } from "@/shared/utils/money";
import { fromDateInput, today } from "@/shared/utils/dates";
import {
  LISTING_OPERATIONS,
  LISTING_STATUSES,
  CURRENCIES,
} from "@/shared/domain/enums";

export interface ListingState {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
}

function keptValues(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

const listingSchema = z.object({
  unitId: z.string().min(1, "Elegi una unidad."),
  operation: z.enum(LISTING_OPERATIONS),
  currency: z.enum(CURRENCIES),
  price: z.string().min(1, "Cargá el precio."),
  expenses: z.string().optional(),
  title: z.string().trim().min(3, "Poné un titulo.").max(200),
  description: z.string().trim().max(4000).optional(),
  photoUrls: z.string().optional(),
  authorizationUntil: z.string().optional(),
  commissionPct: z.string().optional(),
  agentId: z.string().optional(),
});

/** Extrae y valida los campos comunes a alta y edicion. Devuelve error o data lista para Prisma. */
function parseListingFields(formData: FormData) {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = listingSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false as const, error: "Revisa los campos marcados.", fieldErrors };
  }

  const data = parsed.data;

  const priceCents = parseAmount(data.price);
  if (priceCents === null || priceCents <= 0) {
    return {
      ok: false as const,
      error: "El precio no es un importe valido.",
      fieldErrors: { price: "Importe invalido." } as Record<string, string>,
    };
  }

  let expensesCents: number | null = null;
  if (data.expenses?.trim()) {
    expensesCents = parseAmount(data.expenses);
    if (expensesCents === null || expensesCents < 0) {
      return {
        ok: false as const,
        error: "Las expensas no son un importe valido.",
        fieldErrors: { expenses: "Importe invalido." } as Record<string, string>,
      };
    }
  }

  let commissionPct: number | null = null;
  if (data.commissionPct?.trim()) {
    const n = Number(data.commissionPct.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      return {
        ok: false as const,
        error: "Los honorarios tienen que ser un porcentaje entre 0 y 100.",
        fieldErrors: { commissionPct: "Porcentaje invalido." } as Record<string, string>,
      };
    }
    commissionPct = n;
  }

  const authorizationUntil = data.authorizationUntil?.trim()
    ? fromDateInput(data.authorizationUntil)
    : null;

  // Una URL por linea; se descartan las lineas vacias. Solo http(s): estas
  // URLs terminan en un <img> de la ficha publica, y cualquier otro esquema
  // (data:, javascript:, file:) no tiene nada que hacer ahi.
  const lines = (data.photoUrls ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  // Fotos subidas al sistema (/api/uploads/...) o direcciones https externas.
  const badUrl = lines.find(
    (l) => !/^https?:\/\/\S+$/i.test(l) && !/^\/api\/uploads\/[a-z0-9]+\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(l),
  );
  if (badUrl) {
    return {
      ok: false as const,
      error: `"${badUrl.slice(0, 60)}" no es una direccion web valida (tiene que empezar con https://).`,
      fieldErrors: { photoUrls: "Una URL por linea, con https://." } as Record<string, string>,
    };
  }
  const photoUrls = lines.length > 0 ? lines.join("\n") : null;

  return {
    ok: true as const,
    data: {
      unitId: data.unitId,
      operation: data.operation,
      currency: data.currency,
      priceCents: toBigInt(priceCents),
      expensesCents: expensesCents !== null ? toBigInt(expensesCents) : null,
      title: data.title,
      description: data.description || null,
      photoUrls,
      authorizationUntil,
      commissionPct: commissionPct !== null ? commissionPct / 100 : null,
      agentId: data.agentId || null,
    },
  };
}

/** Alta de una publicacion. Status ACTIVE (con fecha de hoy) o DRAFT segun elija el operador. */
export async function createListingAction(
  _prev: ListingState,
  formData: FormData,
): Promise<ListingState> {
  const session = await requireStaff();

  const status = String(formData.get("status") ?? "ACTIVE");
  if (!(LISTING_STATUSES as readonly string[]).includes(status)) {
    return { error: "Estado invalido." };
  }

  const isPublic = formData.get("isPublic") === "on";
  const exclusive = formData.get("exclusive") === "on";

  const result = parseListingFields(formData);
  if (!result.ok) {
    return { ...result, values: keptValues(formData) };
  }

  if (await findForeignRef(session.orgId, { userId: result.data.agentId })) {
    return { error: "El agente elegido no existe.", values: keptValues(formData) };
  }

  const unit = await db.unit.findFirst({
    where: { id: result.data.unitId, orgId: session.orgId },
    select: { id: true },
  });
  if (!unit) {
    return {
      error: "La unidad elegida no existe.",
      values: keptValues(formData),
    };
  }

  const listing = await db.$transaction(async (tx) => {
    const code = await nextNumber(tx, session.orgId, "LISTING");
    return tx.listing.create({
      data: {
        orgId: session.orgId,
        code,
        ...result.data,
        status,
        isPublic,
        exclusive,
        publishedAt: status === "ACTIVE" ? today() : null,
      },
      select: { id: true },
    });
  });

  revalidatePath("/publicaciones");
  redirect(`/publicaciones/${listing.id}`);
}

/** Edicion de los datos de una publicacion. No toca el estado del aviso. */
export async function updateListingAction(
  _prev: ListingState,
  formData: FormData,
): Promise<ListingState> {
  const session = await requireStaff();

  const listingId = String(formData.get("listingId") ?? "");
  if (!listingId) return { error: "Falta la publicacion." };

  const existing = await db.listing.findFirst({
    where: { id: listingId, orgId: session.orgId },
    select: {
      id: true,
      operation: true,
      currency: true,
      unitId: true,
      _count: { select: { deals: { where: { status: { in: ["RESERVED", "SIGNED"] } } } } },
    },
  });
  if (!existing) return { error: "No existe la publicacion." };

  const isPublic = formData.get("isPublic") === "on";
  const exclusive = formData.get("exclusive") === "on";

  const result = parseListingFields(formData);
  if (!result.ok) {
    return { ...result, values: keptValues(formData) };
  }

  // Con una operacion en curso, la operacion, la moneda y la unidad quedan
  // fijas: la operacion ya las copio y tienen que seguir coincidiendo.
  if (
    existing._count.deals > 0 &&
    (result.data.operation !== existing.operation ||
      result.data.currency !== existing.currency ||
      result.data.unitId !== existing.unitId)
  ) {
    return {
      error: "Esta publicacion tiene una operacion en curso: no se puede cambiar la operacion, la moneda ni la unidad.",
      values: keptValues(formData),
    };
  }

  if (await findForeignRef(session.orgId, { userId: result.data.agentId })) {
    return { error: "El agente elegido no existe.", values: keptValues(formData) };
  }

  const unit = await db.unit.findFirst({
    where: { id: result.data.unitId, orgId: session.orgId },
    select: { id: true },
  });
  if (!unit) {
    return {
      error: "La unidad elegida no existe.",
      values: keptValues(formData),
    };
  }

  await db.listing.update({
    where: { id: listingId },
    data: { ...result.data, isPublic, exclusive },
  });

  revalidatePath("/publicaciones");
  revalidatePath(`/publicaciones/${listingId}`);
  redirect(`/publicaciones/${listingId}`);
}

/**
 * Cambia el estado del aviso: publicar, pausar, reactivar, reservar o cerrar.
 *
 * Es una transicion de ciclo de vida, no una edicion de datos, por eso vive en
 * una accion aparte con su propio boton en la ficha.
 */
export async function changeListingStatusAction(
  _prev: ListingState,
  formData: FormData,
): Promise<ListingState> {
  const session = await requireStaff();

  const listingId = String(formData.get("listingId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!listingId) return { error: "Falta la publicacion." };
  if (!(LISTING_STATUSES as readonly string[]).includes(status)) {
    return { error: "Estado invalido." };
  }

  const listing = await db.listing.findFirst({
    where: { id: listingId, orgId: session.orgId },
    select: {
      id: true,
      publishedAt: true,
      _count: { select: { deals: { where: { status: { in: ["RESERVED", "SIGNED"] } } } } },
    },
  });
  if (!listing) return { error: "No existe la publicacion." };

  // Con una operacion en curso, el estado lo maneja la operacion: reactivar el
  // aviso a mano lo volveria a mostrar como disponible en el sitio y el feed.
  if (listing._count.deals > 0) {
    return {
      error:
        "Esta publicacion tiene una operacion en curso. Su estado cambia al cerrar o marcar como caida la operacion.",
    };
  }

  await db.listing.update({
    where: { id: listingId },
    data: {
      status,
      publishedAt: status === "ACTIVE" && !listing.publishedAt ? today() : undefined,
      closedAt: status === "CLOSED" ? today() : null,
    },
  });

  revalidatePath(`/publicaciones/${listingId}`);
  revalidatePath("/publicaciones");

  return { ok: true, message: "Estado actualizado." };
}
