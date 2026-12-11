import { db } from "@/backend/database/db";
import { addDays, today } from "@/shared/utils/dates";
import { nextNumber } from "@/backend/services/organization/numbering";

/**
 * Catalogo de muestra para el sitio publico: doce propiedades mas, en distintos
 * barrios, de venta y alquiler, con fotos. Una queda reservada para que se vea
 * como la muestra el sitio.
 */
const img = (id: string) => `https://images.unsplash.com/photo-${id}?w=1100&q=70&auto=format&fit=crop`;

type Spec = {
  name: string;
  neighborhood: string;
  city: string;
  kind: "APARTMENT" | "HOUSE";
  rooms: number;
  bedrooms: number;
  bathrooms: number;
  area: number;
  garage?: boolean;
  amenities?: string;
  operation: "SALE" | "RENT";
  price: number;
  expenses?: number;
  title: string;
  description: string;
  photos: string[];
  reserved?: boolean;
};

const CATALOG: Spec[] = [
  {
    name: "Casa Núñez", neighborhood: "Núñez", city: "Ciudad Autonoma de Buenos Aires", kind: "HOUSE",
    rooms: 5, bedrooms: 3, bathrooms: 2, area: 220, garage: true, amenities: "Jardín, pileta, parrilla",
    operation: "SALE", price: 245_000, title: "Casa con jardín y pileta en Núñez",
    description: "Casa de dos plantas sobre lote propio. Living comedor con salida al jardín, cocina integrada, tres dormitorios (uno en suite) y pileta climatizada.",
    photos: [img("1600585154340-be6161a56a0c"), img("1600566753190-17f0baa2a6c3"), img("1484154218962-a197022b5858")],
  },
  {
    name: "Edificio Thames", neighborhood: "Palermo", city: "Ciudad Autonoma de Buenos Aires", kind: "APARTMENT",
    rooms: 2, bedrooms: 1, bathrooms: 1, area: 48, amenities: "Balcón, laundry, SUM",
    operation: "RENT", price: 780_000, expenses: 95_000, title: "2 ambientes luminoso con balcón en Palermo",
    description: "Frente, muy luminoso, a dos cuadras de Plaza Serrano. Cocina separada, balcón corrido y placard en el dormitorio.",
    photos: [img("1522708323590-d24dbb6b0267"), img("1502672260266-1c1ef2d93688")],
  },
  {
    name: "Edificio Federico Lacroze", neighborhood: "Colegiales", city: "Ciudad Autonoma de Buenos Aires", kind: "APARTMENT",
    rooms: 1, bedrooms: 0, bathrooms: 1, area: 34, amenities: "A estrenar, amenities",
    operation: "SALE", price: 132_000, title: "Monoambiente a estrenar en Colegiales",
    description: "Ideal inversión: edificio a estrenar con terraza, gimnasio y bauleras. Apto profesional.",
    photos: [img("1560448204-e02f11c3d0e2"), img("1554995207-c18c203602cb")],
  },
  {
    name: "Casa Devoto", neighborhood: "Villa Devoto", city: "Ciudad Autonoma de Buenos Aires", kind: "HOUSE",
    rooms: 6, bedrooms: 4, bathrooms: 3, area: 310, garage: true, amenities: "Jardín, pileta, quincho",
    operation: "SALE", price: 398_000, title: "Casa moderna de diseño en Villa Devoto",
    description: "Arquitectura contemporánea, dobles alturas y grandes ventanales. Cuatro dormitorios, escritorio, quincho y cochera para dos autos.",
    photos: [img("1600596542815-ffad4c1539a9"), img("1600607687939-ce8a6c25118c"), img("1600047509807-ba8f99d2cdde")],
  },
  {
    name: "Edificio Belgrano R", neighborhood: "Belgrano", city: "Ciudad Autonoma de Buenos Aires", kind: "APARTMENT",
    rooms: 3, bedrooms: 2, bathrooms: 2, area: 82, garage: true, amenities: "Cochera, baulera",
    operation: "RENT", price: 1_150_000, expenses: 140_000, title: "3 ambientes con cochera en Belgrano R",
    description: "Contrafrente muy tranquilo, dos dormitorios con placard, baño en suite y cochera fija.",
    photos: [img("1493809842364-78817add7ffb"), img("1586023492125-27b2c045efd7")],
  },
  {
    name: "PH Villa Crespo", neighborhood: "Villa Crespo", city: "Ciudad Autonoma de Buenos Aires", kind: "HOUSE",
    rooms: 4, bedrooms: 2, bathrooms: 1, area: 105, amenities: "Terraza propia, sin expensas",
    operation: "SALE", price: 189_000, title: "PH reciclado con terraza en Villa Crespo",
    description: "PH al frente reciclado a nuevo, con terraza propia y parrilla. Sin expensas.",
    photos: [img("1570129477492-45c003edd2be"), img("1600210492486-724fe5c67fb0")],
  },
  {
    name: "Loft Chacarita", neighborhood: "Chacarita", city: "Ciudad Autonoma de Buenos Aires", kind: "APARTMENT",
    rooms: 2, bedrooms: 1, bathrooms: 1, area: 62, amenities: "Doble altura, terraza comun",
    operation: "RENT", price: 950_000, expenses: 80_000, title: "Loft con doble altura en Chacarita",
    description: "Loft en ex fábrica reciclada: doble altura, entrepiso para el dormitorio y mucha luz natural.",
    photos: [img("1600566753190-17f0baa2a6c3"), img("1484154218962-a197022b5858")],
  },
  {
    name: "Torre Madero", neighborhood: "Puerto Madero", city: "Ciudad Autonoma de Buenos Aires", kind: "APARTMENT",
    rooms: 4, bedrooms: 3, bathrooms: 3, area: 165, garage: true, amenities: "Vista al río, pileta, seguridad 24 h",
    operation: "SALE", price: 520_000, expenses: 380_000, title: "Piso con vista al río en Puerto Madero",
    description: "Piso alto con vista abierta al río, tres suites, cocina con isla y dos cocheras.",
    photos: [img("1545324418-cc1a3fa10c00"), img("1600607687939-ce8a6c25118c")],
  },
  {
    name: "Casa Olivos", neighborhood: "Olivos", city: "Vicente López", kind: "HOUSE",
    rooms: 5, bedrooms: 3, bathrooms: 2, area: 240, garage: true, amenities: "Jardín, parrilla",
    operation: "SALE", price: 275_000, title: "Casa familiar en Olivos",
    description: "Casa en una planta con jardín al fondo, a cuatro cuadras de la estación. Tres dormitorios y escritorio.",
    photos: [img("1564013799919-ab600027ffc6"), img("1580587771525-78b9dba3b914")],
  },
  {
    name: "Edificio Rivadavia", neighborhood: "Caballito", city: "Ciudad Autonoma de Buenos Aires", kind: "APARTMENT",
    rooms: 2, bedrooms: 1, bathrooms: 1, area: 44, amenities: "Cerca del subte A",
    operation: "RENT", price: 620_000, expenses: 70_000, title: "2 ambientes cerca del subte en Caballito",
    description: "A una cuadra del subte A. Living con balcón francés, cocina integrada y dormitorio con placard.",
    photos: [img("1486406146926-c627a92ad1ab"), img("1554995207-c18c203602cb")],
  },
  {
    name: "Casa Nordelta", neighborhood: "Nordelta", city: "Tigre", kind: "HOUSE",
    rooms: 6, bedrooms: 4, bathrooms: 4, area: 380, garage: true, amenities: "Barrio cerrado, laguna, pileta",
    operation: "SALE", price: 650_000, expenses: 260_000, title: "Casa en barrio cerrado en Nordelta",
    description: "Casa sobre la laguna en barrio cerrado con seguridad. Cuatro suites, pileta y muelle propio.",
    photos: [img("1613490493576-7fde63acd811"), img("1605276374104-dee2a0ed3cd6")],
  },
  {
    name: "Casa Saavedra", neighborhood: "Saavedra", city: "Ciudad Autonoma de Buenos Aires", kind: "HOUSE",
    rooms: 4, bedrooms: 3, bathrooms: 2, area: 160, garage: true, amenities: "Jardín, cochera",
    operation: "RENT", price: 1_350_000, title: "Casa con jardín en Saavedra",
    description: "Casa luminosa con jardín, tres dormitorios y cochera, a metros del Parque Saavedra.",
    photos: [img("1568605114967-8130f3a36994"), img("1598928506311-c55ded91a20c")],
    reserved: true,
  },
];

export async function seedCatalogo(orgId: string): Promise<void> {
  const agents = await db.user.findMany({
    where: { orgId, isActive: true, role: { in: ["AGENT", "MANAGER"] } },
    orderBy: { fullName: "asc" },
    select: { id: true },
  });

  for (const [i, s] of CATALOG.entries()) {
    const property = await db.property.create({
      data: {
        orgId,
        name: s.name,
        kind: s.kind === "HOUSE" ? "HOUSE" : "APARTMENT_BUILDING",
        addressLine: s.name,
        neighborhood: s.neighborhood,
        city: s.city,
      },
    });
    const unit = await db.unit.create({
      data: {
        orgId,
        propertyId: property.id,
        label: s.kind === "HOUSE" ? "Casa" : "Unidad",
        kind: s.kind,
        rooms: s.rooms,
        bedrooms: s.bedrooms,
        bathrooms: s.bathrooms,
        areaTotalM2: s.area,
        areaCoveredM2: Math.round(s.area * 0.85),
        hasGarage: s.garage ?? false,
        amenities: s.amenities,
      },
    });
    const code = await nextNumber(db, orgId, "LISTING");
    await db.listing.create({
      data: {
        orgId,
        unitId: unit.id,
        code,
        operation: s.operation,
        status: s.reserved ? "RESERVED" : "ACTIVE",
        priceCents: BigInt(s.price * 100),
        currency: s.operation === "SALE" ? "USD" : "ARS",
        expensesCents: s.expenses ? BigInt(s.expenses * 100) : null,
        title: s.title,
        description: s.description,
        photoUrls: s.photos.join("\n"),
        isPublic: true,
        exclusive: i % 3 === 0,
        commissionPct: s.operation === "SALE" ? 0.03 : 0.05,
        agentId: agents.length ? agents[i % agents.length]!.id : null,
        publishedAt: addDays(today(), -((i * 3) % 40)),
        authorizationUntil: addDays(today(), 120),
      },
    });
  }
  console.log(`  ${CATALOG.length} propiedades de muestra en el sitio.`);
}
