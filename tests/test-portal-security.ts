import "dotenv/config";
import { db } from "@/backend/database/db";
import {
  getOwnerPortal,
  getTenantPortal,
  ownerOwnsSettlement,
  tenantOwnsPayment,
} from "@/backend/services/rentals/portal";

/**
 * Pruebas de aislamiento del portal.
 *
 * Son las mas importantes del sistema: si fallan, un inquilino puede leer la
 * cuenta corriente de otro. Se ejecutan contra la base real y no con datos
 * inventados, porque lo que hay que probar es que las CONSULTAS filtran bien.
 */
let pass = 0;
let fail = 0;

function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(
    `  ${ok ? "OK  " : "FALLA"} ${name}${ok ? "" : `  esperado ${JSON.stringify(expected)}, dio ${JSON.stringify(actual)}`}`,
  );
  if (ok) pass++;
  else fail++;
}

async function main() {
  const org = await db.organization.findFirstOrThrow({ select: { id: true } });

  const tenants = await db.contact.findMany({
    where: { orgId: org.id, isTenant: true, leaseParties: { some: {} } },
    select: { id: true, displayName: true },
    take: 2,
  });
  const owners = await db.contact.findMany({
    where: { orgId: org.id, isOwner: true, settlements: { some: {} } },
    select: { id: true, displayName: true },
    take: 2,
  });

  const [tenantA, tenantB] = tenants;
  const [ownerA, ownerB] = owners;

  if (!tenantA || !tenantB || !ownerA || !ownerB) {
    console.log("Faltan datos de demostracion. Corre `npm run db:seed`.");
    process.exit(1);
  }

  console.log("\nAislamiento del portal del inquilino:");

  const portalA = await getTenantPortal(org.id, tenantA.id);
  const portalB = await getTenantPortal(org.id, tenantB.id);

  check("cada inquilino ve sus propios contratos", portalA !== null && portalB !== null, true);

  const leasesA = new Set(portalA!.leases.map((l) => l.id));
  const leasesB = new Set(portalB!.leases.map((l) => l.id));
  const shared = [...leasesA].filter((id) => leasesB.has(id));
  check("no comparten ningun contrato", shared.length, 0);

  // El dato clave: los recibos de A no son accesibles para B.
  const paymentA = await db.payment.findFirst({
    where: { orgId: org.id, lease: { parties: { some: { contactId: tenantA.id } } } },
    select: { id: true },
  });

  if (paymentA) {
    check(
      "el inquilino accede a SU recibo",
      await tenantOwnsPayment(org.id, tenantA.id, paymentA.id),
      true,
    );
    check(
      "el inquilino NO accede al recibo de otro",
      await tenantOwnsPayment(org.id, tenantB.id, paymentA.id),
      false,
    );
  }

  console.log("\nAislamiento del portal del propietario:");

  const ownerPortalA = await getOwnerPortal(org.id, ownerA.id);
  const ownerPortalB = await getOwnerPortal(org.id, ownerB.id);

  check("cada propietario ve su cartera", ownerPortalA !== null && ownerPortalB !== null, true);

  const settlementA = await db.ownerSettlement.findFirst({
    where: { orgId: org.id, ownerId: ownerA.id },
    select: { id: true },
  });

  if (settlementA) {
    check(
      "el propietario accede a SU liquidacion",
      await ownerOwnsSettlement(org.id, ownerA.id, settlementA.id),
      true,
    );
    check(
      "el propietario NO accede a la de otro",
      await ownerOwnsSettlement(org.id, ownerB.id, settlementA.id),
      false,
    );
  }

  // Las liquidaciones que devuelve el portal son solo las suyas.
  const idsA = new Set(ownerPortalA!.settlements.map((s) => s.id));
  const idsB = new Set(ownerPortalB!.settlements.map((s) => s.id));
  check(
    "no comparten ninguna liquidacion",
    [...idsA].filter((id) => idsB.has(id)).length,
    0,
  );

  console.log("\nAislamiento entre organizaciones:");

  // Con un orgId que no es el suyo, no se devuelve nada.
  check(
    "orgId ajeno no devuelve datos del inquilino",
    await getTenantPortal("org-inexistente", tenantA.id),
    null,
  );
  check(
    "orgId ajeno no devuelve datos del propietario",
    await getOwnerPortal("org-inexistente", ownerA.id),
    null,
  );
  if (paymentA) {
    check(
      "orgId ajeno no habilita el recibo",
      await tenantOwnsPayment("org-inexistente", tenantA.id, paymentA.id),
      false,
    );
  }

  console.log(`\n${pass} pasaron, ${fail} fallaron.`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
