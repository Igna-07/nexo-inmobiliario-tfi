import "dotenv/config";
import { db } from "@/backend/database/db";
import { nextNumber } from "@/backend/services/organization/numbering";
import { fromUnits } from "@/shared/utils/money";
import { addDays, today } from "@/shared/utils/dates";

/**
 * Datos de demostracion del modulo comercial: publicaciones, prospectos con
 * busqueda y visitas.
 *
 * Pensado para correr DESPUES del seed principal, sobre una base que ya tiene
 * propiedades, unidades, usuarios y algunos prospectos (ver scripts/seed/seed.ts).
 * No lo toca ni lo reemplaza: agrega. Es idempotente por diseño (ver la
 * guarda al principio de la funcion), asi que correrlo dos veces no duplica
 * nada.
 *
 *   npx tsx scripts/seed/seed-comercial.ts
 */

const PHOTOS = [
  "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?w=1000",
  "https://images.unsplash.com/photo-1560185127-6ed189bf02f4?w=1000",
  "https://images.unsplash.com/photo-1493809842364-78817add7ffb?w=1000",
  "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=1000",
  "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?w=1000",
  "https://images.unsplash.com/photo-1449844908441-8829872d2607?w=1000",
  "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?w=1000",
  "https://images.unsplash.com/photo-1568605114967-8130f3a36994?w=1000",
];

/** Dos fotos por aviso, rotando sobre el mismo banco para no repetir seguido. */
function photosFor(offset: number): string {
  return [PHOTOS[offset % PHOTOS.length], PHOTOS[(offset + 3) % PHOTOS.length]].join("\n");
}

export async function seedComercial(orgId: string): Promise<void> {
  // Idempotencia: si ya hay publicaciones para esta organizacion, no hace
  // falta (ni conviene) volver a cargar nada.
  const already = await db.listing.count({ where: { orgId } });
  if (already > 0) {
    console.log("Ya hay publicaciones cargadas: seed-comercial no hace nada.");
    return;
  }

  // Solo el equipo comercial: sin este filtro entraban los usuarios del
  // portal (inquilinos y propietarios) como si fueran vendedores.
  const staff = await db.user.findMany({
    where: { orgId, isActive: true, role: { in: ["AGENT", "MANAGER"] } },
    select: { id: true, fullName: true },
    orderBy: { createdAt: "asc" },
  });
  if (staff.length === 0) {
    throw new Error(
      "No hay usuarios en la organizacion. Corre primero el seed principal (npm run db:seed).",
    );
  }

  // --- Propiedades nuevas para venta (USD) ------------------------------
  console.log("Creando propiedades para venta...");

  const saleProperties = await Promise.all([
    db.property.create({
      data: {
        orgId,
        name: "Casa en Núñez",
        kind: "HOUSE",
        addressLine: "Av. Del Libertador",
        addressNumber: "6800",
        neighborhood: "Núñez",
        city: "Ciudad Autonoma de Buenos Aires",
        province: "CABA",
        country: "AR",
      },
    }),
    db.property.create({
      data: {
        orgId,
        name: "Edificio Vicente Lopez",
        kind: "APARTMENT_BUILDING",
        addressLine: "Vicente Lopez",
        addressNumber: "1650",
        neighborhood: "Recoleta",
        city: "Ciudad Autonoma de Buenos Aires",
        province: "CABA",
        country: "AR",
      },
    }),
    db.property.create({
      data: {
        orgId,
        name: "PH Villa Urquiza",
        kind: "HOUSE",
        addressLine: "Av. Triunvirato",
        addressNumber: "4200",
        neighborhood: "Villa Urquiza",
        city: "Ciudad Autonoma de Buenos Aires",
        province: "CABA",
        country: "AR",
      },
    }),
  ]);

  const saleUnits = await Promise.all([
    db.unit.create({
      data: {
        orgId,
        propertyId: saleProperties[0]!.id,
        label: "Unica",
        kind: "HOUSE",
        status: "AVAILABLE",
        rooms: 6,
        bedrooms: 3,
        bathrooms: 2,
        areaTotalM2: 180,
        areaCoveredM2: 160,
        hasGarage: true,
        amenities: "Patio, parrilla, cochera doble",
      },
    }),
    db.unit.create({
      data: {
        orgId,
        propertyId: saleProperties[1]!.id,
        label: "4 B",
        kind: "APARTMENT",
        status: "AVAILABLE",
        rooms: 3,
        bedrooms: 2,
        bathrooms: 2,
        areaTotalM2: 90,
        areaCoveredM2: 85,
        hasGarage: false,
        amenities: "SUM, pileta, laundry",
      },
    }),
    db.unit.create({
      data: {
        orgId,
        propertyId: saleProperties[2]!.id,
        label: "PH 1",
        kind: "HOUSE",
        status: "AVAILABLE",
        rooms: 4,
        bedrooms: 3,
        bathrooms: 1,
        areaTotalM2: 110,
        areaCoveredM2: 100,
        hasGarage: false,
        amenities: "Terraza propia",
      },
    }),
  ]);

  // Unidades existentes, para publicar en alquiler. No hace falta que esten
  // libres: la publicacion es independiente del contrato vigente.
  const rentUnits = await db.unit.findMany({
    where: { orgId, id: { notIn: saleUnits.map((u) => u.id) } },
    select: { id: true, bedrooms: true },
    orderBy: { createdAt: "asc" },
    take: 4,
  });

  // --- Publicaciones -------------------------------------------------------
  console.log("Creando publicaciones...");

  interface ListingSpec {
    unitId: string;
    operation: "SALE" | "RENT";
    currency: string;
    priceUnits: number;
    expensesUnits: number | null;
    title: string;
    description: string;
    exclusive: boolean;
    authorizationDays: number | null;
    commissionPct: number | null;
    photos: string;
  }

  const specs: ListingSpec[] = [
    {
      unitId: saleUnits[0]!.id,
      operation: "SALE",
      currency: "USD",
      priceUnits: 320_000,
      expensesUnits: null,
      title: "Casa 3 dormitorios con parrilla en Núñez",
      description: "Casa de dos plantas, patio con parrilla y cochera doble. A dos cuadras de Av. Cabildo.",
      exclusive: true,
      authorizationDays: 10,
      commissionPct: 4,
      photos: photosFor(0),
    },
    {
      unitId: saleUnits[1]!.id,
      operation: "SALE",
      currency: "USD",
      priceUnits: 185_000,
      expensesUnits: null,
      title: "Depto 3 ambientes a estrenar en Recoleta",
      description: "Piso alto, luminoso, amenities completos. Apto credito.",
      exclusive: false,
      authorizationDays: 90,
      commissionPct: 3,
      photos: photosFor(1),
    },
    {
      unitId: saleUnits[2]!.id,
      operation: "SALE",
      currency: "USD",
      priceUnits: 145_000,
      expensesUnits: null,
      title: "PH 3 ambientes con terraza en Villa Urquiza",
      description: "PH interno, silencioso, terraza propia de 20 m2.",
      exclusive: true,
      // Vence pronto a proposito: sirve para probar el aviso de la pantalla.
      authorizationDays: 10,
      commissionPct: 4,
      photos: photosFor(2),
    },
  ];

  // Alquileres sobre unidades existentes, si hay.
  const rentTitles = [
    "2 ambientes luminoso, apto profesional",
    "3 ambientes con balcon, a estrenar",
    "Monoambiente ideal inversion",
    "4 ambientes, cochera incluida",
  ];
  rentUnits.forEach((u, i) => {
    specs.push({
      unitId: u.id,
      operation: "RENT",
      currency: "ARS",
      priceUnits: 350_000 + i * 90_000,
      expensesUnits: 60_000 + i * 15_000,
      title: rentTitles[i % rentTitles.length]!,
      description: "Muy buena ubicacion, cerca de transporte y comercios.",
      exclusive: i % 2 === 0,
      authorizationDays: i === 0 ? 14 : 60,
      commissionPct: null,
      photos: photosFor(4 + i),
    });
  });

  const listings = [];
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]!;
    const code = await nextNumber(db, orgId, "LISTING");
    const listing = await db.listing.create({
      data: {
        orgId,
        unitId: s.unitId,
        code,
        operation: s.operation,
        status: "ACTIVE",
        priceCents: BigInt(fromUnits(s.priceUnits)),
        currency: s.currency,
        expensesCents: s.expensesUnits !== null ? BigInt(fromUnits(s.expensesUnits)) : null,
        title: s.title,
        description: s.description,
        photoUrls: s.photos,
        isPublic: true,
        exclusive: s.exclusive,
        authorizationUntil: s.authorizationDays !== null ? addDays(today(), s.authorizationDays) : null,
        commissionPct: s.commissionPct !== null ? s.commissionPct / 100 : null,
        agentId: staff[i % staff.length]!.id,
        publishedAt: today(),
      },
    });
    listings.push(listing);
  }

  // --- Busqueda de los prospectos existentes --------------------------------
  console.log("Completando la busqueda de los prospectos existentes...");

  const existingLeads = await db.lead.findMany({ where: { orgId }, select: { id: true } });
  const existingSearches = [
    { searchKinds: "APARTMENT", searchZones: "Palermo, Belgrano", minBedrooms: 1 },
    { searchKinds: "APARTMENT,HOUSE", searchZones: "Caballito", minBedrooms: 2 },
    { searchKinds: "APARTMENT", searchZones: "Belgrano", minBedrooms: null },
    { searchKinds: "HOUSE", searchZones: "Caballito, Villa Urquiza", minBedrooms: 3 },
  ];
  for (let i = 0; i < existingLeads.length; i++) {
    const s = existingSearches[i % existingSearches.length]!;
    await db.lead.update({
      where: { id: existingLeads[i]!.id },
      data: {
        budgetCurrency: "ARS",
        searchKinds: s.searchKinds,
        searchZones: s.searchZones,
        minBedrooms: s.minBedrooms,
      },
    });
  }

  // --- Prospectos nuevos, con busquedas variadas -----------------------------
  console.log("Creando prospectos nuevos...");

  interface LeadSpec {
    fullName: string;
    interest: "RENT" | "BUY";
    budgetUnits: number | null;
    budgetCurrency: string;
    searchKinds: string | null;
    searchZones: string | null;
    minBedrooms: number | null;
    listingIndex: number | null;
  }

  const leadSpecs: LeadSpec[] = [
    // Matchea la casa de Nunez (venta, USD, 320.000).
    {
      fullName: "Patricio Aguero",
      interest: "BUY",
      budgetUnits: 350_000,
      budgetCurrency: "USD",
      searchKinds: "HOUSE",
      searchZones: "Núñez, Belgrano",
      minBedrooms: 3,
      listingIndex: 0,
    },
    // Matchea el depto de Recoleta (venta, USD, 185.000).
    {
      fullName: "Carla Bianchi",
      interest: "BUY",
      budgetUnits: 200_000,
      budgetCurrency: "USD",
      searchKinds: "APARTMENT",
      searchZones: "Recoleta, Palermo",
      minBedrooms: 2,
      listingIndex: 1,
    },
    // Presupuesto insuficiente para el PH: no deberia matchear con nada de venta.
    {
      fullName: "Nicolas Ferreiro",
      interest: "BUY",
      budgetUnits: 90_000,
      budgetCurrency: "USD",
      searchKinds: "HOUSE",
      searchZones: "Villa Urquiza",
      minBedrooms: 2,
      listingIndex: null,
    },
    // Alquiler, sin presupuesto cargado: compatible con cualquier alquiler.
    {
      fullName: "Rocio Maidana",
      interest: "RENT",
      budgetUnits: null,
      budgetCurrency: "ARS",
      searchKinds: null,
      searchZones: null,
      minBedrooms: null,
      listingIndex: null,
    },
    // Busca en dolares un alquiler: moneda no coincide con ningun aviso en ARS.
    {
      fullName: "Estefania Roldan",
      interest: "RENT",
      budgetUnits: 500,
      budgetCurrency: "USD",
      searchKinds: null,
      searchZones: null,
      minBedrooms: null,
      listingIndex: null,
    },
    // Compra sin restriccion de zona ni tipo: matchea las tres de venta.
    {
      fullName: "Tomas Villalba",
      interest: "BUY",
      budgetUnits: 400_000,
      budgetCurrency: "USD",
      searchKinds: null,
      searchZones: null,
      minBedrooms: null,
      listingIndex: null,
    },
  ];

  // Etapas variadas y un responsable por prospecto: es lo que muestran el
  // tablero de prospectos y el ranking del equipo.
  const LEAD_STAGES = ["NEW", "CONTACTED", "QUALIFIED", "VISIT_SCHEDULED", "OFFER", "WON"];
  const newLeads = [];
  for (const [i, s] of leadSpecs.entries()) {
    const lead = await db.lead.create({
      data: {
        orgId,
        fullName: s.fullName,
        email: `${s.fullName.split(" ")[0]!.toLowerCase()}@mail.com`,
        phone: `+54 11 4${Math.floor(100 + Math.random() * 899)}-${Math.floor(1000 + Math.random() * 8999)}`,
        source: "PORTAL",
        interest: s.interest,
        status: LEAD_STAGES[i % LEAD_STAGES.length]!,
        assignedToId: staff[i % staff.length]!.id,
        budgetCents: s.budgetUnits !== null ? BigInt(fromUnits(s.budgetUnits)) : null,
        budgetCurrency: s.budgetCurrency,
        searchKinds: s.searchKinds,
        searchZones: s.searchZones,
        minBedrooms: s.minBedrooms,
        listingId: s.listingIndex !== null ? listings[s.listingIndex]!.id : null,
        message: "Consulto por disponibilidad.",
      },
    });
    newLeads.push(lead);
  }

  // --- Visitas ---------------------------------------------------------------
  console.log("Registrando visitas...");

  const allLeads = [...existingLeads, ...newLeads.map((l) => ({ id: l.id }))];

  // Los prospectos del seed principal tambien tienen responsable.
  const unassigned = await db.lead.findMany({ where: { orgId, assignedToId: null }, select: { id: true } });
  for (const [i, l] of unassigned.entries()) {
    await db.lead.update({ where: { id: l.id }, data: { assignedToId: staff[(i + 2) % staff.length]!.id } });
  }
  const visitPlan = [
    { listingIndex: 0, leadIndex: 0, daysAgo: 5 }, // ya hecha
    { listingIndex: 1, leadIndex: 1, daysAgo: 2 }, // ya hecha
    { listingIndex: 3, leadIndex: 2, daysAgo: null, daysAhead: 3 }, // agendada
    { listingIndex: 4, leadIndex: 3, daysAgo: null, daysAhead: 7 }, // agendada
    { listingIndex: 2, leadIndex: 4 % allLeads.length, daysAgo: 1 }, // ya hecha
  ];

  for (const [vi, v] of visitPlan.entries()) {
    const listing = listings[v.listingIndex];
    const lead = allLeads[v.leadIndex % allLeads.length];
    if (!listing || !lead) continue;

    await db.activity.create({
      data: {
        orgId,
        userId: staff[vi % staff.length]!.id,
        leadId: lead.id,
        listingId: listing.id,
        kind: "VISIT",
        subject: `Visita a ${listing.title}`,
        doneAt: v.daysAgo !== null ? addDays(today(), -v.daysAgo) : null,
        dueAt: v.daysAgo === null ? addDays(today(), v.daysAhead!) : null,
      },
    });
  }

  // --- Operaciones -----------------------------------------------------------
  //
  // Una en cada etapa, para que la pantalla de operaciones y el reporte
  // comercial tengan que mostrar. Se respetan las mismas reglas que la accion:
  // la publicacion queda reservada mientras la operacion esta viva, y cerrada
  // si la operacion se cerro.
  console.log("Registrando operaciones...");

  const sales = await db.listing.findMany({
    where: { orgId },
    orderBy: { code: "asc" },
    select: { id: true, operation: true, priceCents: true, currency: true, commissionPct: true, agentId: true },
  });
  const buyers = await db.contact.findMany({
    where: { orgId, isOwner: false },
    select: { id: true },
    take: 6,
  });

  // Sobre publicaciones salteadas: que quede al menos una venta publicada.
  const dealPlan: {
    status: "RESERVED" | "SIGNED" | "CLOSED";
    daysAgo: number;
    listingIndex: number;
  }[] = [
    { status: "SIGNED", daysAgo: 20, listingIndex: 0 },
    { status: "RESERVED", daysAgo: 4, listingIndex: 3 },
    { status: "CLOSED", daysAgo: 45, listingIndex: 2 },
    // Cerradas este mes y el anterior: le dan contenido al ranking del equipo.
    { status: "CLOSED", daysAgo: 48, listingIndex: 4 },
    { status: "CLOSED", daysAgo: 75, listingIndex: 5 },
    { status: "RESERVED", daysAgo: 2, listingIndex: 6 },
  ];

  for (const [i, plan] of dealPlan.entries()) {
    const listing = sales[plan.listingIndex];
    const buyer = buyers[i];
    if (!listing || !buyer) continue;

    const reservedAt = addDays(today(), -plan.daysAgo);
    await db.$transaction(async (tx) => {
      const number = await nextNumber(tx, orgId, "DEAL");
      await tx.deal.create({
        data: {
          orgId,
          number,
          listingId: listing.id,
          buyerId: buyer.id,
          // El closer suele ser otro vendedor que el captador del aviso.
          agentId: staff[(i + 1) % staff.length]!.id,
          captorId: listing.agentId,
          operation: listing.operation,
          status: plan.status,
          priceCents: listing.priceCents,
          currency: listing.currency,
          depositCents: listing.priceCents / BigInt(10),
          depositDate: reservedAt,
          buyerCommissionPct: listing.operation === "SALE" ? 0.03 : 0,
          sellerCommissionPct: listing.commissionPct ?? 0.03,
          signingDate: plan.status !== "RESERVED" ? addDays(reservedAt, 10) : null,
          closingDate: plan.status === "CLOSED" ? addDays(reservedAt, 40) : null,
        },
      });
      await tx.listing.update({
        where: { id: listing.id },
        data:
          plan.status === "CLOSED"
            ? { status: "CLOSED", closedAt: addDays(reservedAt, 40) }
            : { status: "RESERVED" },
      });
    });
  }

  // --- Agenda del equipo -----------------------------------------------------
  console.log("Cargando la agenda...");

  const agendaPlan = [
    { kind: "CALL", subject: "Llamar para confirmar interes", days: -2 },
    { kind: "TASK", subject: "Pedir tasacion actualizada al propietario", days: 0 },
    { kind: "MEETING", subject: "Reunion con el escribano por el boleto", days: 2 },
    { kind: "CALL", subject: "Seguimiento despues de la visita", days: 5 },
  ];
  for (const [i, a] of agendaPlan.entries()) {
    const lead = allLeads[i % allLeads.length];
    const due = addDays(today(), a.days);
    // 10:00 hora argentina = 13:00 UTC.
    due.setUTCHours(13, 0, 0, 0);
    await db.activity.create({
      data: {
        orgId,
        userId: staff[i % staff.length]!.id,
        leadId: lead?.id ?? null,
        kind: a.kind,
        subject: a.subject,
        dueAt: due,
      },
    });
  }

  // --- Setter -> closer -------------------------------------------------------
  // Los prospectos con operacion quedan con su closer (el de la operacion); los
  // avanzados sin operacion, pasados a otro vendedor para cerrar.
  console.log("Pasando prospectos avanzados a closers...");
  const withDeal = await db.deal.findMany({
    where: { orgId, leadId: { not: null }, agentId: { not: null } },
    select: { leadId: true, agentId: true, createdAt: true },
  });
  for (const d of withDeal) {
    await db.lead.update({
      where: { id: d.leadId! },
      data: { closerId: d.agentId, handedOffAt: new Date(d.createdAt.getTime() - 2 * 86_400_000) },
    });
  }
  const advanced = await db.lead.findMany({
    where: { orgId, status: { in: ["VISITED", "OFFER"] }, closerId: null, assignedToId: { not: null } },
    select: { id: true, assignedToId: true },
  });
  for (const [i, lead] of advanced.entries()) {
    const others = staff.filter((u) => u.id !== lead.assignedToId);
    const closer = others[i % others.length];
    if (!closer) continue;
    await db.lead.update({ where: { id: lead.id }, data: { closerId: closer.id, handedOffAt: addDays(today(), -1) } });
    await db.activity.create({
      data: {
        orgId,
        userId: lead.assignedToId,
        leadId: lead.id,
        kind: "NOTE",
        subject: `Pasado a cierre: ${closer.fullName}`,
        body: "Vio la propiedad dos veces y quiere ofertar. Tiene el credito preaprobado.",
        doneAt: addDays(today(), -1),
      },
    });
  }

  console.log(
    `Listo: ${listings.length} publicaciones, ${newLeads.length} prospectos nuevos, ` +
      `${visitPlan.length} visitas, ${dealPlan.length} operaciones, ${agendaPlan.length} tareas de agenda.`,
  );
}

if (process.argv[1]?.includes("seed-comercial")) {
  db.organization
    .findFirstOrThrow({ select: { id: true, name: true } })
    .then(async (org) => {
      console.log(`Cargando datos comerciales de demostracion en "${org.name}"...`);
      await seedComercial(org.id);
    })
    .catch((error) => {
      console.error("\nseed-comercial fallo:\n", error);
      process.exit(1);
    })
    .then(() => process.exit(0));
}
