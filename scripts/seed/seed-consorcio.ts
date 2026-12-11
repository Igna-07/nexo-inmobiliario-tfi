import { db } from "@/backend/database/db";
import { civilDate } from "@/shared/utils/dates";
import { issueLiquidation, registerPayment } from "@/backend/services/consortium/consortium";
import { issuePayslip } from "@/backend/services/consortium/payroll";

/**
 * Consorcio de demostracion: un edificio de ocho unidades con julio y agosto
 * liquidados y septiembre en curso (gastos cargados, cobros sin rendir).
 *
 * Se liquida con el mismo servicio que usa la pantalla, asi la demo prueba de
 * paso el circuito completo: reparto, fondo de reserva, intereses y caja.
 */
export async function seedConsorcio(orgId: string): Promise<void> {
  const consortium = await db.consortium.create({
    data: {
      orgId,
      name: "Consorcio Arcos 2450",
      cuit: "30-70987654-2",
      addressLine: "Arcos 2450",
      reserveRate: 0.05,
      lateInterestRate: 0.03,
      dueDay: 10,
      // La caja incluye el fondo de reserva: es la misma cuenta bancaria.
      openingCashCents: BigInt(6_500_000_00),
      openingReserveCents: BigInt(3_400_000_00),
      bankCbu: "0170099220000067123456",
      bankAlias: "ARCOS.2450.CONSORCIO",
    },
  });

  const owners = [
    ["PB A", 9.5, "Ferreyra, Marta", "marta.ferreyra@mail.com", 0],
    ["PB B", 9.5, "Quiroga, Esteban", "equiroga@mail.com", 0],
    ["1 A", 12.25, "Benitez, Laura", "laurabenitez@mail.com", 0],
    ["1 B", 12.25, "Sosa, Ricardo", "rsosa@mail.com", 185_400_00],
    ["2 A", 12.25, "Villalba, Ana", "anavillalba@mail.com", 0], // en la demo, de alicia@mail.com
    ["2 B", 12.25, "Molina, Pablo", "pmolina@mail.com", 0],
    ["3 A", 16, "Cardozo, Ines", "icardozo@mail.com", 0],
    ["Cochera 1", 16, "Arcos 2450 SRL", "administracion@arcos2450.com.ar", 0],
  ] as const;

  // La propietaria de demo del portal (alicia@mail.com) tiene ademas una
  // unidad en el consorcio: su portal muestra alquileres y expensas juntos.
  const portalOwner = await db.user.findFirst({
    where: { orgId, email: "alicia@mail.com" },
    select: { contactId: true },
  });

  const units = [];
  for (const [label, coefficientPct, name, email, debt] of owners) {
    const owner =
      label === "2 A" && portalOwner?.contactId
        ? { id: portalOwner.contactId }
        : await db.contact.create({
            data: { orgId, kind: "PERSON", displayName: name, lastName: name, email, isOwner: true },
          });
    units.push(
      await db.consortiumUnit.create({
        data: {
          orgId,
          consortiumId: consortium.id,
          label,
          coefficientPct,
          ownerId: owner.id,
          openingBalanceCents: BigInt(debt),
        },
      }),
    );
  }

  const expense = (
    month: number,
    day: number,
    category: string,
    description: string,
    amount: number,
    extra: { vendorName?: string; vendorCuit?: string; invoiceNumber?: string; kind?: string; paidFromReserve?: boolean } = {},
  ) =>
    db.consortiumExpense.create({
      data: {
        orgId,
        consortiumId: consortium.id,
        category,
        description,
        date: civilDate(2026, month, day),
        amountCents: BigInt(Math.round(amount * 100)),
        kind: extra.kind ?? "ORDINARY",
        vendorName: extra.vendorName,
        vendorCuit: extra.vendorCuit,
        invoiceNumber: extra.invoiceNumber,
        paidFromReserve: extra.paidFromReserve ?? false,
      },
    });

  // El encargado: sus recibos generan los gastos del rubro 1 de cada mes.
  const encargado = await db.consortiumEmployee.create({
    data: {
      orgId,
      consortiumId: consortium.id,
      fullName: "Gimenez, Hector",
      cuil: "20-25123456-7",
      category: "Encargado permanente con vivienda",
      startDate: civilDate(2014, 5, 2),
      basicCents: BigInt(1_050_000_00),
      seniorityPerYearCents: BigInt(9_800_00),
      extras: JSON.stringify([{ label: "Retiro de residuos", cents: 58_000_00 }]),
    },
  });

  // Gastos fijos de cada mes.
  const monthly = async (month: number) => {
    await issuePayslip(orgId, {
      employeeId: encargado.id,
      period: { year: 2026, month },
      employerChargesCents: 262_000_00,
      payDate: civilDate(2026, month, 28),
    });
    await expense(month, 12, "UTILITIES", "Electricidad servicios comunes", 182_300 + month * 1_000, {
      vendorName: "Edesur S.A.", vendorCuit: "30-65511651-2", invoiceNumber: `B 0012-00${480 + month}`,
    });
    await expense(month, 14, "UTILITIES", "Agua", 94_800, {
      vendorName: "AySA S.A.", vendorCuit: "30-70956507-5", invoiceNumber: `B 0101-00${220 + month}`,
    });
    await expense(month, 5, "SERVICE_CONTRACTS", "Abono mantenimiento de ascensor", 210_000, {
      vendorName: "Ascensores del Plata SRL", vendorCuit: "30-68841234-9", invoiceNumber: `A 0003-00${1150 + month}`,
    });
    await expense(month, 8, "CLEANING", "Articulos de limpieza", 46_200, {
      vendorName: "Distribuidora Norte", vendorCuit: "20-28765432-1", invoiceNumber: `B 0002-00${900 + month}`,
    });
    await expense(month, 20, "BANK", "Comisiones y mantenimiento de cuenta", 12_400, { vendorName: "Banco Galicia" });
    await expense(month, 25, "ADMINISTRATION", "Honorarios de administracion", 285_000, {
      vendorName: "Renta Propiedades", invoiceNumber: `C 0001-00${300 + month}`,
    });
    await expense(month, 3, "INSURANCE", "Seguro integral de consorcio y ART", 118_900, {
      vendorName: "La Segunda Seguros", vendorCuit: "30-50003196-0",
    });
  };

  const pay = async (month: number, day: number, factor: number, skip: string[] = []) => {
    const balances = await db.consortiumCharge.findMany({
      where: { liquidation: { consortiumId: consortium.id, periodMonth: month - 1, status: "ISSUED" } },
      select: { unitId: true, previousBalanceCents: true, chargeCents: true, unit: { select: { label: true } } },
    });
    for (const b of balances) {
      if (skip.includes(b.unit.label)) continue;
      const due = Number(b.previousBalanceCents + b.chargeCents);
      if (due <= 0) continue;
      await registerPayment(orgId, {
        unitId: b.unitId,
        date: civilDate(2026, month, day),
        amountCents: Math.round(due * factor),
        method: "TRANSFER",
      });
    }
  };

  // Julio.
  await monthly(7);
  await issueLiquidation(orgId, consortium.id, { year: 2026, month: 7 });
  await pay(8, 7, 1, ["1 B", "3 A"]);

  // Agosto: una obra extraordinaria y una reparacion pagada con el fondo.
  await monthly(8);
  await expense(8, 18, "COMMON_MAINTENANCE", "Impermeabilizacion de terraza (cuota 1 de 3)", 1_800_000, {
    kind: "EXTRAORDINARY", vendorName: "Techos Seguros SRL", vendorCuit: "30-71555222-4", invoiceNumber: "A 0004-00000211",
  });
  await expense(8, 22, "COMMON_MAINTENANCE", "Reparacion de bomba de agua", 350_000, {
    paidFromReserve: true, vendorName: "Hidraulica Belgrano", vendorCuit: "20-30111222-7", invoiceNumber: "B 0001-00000734",
  });
  await issueLiquidation(orgId, consortium.id, { year: 2026, month: 8 });

  // Septiembre en curso: gastos cargados y cobros todavia sin rendir.
  await monthly(9);
  await pay(9, 9, 1, ["1 B", "2 B"]);
}
