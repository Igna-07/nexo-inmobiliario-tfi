import { timingSafeEqual } from "node:crypto";
import { db } from "@/backend/database/db";
import { initSeries } from "@/backend/services/organization/numbering";
import { ensureChartOfAccounts } from "@/backend/services/finance/accounting";
import { seedDefaultRules } from "@/backend/services/messaging/automation-defaults";

/**
 * ALTA DE UNA INMOBILIARIA (ROADMAP 8.2)
 *
 * Lo mismo que hacia scripts/ops/create-org.ts, en un solo lugar para el script y
 * para la pantalla de registro: organizacion, numeradores, plan de cuentas,
 * administrador y reglas de aviso por defecto.
 */

/** "Inmobiliaria Sur S.R.L." -> "inmobiliaria-sur-srl". Va en las URLs publicas. */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Primer slug libre: "sur", "sur-2", "sur-3"... */
export async function availableSlug(base: string): Promise<string> {
  const root = base || "inmobiliaria";
  for (let i = 1; i < 50; i++) {
    const candidate = i === 1 ? root : `${root}-${i}`;
    const taken = await db.organization.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  throw new Error("No se encontro una direccion libre para la inmobiliaria.");
}

/**
 * El registro publico esta cerrado salvo que haya un codigo de invitacion en
 * SIGNUP_CODE. Sin verificacion de email a nivel plataforma, un alta abierta
 * seria una fabrica de cuentas basura; con codigo, se habilita a quien se le
 * pasa. Comparacion en tiempo constante.
 */
export function signupOpen(): boolean {
  return Boolean(process.env.SIGNUP_CODE);
}

export function signupCodeMatches(code: string): boolean {
  const expected = process.env.SIGNUP_CODE;
  if (!expected) return false;
  const a = Buffer.from(code.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export class OnboardingError extends Error {}

export async function createOrganization(input: {
  name: string;
  slug: string;
  adminEmail: string;
  adminName: string;
  passwordHash: string;
  taxId?: string | null;
  email?: string | null;
  phone?: string | null;
  addressLine?: string | null;
  city?: string | null;
}) {
  const slug = input.slug.trim().toLowerCase();
  const adminEmail = input.adminEmail.trim().toLowerCase();
  if (!SLUG_PATTERN.test(slug)) {
    throw new OnboardingError("La direccion solo admite minusculas, numeros y guiones.");
  }
  if (await db.organization.findUnique({ where: { slug }, select: { id: true } })) {
    throw new OnboardingError(`Ya existe una inmobiliaria con la direccion "${slug}".`);
  }
  // El login busca por email en todas las organizaciones: tiene que ser unico.
  if (await db.user.findFirst({ where: { email: adminEmail }, select: { id: true } })) {
    throw new OnboardingError(`Ya existe un usuario con el email ${adminEmail}.`);
  }

  const created = await db.$transaction(async (tx) => {
    const org = await tx.organization.create({
      data: {
        name: input.name.trim(),
        slug,
        taxId: input.taxId ?? null,
        email: input.email ?? adminEmail,
        phone: input.phone ?? null,
        addressLine: input.addressLine ?? null,
        city: input.city ?? null,
      },
      select: { id: true, name: true, slug: true },
    });
    await initSeries(tx, org.id);
    await ensureChartOfAccounts(tx, org.id);
    const user = await tx.user.create({
      data: {
        orgId: org.id,
        email: adminEmail,
        fullName: input.adminName.trim(),
        passwordHash: input.passwordHash,
        role: "ADMIN",
      },
      select: { id: true, email: true, fullName: true },
    });
    return { org, user };
  });

  const rules = await seedDefaultRules(created.org.id);
  return { ...created, rules };
}
