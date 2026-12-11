"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole, requireStaff } from "@/backend/auth/auth";
import { db, lockFor } from "@/backend/database/db";
import { sharesExceedFee } from "@/backend/services/organization/team";
import { nextNumber } from "@/backend/services/organization/numbering";
import { isValidDealTransition } from "@/backend/services/sales/deals";
import { findForeignRef } from "@/backend/services/organization/org-refs";
import { parseAmount, toBigInt, toCents } from "@/shared/utils/money";
import { fromDateInput, today } from "@/shared/utils/dates";
import { buildDisplayName } from "@/shared/validation/contact";
import { CURRENCIES, DEAL_STATUSES, DEAL_STATUS_LABELS, type DealStatus } from "@/shared/domain/enums";

export interface DealState {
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

/** "8" (lo que tipea el operador) -> 0.08 (fraccion, como Listing.commissionPct). Null si esta vacio o invalido. */
function parsePct(raw: string | undefined): number | null {
  if (!raw?.trim()) return null;
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return n / 100;
}

/** Los porcentajes vacios toman el de la inmobiliaria, como al calcular. */
async function sharesTooHigh(orgId: string, captor: number | null, closer: number | null): Promise<boolean> {
  const org = await db.organization.findUniqueOrThrow({
    where: { id: orgId },
    select: { defaultCaptorSharePct: true, defaultCloserSharePct: true },
  });
  return sharesExceedFee(captor ?? org.defaultCaptorSharePct, closer ?? org.defaultCloserSharePct);
}

const dealSchema = z.object({
  listingId: z.string().min(1, "Elegi una publicacion."),
  buyerId: z.string().optional(),
  leadId: z.string().optional(),
  price: z.string().optional(),
  currency: z.enum(CURRENCIES),
  deposit: z.string().optional(),
  depositDate: z.string().optional(),
  buyerCommissionPct: z.string().optional(),
  sellerCommissionPct: z.string().optional(),
  agentId: z.string().optional(),
  captorId: z.string().optional(),
  captorSharePct: z.string().optional(),
  closerSharePct: z.string().optional(),
  notes: z.string().trim().max(2000).optional(),
});

/**
 * Alta de una operacion.
 *
 * Reglas de negocio (todas dentro de la misma transaccion, ver docs/PROGRESS.md):
 * la publicacion pasa a RESERVED; no puede haber dos operaciones vivas sobre
 * la misma publicacion; si viene de un prospecto sin contacto, se crea el
 * Contact a partir de sus datos y se lo vincula al prospecto.
 */
export async function createDealAction(
  _prev: DealState,
  formData: FormData,
): Promise<DealState> {
  const session = await requireStaff();

  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;

  const parsed = dealSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Revisa los campos marcados.", fieldErrors, values: keptValues(formData) };
  }
  const data = parsed.data;

  if (!data.buyerId && !data.leadId) {
    return {
      error: "Falta el comprador.",
      fieldErrors: { buyerId: "Elegi un contacto." },
      values: keptValues(formData),
    };
  }

  let depositCents: number | null = null;
  if (data.deposit?.trim()) {
    depositCents = parseAmount(data.deposit);
    if (depositCents === null || depositCents < 0) {
      return {
        error: "La sena no es un importe valido.",
        fieldErrors: { deposit: "Importe invalido." },
        values: keptValues(formData),
      };
    }
  }

  if (data.buyerCommissionPct?.trim() && parsePct(data.buyerCommissionPct) === null) {
    return {
      error: "Los honorarios del comprador tienen que ser un porcentaje entre 0 y 100.",
      fieldErrors: { buyerCommissionPct: "Porcentaje invalido." },
      values: keptValues(formData),
    };
  }
  if (data.sellerCommissionPct?.trim() && parsePct(data.sellerCommissionPct) === null) {
    return {
      error: "Los honorarios del vendedor tienen que ser un porcentaje entre 0 y 100.",
      fieldErrors: { sellerCommissionPct: "Porcentaje invalido." },
      values: keptValues(formData),
    };
  }
  if (data.captorSharePct?.trim() && parsePct(data.captorSharePct) === null) {
    return {
      error: "La comision del captador tiene que ser un porcentaje entre 0 y 100.",
      fieldErrors: { captorSharePct: "Porcentaje invalido." },
      values: keptValues(formData),
    };
  }
  if (data.closerSharePct?.trim() && parsePct(data.closerSharePct) === null) {
    return {
      error: "La comision del closer tiene que ser un porcentaje entre 0 y 100.",
      fieldErrors: { closerSharePct: "Porcentaje invalido." },
      values: keptValues(formData),
    };
  }

  const buyerCommissionPct = parsePct(data.buyerCommissionPct);
  const sellerCommissionPct = parsePct(data.sellerCommissionPct);
  const captorSharePct = parsePct(data.captorSharePct);
  const closerSharePct = parsePct(data.closerSharePct);
  if (await sharesTooHigh(session.orgId, captorSharePct, closerSharePct)) {
    return {
      error: "Captador y closer juntos no pueden superar el 100% de los honorarios.",
      values: keptValues(formData),
    };
  }
  const depositDate = data.depositDate?.trim() ? fromDateInput(data.depositDate) : null;

  let dealId: string;
  try {
    const created = await db.$transaction(async (tx) => {
      await lockFor(tx, `listing:${data.listingId}`);
      const listing = await tx.listing.findFirst({
        where: { id: data.listingId, orgId: session.orgId, status: { in: ["ACTIVE", "RESERVED"] } },
        select: { id: true, priceCents: true, operation: true, agentId: true },
      });
      if (!listing) throw new Error("La publicacion no existe o no esta disponible.");

      const liveDeal = await tx.deal.findFirst({
        where: { listingId: listing.id, status: { in: ["RESERVED", "SIGNED"] } },
        select: { id: true },
      });
      if (liveDeal) throw new Error("Esa publicacion ya tiene una operacion en curso.");

      // Resolucion del comprador: contacto elegido a mano, o el del prospecto
      // de origen, o uno nuevo creado a partir de sus datos.
      let buyerId = data.buyerId || null;
      if (!buyerId && data.leadId) {
        const lead = await tx.lead.findFirst({
          where: { id: data.leadId, orgId: session.orgId },
          select: { id: true, fullName: true, email: true, phone: true, contactId: true },
        });
        if (!lead) throw new Error("El prospecto de origen no existe.");

        if (lead.contactId) {
          buyerId = lead.contactId;
        } else {
          // "Juan Perez" -> apellido "Perez", nombre "Juan": misma heuristica
          // que convertLeadAction en crm.ts.
          const parts = lead.fullName.trim().split(/\s+/);
          const lastName = parts.length > 1 ? parts[parts.length - 1]! : parts[0]!;
          const firstName = parts.length > 1 ? parts.slice(0, -1).join(" ") : null;

          const createdContact = await tx.contact.create({
            data: {
              orgId: session.orgId,
              kind: "PERSON",
              firstName,
              lastName,
              displayName: buildDisplayName({
                kind: "PERSON",
                firstName,
                lastName,
                companyName: null,
              }),
              email: lead.email,
              phone: lead.phone,
              isProspect: true,
              isTenant: listing.operation === "RENT",
            },
            select: { id: true },
          });
          buyerId = createdContact.id;
          await tx.lead.update({ where: { id: lead.id }, data: { contactId: buyerId } });
        }
      }
      if (!buyerId) throw new Error("Falta el comprador.");

      // Los ids llegan del formulario: se verifica que sean de ESTA
      // organizacion. Sin esto, una operacion podria quedar atada al contacto
      // o al agente de otra inmobiliaria.
      // El captador por defecto es el agente de la publicacion: si el
      // formulario no eligio uno explicito, se completa aca en el servidor.
      const captorId = data.captorId || listing.agentId || null;

      const [buyerOk, agentOk, captorOk, leadOk] = await Promise.all([
        tx.contact.count({ where: { id: buyerId, orgId: session.orgId } }),
        data.agentId
          ? tx.user.count({ where: { id: data.agentId, orgId: session.orgId } })
          : 1,
        captorId
          ? tx.user.count({ where: { id: captorId, orgId: session.orgId } })
          : 1,
        data.leadId
          ? tx.lead.count({ where: { id: data.leadId, orgId: session.orgId } })
          : 1,
      ]);
      if (!buyerOk) throw new Error("El comprador elegido no existe.");
      if (!agentOk) throw new Error("El agente elegido no existe.");
      if (!captorOk) throw new Error("El captador elegido no existe.");
      if (!leadOk) throw new Error("El prospecto de origen no existe.");

      const priceCents = data.price?.trim() ? parseAmount(data.price) : toCents(listing.priceCents);
      if (priceCents === null || priceCents <= 0) throw new Error("El precio no es un importe valido.");

      const number = await nextNumber(tx, session.orgId, "DEAL");

      const deal = await tx.deal.create({
        data: {
          orgId: session.orgId,
          number,
          listingId: listing.id,
          buyerId,
          leadId: data.leadId || null,
          agentId: data.agentId || null,
          captorId,
          operation: listing.operation,
          status: "RESERVED",
          priceCents: toBigInt(priceCents),
          currency: data.currency,
          depositCents: depositCents !== null ? toBigInt(depositCents) : null,
          depositDate,
          buyerCommissionPct,
          sellerCommissionPct,
          captorSharePct,
          closerSharePct,
          notes: data.notes || null,
        },
        select: { id: true },
      });

      await tx.listing.update({ where: { id: listing.id }, data: { status: "RESERVED" } });

      return deal;
    });
    dealId = created.id;
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "No se pudo crear la operacion.",
      values: keptValues(formData),
    };
  }

  revalidatePath("/operaciones");
  revalidatePath("/publicaciones");
  redirect(`/operaciones/${dealId}`);
}

/**
 * Avanza el estado de una operacion (RESERVED -> SIGNED -> CLOSED), sellando
 * la fecha correspondiente. Al cerrar, la publicacion pasa a CLOSED y, si la
 * operacion vino de un prospecto, el prospecto pasa a WON.
 */
export async function advanceDealStatusAction(
  _prev: DealState,
  formData: FormData,
): Promise<DealState> {
  const session = await requireStaff();

  const dealId = String(formData.get("dealId") ?? "");
  const to = String(formData.get("status") ?? "");
  if (!dealId) return { error: "Falta la operacion." };
  if (!(DEAL_STATUSES as readonly string[]).includes(to)) return { error: "Estado invalido." };
  // La caida tiene su propia accion: exige motivo y reactiva la publicacion.
  if (to === "FALLEN") return { error: "Para marcar la operacion como caida usa esa opcion." };

  try {
    await db.$transaction(async (tx) => {
      const deal = await tx.deal.findFirst({
        where: { id: dealId, orgId: session.orgId },
        select: { id: true, status: true, listingId: true, leadId: true },
      });
      if (!deal) throw new Error("No existe la operacion.");

      const from = deal.status as DealStatus;
      const toStatus = to as DealStatus;
      if (!isValidDealTransition(from, toStatus)) {
        throw new Error(
          `No se puede pasar de "${DEAL_STATUS_LABELS[from]}" a "${DEAL_STATUS_LABELS[toStatus]}".`,
        );
      }

      await tx.deal.update({
        where: { id: dealId },
        data: {
          status: toStatus,
          signingDate: toStatus === "SIGNED" ? today() : undefined,
          closingDate: toStatus === "CLOSED" ? today() : undefined,
        },
      });

      if (toStatus === "CLOSED") {
        await tx.listing.update({
          where: { id: deal.listingId },
          data: { status: "CLOSED", closedAt: today() },
        });
        if (deal.leadId) {
          await tx.lead.update({ where: { id: deal.leadId }, data: { status: "WON" } });
        }
      }
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "No se pudo actualizar el estado." };
  }

  revalidatePath(`/operaciones/${dealId}`);
  revalidatePath("/operaciones");
  revalidatePath("/publicaciones");
  return { ok: true, message: "Estado actualizado." };
}

/** Caida de una operacion: motivo obligatorio, la publicacion vuelve a ACTIVE. */
export async function markDealFallenAction(
  _prev: DealState,
  formData: FormData,
): Promise<DealState> {
  const session = await requireStaff();

  const dealId = String(formData.get("dealId") ?? "");
  const reason = String(formData.get("fallenReason") ?? "").trim();
  if (!dealId) return { error: "Falta la operacion." };
  if (reason.length < 3) {
    return {
      error: "El motivo de la caida es obligatorio.",
      fieldErrors: { fallenReason: "Contá que paso." },
    };
  }

  try {
    await db.$transaction(async (tx) => {
      const deal = await tx.deal.findFirst({
        where: { id: dealId, orgId: session.orgId },
        select: { id: true, status: true, listingId: true },
      });
      if (!deal) throw new Error("No existe la operacion.");

      if (!isValidDealTransition(deal.status as DealStatus, "FALLEN")) {
        throw new Error("Esta operacion ya esta cerrada o caida, no se puede marcar de nuevo.");
      }

      await tx.deal.update({
        where: { id: dealId },
        data: { status: "FALLEN", fallenReason: reason },
      });
      await tx.listing.update({ where: { id: deal.listingId }, data: { status: "ACTIVE" } });
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "No se pudo registrar la caida." };
  }

  revalidatePath(`/operaciones/${dealId}`);
  revalidatePath("/operaciones");
  revalidatePath("/publicaciones");
  return { ok: true, message: "Operacion marcada como caida." };
}

/**
 * Cambia el captador, el closer y sus porcentajes de comision interna.
 *
 * Solo ADMIN/MANAGER: es plata del equipo, no algo que decide quien carga la
 * operacion. Se bloquea una vez que la comision de los dos ya se pago: en ese
 * punto reasignarla dejaria un pago hecho sin respaldo en los datos actuales.
 */
export async function updateDealTeamAction(
  _prev: DealState,
  formData: FormData,
): Promise<DealState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const dealId = String(formData.get("dealId") ?? "");
  if (!dealId) return { error: "Falta la operacion." };

  const captorId = String(formData.get("captorId") ?? "").trim() || null;
  const agentId = String(formData.get("agentId") ?? "").trim() || null;
  const captorSharePctRaw = String(formData.get("captorSharePct") ?? "");
  const closerSharePctRaw = String(formData.get("closerSharePct") ?? "");

  if (captorSharePctRaw.trim() && parsePct(captorSharePctRaw) === null) {
    return { error: "La comision del captador tiene que ser un porcentaje entre 0 y 100." };
  }
  if (closerSharePctRaw.trim() && parsePct(closerSharePctRaw) === null) {
    return { error: "La comision del closer tiene que ser un porcentaje entre 0 y 100." };
  }

  const deal = await db.deal.findFirst({
    where: { id: dealId, orgId: session.orgId },
    select: { id: true, status: true, captorPaidAt: true, closerPaidAt: true },
  });
  if (!deal) return { error: "No existe la operacion." };
  if (await sharesTooHigh(session.orgId, parsePct(captorSharePctRaw), parsePct(closerSharePctRaw))) {
    return { error: "Captador y closer juntos no pueden superar el 100% de los honorarios." };
  }
  if (deal.status === "CLOSED" && deal.captorPaidAt && deal.closerPaidAt) {
    return { error: "Ya se le pago a los dos: no se puede reasignar la comision." };
  }

  const [captorBad, agentBad] = await Promise.all([
    captorId ? findForeignRef(session.orgId, { userId: captorId }) : null,
    agentId ? findForeignRef(session.orgId, { userId: agentId }) : null,
  ]);
  if (captorBad) return { error: "El captador elegido no existe." };
  if (agentBad) return { error: "El closer elegido no existe." };

  await db.deal.update({
    where: { id: dealId },
    data: {
      captorId,
      agentId,
      captorSharePct: parsePct(captorSharePctRaw),
      closerSharePct: parsePct(closerSharePctRaw),
    },
  });

  revalidatePath(`/operaciones/${dealId}`);
  return { ok: true, message: "Equipo de la operacion actualizado." };
}

/** Marca o deshace el pago de la comision interna de captador o closer. */
export async function setTeamPaidAction(
  _prev: DealState,
  formData: FormData,
): Promise<DealState> {
  const session = await requireRole("ADMIN", "MANAGER");

  const dealId = String(formData.get("dealId") ?? "");
  const member = String(formData.get("member") ?? "");
  const paid = formData.get("paid") === "1";
  if (!dealId) return { error: "Falta la operacion." };
  if (member !== "captor" && member !== "closer") return { error: "Rol invalido." };

  const deal = await db.deal.findFirst({
    where: { id: dealId, orgId: session.orgId },
    select: { id: true, status: true },
  });
  if (!deal) return { error: "No existe la operacion." };
  if (deal.status !== "CLOSED") {
    return { error: "La comision se paga recien cuando la operacion esta escriturada/entregada." };
  }

  const field = member === "captor" ? "captorPaidAt" : "closerPaidAt";
  await db.deal.update({
    where: { id: dealId },
    data: { [field]: paid ? today() : null },
  });

  revalidatePath(`/operaciones/${dealId}`);
  return { ok: true, message: paid ? "Comision marcada como pagada." : "Se deshizo el pago." };
}
