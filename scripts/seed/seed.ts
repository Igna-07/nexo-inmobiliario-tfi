import "dotenv/config";

import { db } from "@/backend/database/db";
import { hashPassword } from "@/backend/auth/password";
import { initSeries } from "@/backend/services/organization/numbering";
import { seedDefaultRules } from "@/backend/services/messaging/automation-defaults";
import { addMonths, civilDate, periodOf, periodsBetween, today } from "@/shared/utils/dates";
import { fromUnits, formatMoney } from "@/shared/utils/money";
import { issueInvoice, refreshOverdueInvoices } from "@/backend/services/finance/billing";
import { registerPayment, getOpenItems } from "@/backend/services/finance/collections";
import { applyLeaseAdjustment } from "@/backend/services/rentals/index-engine";
import { previewSettlement, issueSettlement } from "@/backend/services/finance/settlements";
import { seedComercial } from "./seed-comercial";
import { seedConsorcio } from "./seed-consorcio";
import { seedCatalogo } from "./seed-catalogo";
import { seedChats } from "./seed-chats";
import {
  ensureChartOfAccounts,
  syncWorkOrderEntry,
} from "@/backend/services/finance/accounting";
import { buildAdjustmentSchedule, nextAdjustmentDate } from "@/backend/services/rentals/index-engine";

/**
 * Carga una cartera de demostracion realista.
 *
 * No es un "hola mundo": genera contratos con fechas de inicio escalonadas a lo
 * largo de dos anios, corre el devengo mes por mes, aplica los ajustes por ICL
 * con la serie REAL del BCRA y registra cobranzas completas, parciales y
 * ausentes. El objetivo es que el sistema arranque con la clase de desorden que
 * tiene una cartera de verdad, porque es ahi donde se ven los errores.
 *
 *   npm run db:seed
 */

const PASSWORD = "demo1234";

async function main() {
  console.log("Limpiando datos previos...");
  // El orden respeta las dependencias; IndexValue NO se borra: la serie del
  // BCRA es cara de traer y no depende de la organizacion.
  await db.consortiumPayslip.deleteMany();
  await db.consortiumEmployee.deleteMany();
  await db.consortiumCharge.deleteMany();
  await db.consortiumPayment.deleteMany();
  await db.consortiumExpense.deleteMany();
  await db.consortiumLiquidation.deleteMany();
  await db.consortiumUnit.deleteMany();
  await db.consortium.deleteMany();
  await db.deal.deleteMany();
  await db.listing.deleteMany();
  await db.settledShare.deleteMany();
  await db.settlementLine.deleteMany();
  await db.ownerSettlement.deleteMany();
  await db.paymentAllocation.deleteMany();
  await db.payment.deleteMany();
  await db.invoiceItem.deleteMany();
  await db.invoice.deleteMany();
  await db.leaseAdjustment.deleteMany();
  await db.leaseRecurringCharge.deleteMany();
  await db.leaseParty.deleteMany();
  await db.lease.deleteMany();
  await db.ownership.deleteMany();
  // Antes que las unidades: una orden de trabajo y un reclamo no pueden quedar
  // sin unidad (onDelete: Restrict), porque son lo que se le descuenta al
  // propietario en la liquidacion.
  await db.workOrder.deleteMany();
  await db.maintenanceRequest.deleteMany();
  await db.unit.deleteMany();
  await db.property.deleteMany();
  await db.journalLine.deleteMany();
  await db.journalEntry.deleteMany();
  await db.account.deleteMany();
  await db.activity.deleteMany();
  await db.lead.deleteMany();
  await db.document.deleteMany();
  await db.notification.deleteMany();
  await db.auditLog.deleteMany();
  await db.chatMessage.deleteMany();
  await db.conversation.deleteMany();
  await db.outboundMessage.deleteMany();
  await db.automationRule.deleteMany();
  await db.integration.deleteMany();
  await db.user.deleteMany();
  await db.numberSeries.deleteMany();
  await db.contact.deleteMany();
  await db.organization.deleteMany();

  // --- Organizacion --------------------------------------------------------
  console.log("Creando la inmobiliaria...");
  const org = await db.organization.create({
    data: {
      name: "Renta Propiedades",
      slug: "renta-propiedades",
      countryCode: "AR",
      currency: "ARS",
      taxId: "30-71234567-8",
      rpaNumber: "1287",
      email: "administracion@rentapropiedades.ar",
      phone: "+54 11 4788-9900",
      addressLine: "Av. Cabildo 2450, Piso 4",
      city: "Ciudad Autonoma de Buenos Aires",
      province: "CABA",
      defaultCommissionRate: 0.08,
      defaultPunitiveRate: 0.001,
      defaultGraceDays: 5,
      defaultDueDay: 10,
    },
  });

  await db.$transaction(async (tx) => initSeries(tx, org.id));

  const rulesCreated = await seedDefaultRules(org.id);
  console.log(`  ${rulesCreated} reglas de automatizacion cargadas.`);

  // --- Plan de cuentas -----------------------------------------------------
  console.log("Creando el plan de cuentas...");
  await ensureChartOfAccounts(db, org.id);

  // --- Usuarios del staff --------------------------------------------------
  console.log("Creando usuarios...");
  const hash = await hashPassword(PASSWORD);

  await db.user.createMany({
    data: [
      {
        orgId: org.id,
        email: "admin@renta.ar",
        passwordHash: hash,
        fullName: "Ignacio Gordillo",
        role: "ADMIN",
        phone: "+54 11 5555-1000",
      },
      {
        orgId: org.id,
        email: "gerencia@renta.ar",
        passwordHash: hash,
        fullName: "Marina Duarte",
        role: "MANAGER",
      },
      {
        orgId: org.id,
        email: "contable@renta.ar",
        passwordHash: hash,
        fullName: "Sergio Palma",
        role: "ACCOUNTANT",
      },
      // Equipo comercial: captan propiedades y cierran operaciones.
      {
        orgId: org.id,
        email: "lucas@renta.ar",
        passwordHash: hash,
        fullName: "Lucas Ferrari",
        role: "AGENT",
        phone: "+54 11 5555-2001",
      },
      {
        orgId: org.id,
        email: "valentina@renta.ar",
        passwordHash: hash,
        fullName: "Valentina Rios",
        role: "AGENT",
        phone: "+54 11 5555-2002",
      },
      {
        orgId: org.id,
        email: "tomas@renta.ar",
        passwordHash: hash,
        fullName: "Tomas Rey",
        role: "AGENT",
        phone: "+54 11 5555-2003",
      },
    ],
  });

  // --- Propietarios --------------------------------------------------------
  console.log("Creando propietarios e inquilinos...");

  const ownerSpecs = [
    { first: "Roberto", last: "Ferreyra", doc: "12345678", cbu: "0170099220000012345678" },
    { first: "Alicia", last: "Bermudez", doc: "16789012", cbu: "0070055530004098765432" },
    { first: "Hector", last: "Sosa", doc: "20456789", cbu: "0110599520000012349876" },
    { first: "Nora", last: "Quiroga", doc: "22334455", cbu: "0720123488000045612378" },
    { first: "Daniel", last: "Ibarra", doc: "18998877", cbu: "0290000110000098765412" },
  ];

  const owners = [];
  for (const spec of ownerSpecs) {
    owners.push(
      await db.contact.create({
        data: {
          orgId: org.id,
          kind: "PERSON",
          firstName: spec.first,
          lastName: spec.last,
          displayName: `${spec.last}, ${spec.first}`,
          docType: "DNI",
          docNumber: spec.doc,
          taxStatus: "MONOTRIBUTO",
          email: `${spec.first.toLowerCase()}.${spec.last.toLowerCase()}@mail.com`,
          phone: `+54 11 6${Math.floor(100 + Math.random() * 899)}-${Math.floor(1000 + Math.random() * 8999)}`,
          city: "Ciudad Autonoma de Buenos Aires",
          province: "CABA",
          isOwner: true,
          bankName: "Banco Galicia",
          bankCbu: spec.cbu,
          bankHolder: `${spec.first} ${spec.last}`,
        },
      }),
    );
  }

  // Condominio: Alicia y Hector comparten una unidad al 50%.
  const tenantSpecs = [
    { first: "Camila", last: "Rossi", doc: "38112233" },
    { first: "Julian", last: "Peralta", doc: "35998877" },
    { first: "Sofia", last: "Vega", doc: "40223344" },
    { first: "Matias", last: "Alonso", doc: "33445566" },
    { first: "Lucia", last: "Medina", doc: "37665544" },
    { first: "Federico", last: "Ojeda", doc: "31229988" },
    { first: "Valentina", last: "Cabrera", doc: "41556677" },
    { first: "Gonzalo", last: "Roldan", doc: "34778899" },
    { first: "Micaela", last: "Suarez", doc: "39001122" },
  ];

  const tenants = [];
  for (const spec of tenantSpecs) {
    tenants.push(
      await db.contact.create({
        data: {
          orgId: org.id,
          kind: "PERSON",
          firstName: spec.first,
          lastName: spec.last,
          displayName: `${spec.last}, ${spec.first}`,
          docType: "DNI",
          docNumber: spec.doc,
          taxStatus: "CF",
          email: `${spec.first.toLowerCase()}${spec.last.toLowerCase()}@mail.com`,
          phone: `+54 11 3${Math.floor(100 + Math.random() * 899)}-${Math.floor(1000 + Math.random() * 8999)}`,
          city: "Ciudad Autonoma de Buenos Aires",
          province: "CABA",
          isTenant: true,
        },
      }),
    );
  }

  // Un garante y un proveedor, para que los modulos no arranquen vacios.
  const guarantor = await db.contact.create({
    data: {
      orgId: org.id,
      kind: "PERSON",
      firstName: "Elena",
      lastName: "Rossi",
      displayName: "Rossi, Elena",
      docType: "DNI",
      docNumber: "14556677",
      isGuarantor: true,
      email: "elena.rossi@mail.com",
      city: "Ciudad Autonoma de Buenos Aires",
    },
  });

  await db.contact.create({
    data: {
      orgId: org.id,
      kind: "COMPANY",
      companyName: "Plomeria del Norte SRL",
      displayName: "Plomeria del Norte SRL",
      docType: "CUIT",
      docNumber: "30-70998877-4",
      taxStatus: "RI",
      isVendor: true,
      email: "contacto@plomerianorte.ar",
      phone: "+54 11 4555-7788",
    },
  });

  // --- Inmuebles y unidades ------------------------------------------------
  console.log("Creando inmuebles...");

  const propBelgrano = await db.property.create({
    data: {
      orgId: org.id,
      name: "Edificio Cabildo",
      kind: "APARTMENT_BUILDING",
      addressLine: "Av. Cabildo",
      addressNumber: "1875",
      neighborhood: "Belgrano",
      city: "Ciudad Autonoma de Buenos Aires",
      province: "CABA",
      postalCode: "C1428",
      hoaName: "Consorcio Cabildo 1875",
      hoaContact: "admin@consorciocabildo.ar",
    },
  });

  const propPalermo = await db.property.create({
    data: {
      orgId: org.id,
      name: "Edificio Gorriti",
      kind: "APARTMENT_BUILDING",
      addressLine: "Gorriti",
      addressNumber: "4520",
      neighborhood: "Palermo",
      city: "Ciudad Autonoma de Buenos Aires",
      province: "CABA",
      postalCode: "C1414",
      hoaName: "Consorcio Gorriti 4520",
    },
  });

  const propCaballito = await db.property.create({
    data: {
      orgId: org.id,
      name: "Casa Rivadavia",
      kind: "HOUSE",
      addressLine: "Av. Rivadavia",
      addressNumber: "5312",
      neighborhood: "Caballito",
      city: "Ciudad Autonoma de Buenos Aires",
      province: "CABA",
      postalCode: "C1424",
    },
  });

  interface UnitSpec {
    property: typeof propBelgrano;
    label: string;
    kind: string;
    rooms: number;
    bedrooms: number;
    areaTotalM2: number;
    ownerIndexes: { index: number; share: number }[];
    expensasUnits: number;
  }

  const unitSpecs: UnitSpec[] = [
    { property: propBelgrano, label: "2 A", kind: "APARTMENT", rooms: 3, bedrooms: 2, areaTotalM2: 68, ownerIndexes: [{ index: 0, share: 1 }], expensasUnits: 95000 },
    { property: propBelgrano, label: "2 B", kind: "APARTMENT", rooms: 2, bedrooms: 1, areaTotalM2: 45, ownerIndexes: [{ index: 0, share: 1 }], expensasUnits: 72000 },
    { property: propBelgrano, label: "3 A", kind: "APARTMENT", rooms: 3, bedrooms: 2, areaTotalM2: 70, ownerIndexes: [{ index: 1, share: 0.5 }, { index: 2, share: 0.5 }], expensasUnits: 98000 },
    { property: propBelgrano, label: "3 B", kind: "APARTMENT", rooms: 2, bedrooms: 1, areaTotalM2: 46, ownerIndexes: [{ index: 3, share: 1 }], expensasUnits: 73000 },
    { property: propBelgrano, label: "PB Local", kind: "RETAIL", rooms: 1, bedrooms: 0, areaTotalM2: 55, ownerIndexes: [{ index: 4, share: 1 }], expensasUnits: 120000 },
    { property: propPalermo, label: "1 A", kind: "APARTMENT", rooms: 2, bedrooms: 1, areaTotalM2: 42, ownerIndexes: [{ index: 1, share: 1 }], expensasUnits: 88000 },
    { property: propPalermo, label: "1 B", kind: "APARTMENT", rooms: 3, bedrooms: 2, areaTotalM2: 64, ownerIndexes: [{ index: 1, share: 1 }], expensasUnits: 105000 },
    { property: propPalermo, label: "2 A", kind: "APARTMENT", rooms: 1, bedrooms: 0, areaTotalM2: 33, ownerIndexes: [{ index: 2, share: 1 }], expensasUnits: 68000 },
    { property: propPalermo, label: "Cochera 4", kind: "GARAGE", rooms: 0, bedrooms: 0, areaTotalM2: 12, ownerIndexes: [{ index: 2, share: 1 }], expensasUnits: 25000 },
    { property: propCaballito, label: "Unica", kind: "HOUSE", rooms: 5, bedrooms: 3, areaTotalM2: 140, ownerIndexes: [{ index: 3, share: 1 }], expensasUnits: 0 },
  ];

  const units = [];
  for (const spec of unitSpecs) {
    const unit = await db.unit.create({
      data: {
        orgId: org.id,
        propertyId: spec.property.id,
        label: spec.label,
        // El piso y la puerta se guardan separados: es como se elige un
        // departamento al cargar un inquilino ("3 B" = piso 3, puerta B).
        floor: spec.label.includes(" ") ? spec.label.split(" ")[0] : null,
        number: spec.label.includes(" ") ? spec.label.split(" ").slice(1).join(" ") : spec.label,
        kind: spec.kind,
        status: "AVAILABLE",
        rooms: spec.rooms,
        bedrooms: spec.bedrooms,
        bathrooms: spec.bedrooms > 0 ? 1 : 0,
        areaTotalM2: spec.areaTotalM2,
        areaCoveredM2: spec.areaTotalM2 * 0.9,
        hasGarage: spec.kind === "GARAGE",
      },
    });

    for (const o of spec.ownerIndexes) {
      await db.ownership.create({
        data: {
          unitId: unit.id,
          ownerId: owners[o.index]!.id,
          share: o.share,
          isPrimary: o.share >= 0.5,
          startDate: civilDate(2019, 1, 1),
        },
      });
    }

    units.push({ unit, spec });
  }

  // --- Contratos -----------------------------------------------------------
  console.log("Creando contratos...");

  const now = today();

  /**
   * Contratos escalonados hacia atras en el tiempo. Los mas viejos ya pasaron
   * por varios ajustes por ICL, asi que la cartera arranca con historial real
   * en vez de con todos los alquileres en su valor original.
   */
  interface LeaseSpec {
    unitIndex: number;
    tenantIndex: number;
    monthsAgo: number;
    termMonths: number;
    rentUnits: number;
    index: "ICL" | "UVA" | "FIXED_PCT" | "NONE";
    adjustmentMonths: number;
    fixedPct?: number;
    withGuarantor?: boolean;
  }

  const leaseSpecs: LeaseSpec[] = [
    { unitIndex: 0, tenantIndex: 0, monthsAgo: 22, termMonths: 36, rentUnits: 310000, index: "ICL", adjustmentMonths: 3, withGuarantor: true },
    { unitIndex: 1, tenantIndex: 1, monthsAgo: 15, termMonths: 24, rentUnits: 265000, index: "ICL", adjustmentMonths: 4 },
    { unitIndex: 2, tenantIndex: 2, monthsAgo: 10, termMonths: 24, rentUnits: 420000, index: "ICL", adjustmentMonths: 3 },
    { unitIndex: 3, tenantIndex: 3, monthsAgo: 7, termMonths: 24, rentUnits: 330000, index: "ICL", adjustmentMonths: 6 },
    { unitIndex: 4, tenantIndex: 4, monthsAgo: 13, termMonths: 36, rentUnits: 850000, index: "ICL", adjustmentMonths: 3 },
    { unitIndex: 5, tenantIndex: 5, monthsAgo: 5, termMonths: 24, rentUnits: 380000, index: "FIXED_PCT", adjustmentMonths: 3, fixedPct: 0.075 },
    { unitIndex: 6, tenantIndex: 6, monthsAgo: 19, termMonths: 24, rentUnits: 520000, index: "ICL", adjustmentMonths: 4 },
    { unitIndex: 7, tenantIndex: 7, monthsAgo: 3, termMonths: 24, rentUnits: 295000, index: "UVA", adjustmentMonths: 6 },
    { unitIndex: 9, tenantIndex: 8, monthsAgo: 8, termMonths: 36, rentUnits: 980000, index: "ICL", adjustmentMonths: 3 },
  ];

  const leases = [];

  for (const spec of leaseSpecs) {
    const { unit, spec: unitSpec } = units[spec.unitIndex]!;
    const tenant = tenants[spec.tenantIndex]!;

    const startDate = addMonths(civilDate(now.getUTCFullYear(), now.getUTCMonth() + 1, 1), -spec.monthsAgo);
    const endDate = addMonths(startDate, spec.termMonths);
    const rentCents = fromUnits(spec.rentUnits);

    const number = await db.$transaction(async (tx) => {
      const { nextNumber } = await import("@/backend/services/organization/numbering");
      return nextNumber(tx, org.id, "LEASE");
    });

    const lease = await db.lease.create({
      data: {
        orgId: org.id,
        unitId: unit.id,
        number,
        status: "ACTIVE",
        startDate,
        endDate,
        moveInDate: startDate,
        currency: "ARS",
        currentRentCents: BigInt(rentCents),
        baseRentCents: BigInt(rentCents),
        adjustmentIndex: spec.index,
        adjustmentMonths: spec.adjustmentMonths,
        adjustmentFixedPct: spec.fixedPct ?? null,
        adjustmentAnchorDate: startDate,
        nextAdjustmentDate: nextAdjustmentDate({
          anchorDate: startDate,
          endDate,
          adjustmentMonths: spec.adjustmentMonths,
          indexKind: spec.index,
        }),
        dueDay: 10,
        graceDays: 5,
        punitiveRate: 0.001,
        commissionRate: 0.08,
        commissionMode: "PERCENT_OF_COLLECTED",
        depositCents: BigInt(rentCents),
        depositMonths: 1,
        guaranteeKind: spec.withGuarantor ? "PROPERTY" : "SURETY_BOND",
        parties: {
          create: [
            { contactId: tenant.id, role: "TENANT", isPrimary: true },
            ...(spec.withGuarantor
              ? [{ contactId: guarantor.id, role: "GUARANTOR", isPrimary: false }]
              : []),
          ],
        },
        recurringCharges: {
          create:
            unitSpec.expensasUnits > 0
              ? [
                  {
                    kind: "EXPENSAS",
                    label: "Expensas ordinarias",
                    amountMode: "FIXED",
                    amountCents: BigInt(fromUnits(unitSpec.expensasUnits)),
                    payableTo: "THIRD_PARTY",
                    followsAdjustment: false,
                    isActive: true,
                  },
                ]
              : [],
        },
      },
    });

    await db.unit.update({
      where: { id: unit.id },
      data: { status: "OCCUPIED" },
    });

    leases.push({ lease, spec, startDate, endDate });
  }

  // --- Ajustes historicos --------------------------------------------------
  console.log("Aplicando ajustes historicos con la serie real del BCRA...");

  let adjustmentsApplied = 0;
  for (const { lease, spec, startDate, endDate } of leases) {
    const schedule = buildAdjustmentSchedule({
      startDate,
      endDate,
      adjustmentMonths: spec.adjustmentMonths,
      indexKind: spec.index,
    });

    for (const entry of schedule) {
      if (entry.effectiveDate > now) break;
      try {
        const result = await applyLeaseAdjustment({
          orgId: org.id,
          leaseId: lease.id,
          effectiveDate: entry.effectiveDate,
          notes: `Ajuste automatico #${entry.ordinal}`,
        });
        if (result) adjustmentsApplied++;
      } catch (error) {
        console.warn(
          `  Ajuste omitido en ${lease.number}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  }
  console.log(`  ${adjustmentsApplied} ajustes aplicados.`);

  // --- Devengo mes a mes ---------------------------------------------------
  console.log("Corriendo el devengo historico...");

  let invoicesIssued = 0;
  for (const { lease, startDate } of leases) {
    const periods = periodsBetween(periodOf(startDate), periodOf(now));
    for (const period of periods) {
      try {
        await issueInvoice({ leaseId: lease.id, period });
        invoicesIssued++;
      } catch {
        // Un periodo sin conceptos facturables no es un error.
      }
    }
  }
  console.log(`  ${invoicesIssued} cuotas emitidas.`);

  // --- Cobranzas -----------------------------------------------------------
  console.log("Registrando cobranzas...");

  /**
   * Perfiles de pago deliberadamente distintos, para que el tablero muestre
   * morosidad real y no una cartera perfecta que nunca existe.
   */
  const PROFILES: Record<number, "AL_DIA" | "PARCIAL" | "MOROSO" | "ADELANTADO"> = {
    0: "AL_DIA",
    1: "AL_DIA",
    2: "PARCIAL",
    3: "AL_DIA",
    4: "MOROSO",
    5: "AL_DIA",
    6: "PARCIAL",
    7: "AL_DIA",
    8: "ADELANTADO",
  };

  let paymentsMade = 0;

  for (let i = 0; i < leases.length; i++) {
    const { lease } = leases[i]!;
    const profile = PROFILES[i] ?? "AL_DIA";

    const invoices = await db.invoice.findMany({
      where: { leaseId: lease.id },
      orderBy: [{ periodYear: "asc" }, { periodMonth: "asc" }],
      select: { id: true, totalCents: true, dueDate: true, periodYear: true, periodMonth: true },
    });

    // Cuantas cuotas quedan sin pagar al final de la serie.
    const unpaidTail =
      profile === "MOROSO" ? 3 : profile === "PARCIAL" ? 1 : profile === "ADELANTADO" ? -1 : 1;

    for (let k = 0; k < invoices.length; k++) {
      const invoice = invoices[k]!;
      const isTail = k >= invoices.length - Math.max(unpaidTail, 0);

      if (profile === "MOROSO" && isTail) continue;

      let amount = Number(invoice.totalCents);

      if (profile === "PARCIAL" && isTail) {
        amount = Math.round(amount * 0.6);
      } else if (profile === "AL_DIA" && isTail) {
        continue; // la cuota del mes en curso todavia no se cobro
      }

      if (amount <= 0) continue;

      // Se paga cerca del vencimiento, a veces con unos dias de atraso.
      const drift = profile === "PARCIAL" ? 9 : Math.floor(Math.random() * 6) - 2;
      const paymentDate = new Date(invoice.dueDate.getTime() + drift * 86_400_000);

      try {
        await registerPayment({
          orgId: org.id,
          leaseId: lease.id,
          amountCents: amount,
          paymentDate: paymentDate > now ? now : paymentDate,
          method: Math.random() > 0.3 ? "TRANSFER" : "CASH",
          payerId: null,
        });
        paymentsMade++;
      } catch (error) {
        console.warn(
          `  Cobro omitido en ${lease.number}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  }
  console.log(`  ${paymentsMade} cobros registrados.`);

  // --- Liquidaciones del mes anterior --------------------------------------
  console.log("Generando liquidaciones a propietarios...");

  const lastPeriod = periodOf(addMonths(now, -1));
  let settlementsIssued = 0;

  for (const owner of owners) {
    try {
      const preview = await previewSettlement({
        orgId: org.id,
        ownerId: owner.id,
        period: lastPeriod,
      });
      if (preview.lines.length === 0) continue;

      await issueSettlement({
        orgId: org.id,
        ownerId: owner.id,
        period: lastPeriod,
      });
      settlementsIssued++;
    } catch (error) {
      console.warn(
        `  Liquidacion omitida para ${owner.displayName}: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
  console.log(`  ${settlementsIssued} liquidaciones emitidas.`);

  // --- Conversaciones de demostracion --------------------------------------
  //
  // Se cargan a mano, sin llamar a OpenAI, para que la bandeja se pueda ver
  // funcionando antes de configurar ninguna credencial. Los textos son los que
  // el bot produciria de verdad: los importes salen de la cartera real recien
  // creada, no son inventados.
  // --- Usuarios de portal --------------------------------------------------
  //
  // Un inquilino y un propietario con acceso al portal. `contactId` es lo que
  // los ata a su ficha: sin eso el portal no sabe de quien mostrar los datos y
  // el layout los rebota.
  console.log("Creando accesos al portal...");

  const portalTenant = tenants[4]!; // Medina, Lucia: tiene deuda, se ve mejor
  const portalOwner = owners[1]!; // Bermudez, Alicia: tiene condominio

  // PIN fijo SOLO para la demostracion: el inquilino entra en /ingresar con su
  // documento y estos 6 numeros. En una instalacion real lo genera el equipo al
  // azar desde Inquilinos y se muestra una sola vez.
  const DEMO_PIN = "407213";
  const demoPinHash = await hashPassword(DEMO_PIN);

  await db.user.create({
    data: {
      orgId: org.id,
      email: "lucia@mail.com",
      passwordHash: hash,
      fullName: portalTenant.displayName,
      role: "TENANT",
      contactId: portalTenant.id,
      phone: portalTenant.phone,
      pinHash: demoPinHash,
      pinSetAt: new Date(),
    },
  });

  await db.user.create({
    data: {
      orgId: org.id,
      email: "alicia@mail.com",
      passwordHash: hash,
      fullName: portalOwner.displayName,
      role: "LANDLORD",
      contactId: portalOwner.id,
      phone: portalOwner.phone,
      pinHash: demoPinHash,
      pinSetAt: new Date(),
    },
  });

  console.log(`  2 accesos creados (inquilino y propietario). PIN de demo: ${DEMO_PIN}`);

  console.log("Cargando conversaciones de demostracion...");

  const chatTenant = tenants[4]!; // Medina, Lucia: es la morosa de la cartera
  const chatLease = leases.find(
    (l) => l.spec.tenantIndex === 4,
  )?.lease;

  if (chatLease) {
    const openItems = await getOpenItems(chatLease.id);
    const debt = openItems.reduce((acc, i) => acc + i.balanceCents, 0);
    const detail = openItems
      .slice(0, 3)
      .map((i) => `- ${i.label}: ${formatMoney(i.balanceCents)}`)
      .join("\n");

    const base = Date.now() - 3 * 3_600_000;
    const at = (minutes: number) => new Date(base + minutes * 60_000);

    const conversation = await db.conversation.create({
      data: {
        orgId: org.id,
        channel: "WHATSAPP",
        address: "5491134564865",
        contactId: chatTenant.id,
        handledBy: "BOT",
        // Ventana abierta: permite probar la respuesta manual desde la bandeja.
        windowExpiresAt: new Date(Date.now() + 21 * 3_600_000),
        lastMessageAt: at(6),
      },
    });

    const turns = [
      { role: "USER", body: "hola, cuanto debo?", at: 0 },
      {
        role: "TOOL",
        body:
          `Saldo total pendiente: ${formatMoney(debt)}.\nDetalle:\n${detail}`,
        toolName: "consultar_saldo",
        at: 0,
      },
      {
        role: "ASSISTANT",
        body:
          `Hola Lucia. Hoy figura un saldo de ${formatMoney(debt)}. ` +
          "Se compone del alquiler y las expensas de los ultimos meses. Queres que te pase el detalle?",
        at: 1,
        tokensIn: 820,
        tokensOut: 48,
      },
      { role: "USER", body: "si porfa. y hasta cuando tengo tiempo", at: 3 },
      {
        role: "TOOL",
        body: `Cuota vencida el 10/08/2026. Punitorios corriendo desde el dia 15.`,
        toolName: "consultar_proximo_vencimiento",
        at: 3,
      },
      {
        role: "ASSISTANT",
        body:
          "La cuota de agosto vencio el 10. Desde el 15 corren intereses por mora, " +
          "asi que cuanto antes la regularices, menos se suma. Si necesitas acordar una forma de pago, " +
          "te derivo con alguien del equipo.",
        at: 4,
        tokensIn: 1150,
        tokensOut: 62,
      },
      { role: "USER", body: "si, quiero ver de arreglar un plan de pago", at: 6 },
      {
        role: "TOOL",
        body: "Conversacion derivada al equipo.",
        toolName: "derivar_a_persona",
        at: 6,
      },
      {
        role: "ASSISTANT",
        body:
          "Listo, le paso tu consulta al equipo. En breve te contacta alguien para ver el plan de pago.",
        at: 6,
        tokensIn: 1380,
        tokensOut: 34,
      },
    ];

    for (const turn of turns) {
      await db.chatMessage.create({
        data: {
          conversationId: conversation.id,
          role: turn.role,
          body: turn.body,
          toolName: turn.toolName ?? null,
          toolResult: turn.toolName ? "OK" : null,
          tokensIn: turn.tokensIn ?? null,
          tokensOut: turn.tokensOut ?? null,
          createdAt: at(turn.at),
        },
      });
    }

    // El pedido de plan de pago toca plata, asi que el bot deriva.
    await db.conversation.update({
      where: { id: conversation.id },
      data: {
        handledBy: "HUMAN",
        escalatedAt: at(6),
        escalationReason: "El inquilino pidio acordar un plan de pago",
        awaitingSince: at(6),
      },
    });

    await db.notification.create({
      data: {
        orgId: org.id,
        kind: "SYSTEM",
        title: "WhatsApp derivado: Lucia",
        body: "El inquilino pidio acordar un plan de pago",
        link: "/conversaciones",
        severity: "WARN",
      },
    });

    console.log("  1 conversacion de inquilino cargada.");
  }

  // --- Mantenimiento y CRM -------------------------------------------------
  console.log("Cargando mantenimiento y prospectos...");

  const vendor = await db.contact.findFirst({
    where: { orgId: org.id, isVendor: true },
    select: { id: true },
  });

  const maintenanceSpecs = [
    { unitIndex: 0, title: "Perdida de agua en bajo mesada", priority: "HIGH", status: "IN_PROGRESS" },
    { unitIndex: 2, title: "Termotanque no enciende", priority: "EMERGENCY", status: "ASSIGNED" },
    { unitIndex: 6, title: "Humedad en pared del dormitorio", priority: "MEDIUM", status: "OPEN" },
    { unitIndex: 4, title: "Cambio de cerradura del local", priority: "LOW", status: "RESOLVED" },
  ];

  for (const m of maintenanceSpecs) {
    const { unit } = units[m.unitIndex]!;
    const number = await db.$transaction(async (tx) => {
      const { nextNumber } = await import("@/backend/services/organization/numbering");
      return nextNumber(tx, org.id, "MAINTENANCE");
    });

    const request = await db.maintenanceRequest.create({
      data: {
        orgId: org.id,
        propertyId: unit.propertyId,
        unitId: unit.id,
        number,
        title: m.title,
        description: "Reportado por el inquilino desde el portal.",
        priority: m.priority,
        status: m.status,
        reportedBy: "TENANT",
        costResponsibility: "OWNER",
        resolvedAt: m.status === "RESOLVED" ? addMonths(now, 0) : null,
      },
    });

    if (m.status !== "OPEN" && vendor) {
      const woNumber = await db.$transaction(async (tx) => {
        const { nextNumber } = await import("@/backend/services/organization/numbering");
        return nextNumber(tx, org.id, "WORK_ORDER");
      });

      const wo = await db.workOrder.create({
        data: {
          orgId: org.id,
          requestId: request.id,
          vendorId: vendor.id,
          number: woNumber,
          description: m.title,
          status: m.status === "RESOLVED" ? "DONE" : "IN_PROGRESS",
          quotedCents: BigInt(fromUnits(85000)),
          actualCents: m.status === "RESOLVED" ? BigInt(fromUnits(92000)) : null,
          chargeToOwner: true,
        },
      });
      await syncWorkOrderEntry(db, org.id, wo.id);
    }
  }

  const leadSpecs = [
    { fullName: "Brenda Aguirre", source: "PORTAL", status: "NEW", unitIndex: 8 },
    { fullName: "Ramiro Costa", source: "WEB", status: "CONTACTED", unitIndex: 8 },
    { fullName: "Paula Nunez", source: "WHATSAPP", status: "VISIT_SCHEDULED", unitIndex: 8 },
    { fullName: "Ezequiel Farias", source: "REFERRAL", status: "QUALIFIED", unitIndex: 8 },
  ];

  for (const l of leadSpecs) {
    await db.lead.create({
      data: {
        orgId: org.id,
        unitId: units[l.unitIndex]!.unit.id,
        fullName: l.fullName,
        email: `${l.fullName.split(" ")[0]!.toLowerCase()}@mail.com`,
        phone: "+54 11 5000-0000",
        source: l.source,
        interest: "RENT",
        status: l.status,
        budgetCents: BigInt(fromUnits(400000)),
        message: "Consulto por disponibilidad y requisitos.",
      },
    });
  }

  // --- Mora y punitorios ---------------------------------------------------
  // Las cuotas nacen ISSUED; recien esta corrida las marca vencidas y devenga
  // los punitorios. Es el mismo proceso que corre a diario en produccion
  // (scripts/ops/daily.ts), asi que la demo arranca en un estado coherente.
  console.log("Recalculando mora y punitorios...");
  const mora = await refreshOverdueInvoices({ orgId: org.id, asOf: now });
  console.log(
    `  ${mora.updated} cuotas actualizadas, ${formatMoney(mora.totalPunitiveCents)} de punitorios.`,
  );

  // --- Comercial: publicaciones, busquedas y visitas -------------------------
  console.log("Cargando la cartera comercial...");
  await seedComercial(org.id);
  await seedCatalogo(org.id);
  await seedChats(org.id);

  // --- Consorcios: un edificio administrado con dos meses liquidados --------
  console.log("Cargando el consorcio de demostracion...");
  await seedConsorcio(org.id);

  // --- Resumen -------------------------------------------------------------
  const [leaseCount, invoiceCount, paymentCount, settlementCount, adjCount, indexCount] =
    await Promise.all([
      db.lease.count({ where: { orgId: org.id } }),
      db.invoice.count({ where: { orgId: org.id } }),
      db.payment.count({ where: { orgId: org.id } }),
      db.ownerSettlement.count({ where: { orgId: org.id } }),
      db.leaseAdjustment.count(),
      db.indexValue.count(),
    ]);

  const totals = await db.invoice.aggregate({
    where: { orgId: org.id },
    _sum: { totalCents: true, paidCents: true },
  });

  const billed = Number(totals._sum.totalCents ?? BigInt(0));
  const collected = Number(totals._sum.paidCents ?? BigInt(0));

  console.log(`
========================================================
  CARTERA DE DEMOSTRACION LISTA
========================================================
  Inmobiliaria      ${org.name}
  Propietarios      ${owners.length}
  Inquilinos        ${tenants.length}
  Inmuebles         3  (${units.length} unidades)
  Contratos         ${leaseCount}
  Ajustes aplicados ${adjCount}
  Cuotas emitidas   ${invoiceCount}
  Cobros            ${paymentCount}
  Liquidaciones     ${settlementCount}
  Valores de indice ${indexCount}  (serie real del BCRA)

  Facturado         ${formatMoney(billed)}
  Cobrado           ${formatMoney(collected)}
  Por cobrar        ${formatMoney(billed - collected)}
  Cobrabilidad      ${billed > 0 ? ((collected / billed) * 100).toFixed(1) : "0"}%

  ACCESO
    admin@renta.ar      / ${PASSWORD}   (Administrador)
    gerencia@renta.ar   / ${PASSWORD}   (Gerente)
    contable@renta.ar   / ${PASSWORD}   (Contable)

  PORTAL EXTERNO
    lucia@mail.com      / ${PASSWORD}   (Inquilina, con deuda)
    ... o en /ingresar con documento ${portalTenant.docNumber ?? "-"} y PIN ${DEMO_PIN}
    alicia@mail.com     / ${PASSWORD}   (Propietaria, con condominio)
========================================================
`);
}

main()
  .catch((error) => {
    console.error("\nEl seed fallo:\n", error);
    process.exit(1);
  })
  .then(() => process.exit(0));
