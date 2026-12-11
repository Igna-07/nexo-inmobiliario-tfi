import "dotenv/config";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SignJWT } from "jose";
import { db } from "@/backend/database/db";

/**
 * Prueba de humo: entra a todas las pantallas con cada rol contra el servidor
 * que esta corriendo y marca las que fallan. Para correr antes de una demo.
 *
 *   npx tsx scripts/dev/smoke.ts [http://localhost:3000]
 *
 * Una pantalla que un rol no puede ver tiene que redirigir o dar 403/404,
 * nunca 500 ni un error de React.
 */
const BASE = process.argv[2] ?? "http://localhost:3000";

function pages(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (!statSync(full).isDirectory()) continue;
    if (name === "api") continue;
    const seg = name.startsWith("(") ? "" : `/${name}`;
    try {
      statSync(join(full, "page.tsx"));
      out.push(prefix + seg || "/");
    } catch {}
    out.push(...pages(full, prefix + seg));
  }
  return out;
}

async function token(email: string) {
  const u = await db.user.findFirst({ where: { email } });
  if (!u) return null;
  return new SignJWT({ userId: u.id, orgId: u.orgId, role: u.role, email: u.email, fullName: u.fullName, contactId: u.contactId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(process.env.AUTH_SECRET!));
}

async function main() {
  const org = await db.organization.findFirstOrThrow({ where: { slug: "renta-propiedades" } });
  const o = { orgId: org.id };
  const first = async (p: Promise<{ id: string } | null>) => (await p)?.id ?? "x";

  const property = await db.property.findFirst({ where: { ...o, units: { some: {} } }, include: { units: true } });
  const consortium = await db.consortium.findFirst({ where: o, include: { employees: true } });
  const lease = await first(db.lease.findFirst({ where: o, orderBy: { createdAt: "asc" } }));
  const ids: Record<string, string> = {
    "/automatizaciones/[ruleId]": await first(db.automationRule.findFirst({ where: o })),
    "/autorizacion/[listingId]": await first(db.listing.findFirst({ where: o })),
    "/consorcios/[id]": consortium?.id ?? "x",
    "/consorcios/[id]/personal/[employeeId]": consortium?.employees[0]?.id ?? "x",
    "/contabilidad/cuentas/[code]": (await db.account.findFirst({ where: o }))?.code ?? "x",
    "/contactos/[id]": await first(db.contact.findFirst({ where: o })),
    "/contrato/[leaseId]": lease,
    "/contratos/[id]": lease,
    "/conversaciones/[id]": await first(db.conversation.findFirst({ where: o })),
    "/estado-de-cuenta/[leaseId]": lease,
    "/expensas/[id]": await first(db.consortiumLiquidation.findFirst({ where: { consortium: o } })),
    "/inmuebles/[id]": property?.id ?? "x",
    "/inmuebles/[id]/unidades/[unitId]": property?.units[0]?.id ?? "x",
    "/liquidaciones/[id]": await first(db.ownerSettlement.findFirst({ where: o })),
    "/mantenimiento/[id]": await first(db.maintenanceRequest.findFirst({ where: o })),
    "/operaciones/[id]": await first(db.deal.findFirst({ where: o })),
    "/p/[orgSlug]": org.slug,
    "/p/[orgSlug]/[code]": (await db.listing.findFirst({ where: { ...o, isPublic: true, status: "ACTIVE" } }))?.code ?? "x",
    "/prospectos/[id]": await first(db.lead.findFirst({ where: o })),
    "/publicaciones/[id]": await first(db.listing.findFirst({ where: o })),
    "/recibo-sueldo/[id]": await first(db.consortiumPayslip.findFirst({ where: { employee: { consortium: o } } })),
    "/recibos/[id]": await first(db.payment.findFirst({ where: o })),
    "/reportes/[slug]": "morosidad",
    "/reserva/[dealId]": await first(db.deal.findFirst({ where: o })),
  };

  // Cada clave completa el ultimo segmento dinamico de su prefijo:
  // "/consorcios/[id]/personal/[employeeId]" usa la del empleado y la del consorcio.
  const resolve = (route: string) => {
    let url = route;
    for (const key of Object.keys(ids)) {
      if (route.startsWith(key)) url = url.replace(key.slice(key.lastIndexOf("/") + 1), ids[key]!);
    }
    return url.includes("[") ? null : url;
  };

  const routes = [...new Set(pages("src/app"))].sort();
  const urls = routes.map((r) => [r, resolve(r)] as const);
  const unresolved = urls.filter(([, u]) => !u).map(([r]) => r);

  const roles = ["admin@renta.ar", "gerencia@renta.ar", "lucas@renta.ar", "contable@renta.ar", "lucia@mail.com", "alicia@mail.com", null];
  const problems: string[] = [];
  let hits = 0;

  for (const email of roles) {
    const t = email ? await token(email) : null;
    for (const [route, url] of urls) {
      if (!url) continue;
      const res = await fetch(BASE + url, { headers: t ? { cookie: `renta_session=${t}` } : {}, redirect: "manual" });
      hits++;
      const body = res.status === 200 ? await res.text() : "";
      const reactError = /Application error|Unhandled Runtime Error|__next_error__/.test(body);
      if (res.status >= 500 || reactError) problems.push(`${email ?? "anonimo"} ${route} -> ${res.status}${reactError ? " (error de React)" : ""}`);
    }
  }

  console.log(`${routes.length} pantallas, ${hits} pedidos, ${problems.length} problemas.`);
  if (unresolved.length) console.log("Sin id para probar:", unresolved.join(", "));
  for (const p of problems) console.log("  " + p);
  if (problems.length) process.exit(1);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
