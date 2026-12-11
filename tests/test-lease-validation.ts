import "dotenv/config";
import { db } from "@/backend/database/db";
import {
  leaseSchema,
  validateCharges,
  validateParties,
} from "@/shared/validation/lease";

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

const base = {
  unitId: "u1",
  startDate: "2026-01-01",
  endDate: "2028-01-01",
  moveInDate: "2026-01-01",
  rent: "350.000",
  currency: "ARS",
  adjustmentIndex: "ICL",
  adjustmentMonths: "3",
  adjustmentFixedPct: "",
  dueDay: "10",
  graceDays: "5",
  punitiveRatePct: "0,1",
  commissionRatePct: "8",
  commissionMode: "PERCENT_OF_COLLECTED",
  commissionFixed: "",
  deposit: "350.000",
  depositMonths: "1",
  guaranteeKind: "SURETY_BOND",
  guaranteeNotes: "",
  rentIncludesExpensas: false,
  notes: "",
};

console.log("\nContrato:");
check("caso valido", leaseSchema.safeParse(base).success, true);
check("sin unidad", leaseSchema.safeParse({ ...base, unitId: "" }).success, false);
check("fin antes que inicio", leaseSchema.safeParse({ ...base, endDate: "2025-01-01" }).success, false);
check("fin igual al inicio", leaseSchema.safeParse({ ...base, endDate: "2026-01-01" }).success, false);
check("dura menos de un mes", leaseSchema.safeParse({ ...base, endDate: "2026-01-15" }).success, false);
check("alquiler cero", leaseSchema.safeParse({ ...base, rent: "0" }).success, false);
check("alquiler no numerico", leaseSchema.safeParse({ ...base, rent: "mucho" }).success, false);
check("dia de vencimiento 32", leaseSchema.safeParse({ ...base, dueDay: "32" }).success, false);
check("dia de vencimiento 31", leaseSchema.safeParse({ ...base, dueDay: "31" }).success, true);
check("llaves antes del inicio", leaseSchema.safeParse({ ...base, moveInDate: "2025-12-01" }).success, false);
check("FIXED_PCT sin porcentaje", leaseSchema.safeParse({ ...base, adjustmentIndex: "FIXED_PCT" }).success, false);
check("FIXED_PCT con porcentaje", leaseSchema.safeParse({ ...base, adjustmentIndex: "FIXED_PCT", adjustmentFixedPct: "7,5" }).success, true);
check("honorarios fijos sin importe", leaseSchema.safeParse({ ...base, commissionMode: "FIXED", commissionRatePct: "" }).success, false);
check("honorarios fijos con importe", leaseSchema.safeParse({ ...base, commissionMode: "FIXED", commissionFixed: "30.000" }).success, true);
check("honorarios > 50%", leaseSchema.safeParse({ ...base, commissionRatePct: "60" }).success, false);

const parsed = leaseSchema.safeParse(base);
if (parsed.success) {
  check("punitorio 0,1% -> 0.1", parsed.data.punitiveRatePct, 0.1);
  check("honorarios 8 -> 8", parsed.data.commissionRatePct, 8);
}

console.log("\nPartes:");
const parties = (rows: [string, string][]) =>
  validateParties(rows.map(([contactId, role]) => ({ contactId, role })));

check("un inquilino", parties([["a", "TENANT"]]).ok, true);
check("sin inquilino", parties([["a", "GUARANTOR"]]).ok, false);
check("lista vacia", parties([]).ok, false);
check("dos inquilinos solidarios", parties([["a", "TENANT"], ["b", "TENANT"]]).ok, true);
check("persona repetida con mismo rol", parties([["a", "TENANT"], ["a", "TENANT"]]).ok, false);
check("misma persona, roles distintos", parties([["a", "TENANT"], ["a", "OCCUPANT"]]).ok, true);
check("solo el primer inquilino es principal",
  parties([["a", "TENANT"], ["b", "TENANT"]]).rows.map((r) => r.isPrimary), [true, false]);

console.log("\nConceptos mensuales:");
const charges = (rows: [string, string, string, string][]) =>
  validateCharges(rows.map(([kind, label, amount, payableTo]) => ({ kind, label, amount, payableTo })));

check("expensas al consorcio", charges([["EXPENSAS", "Expensas", "95.000", "THIRD_PARTY"]]).ok, true);
check("importe invalido", charges([["EXPENSAS", "Expensas", "abc", "THIRD_PARTY"]]).ok, false);
check("concepto invalido", charges([["PIZZA", "Pizza", "100", "OWNER"]]).ok, false);
check("destinatario invalido", charges([["EXPENSAS", "E", "100", "MARTE"]]).ok, false);
check("convierte a centavos", charges([["EXPENSAS", "E", "95.000", "THIRD_PARTY"]]).rows[0]?.amountCents, 9500000);
check("lista vacia es valida", charges([]).ok, true);

/**
 * Superposicion de contratos sobre la misma unidad.
 *
 * Es la validacion mas importante del formulario: dos contratos solapados
 * generarian dos cuotas al mes por el mismo inmueble y dos liquidaciones al
 * propietario. Se prueba contra la base real, con los casos de borde de un
 * cruce de rangos.
 */
async function testOverlap() {
  console.log("\nSuperposicion de contratos (contra la base real):");

  const lease = await db.lease.findFirst({
    where: { status: "ACTIVE" },
    select: { id: true, number: true, unitId: true, startDate: true, endDate: true },
  });

  if (!lease) {
    console.log("  (sin contratos en la base, se omite)");
    return;
  }

  const overlaps = async (start: Date, end: Date) =>
    (await db.lease.findFirst({
      where: {
        unitId: lease.unitId,
        status: { in: ["ACTIVE", "ENDING", "DRAFT"] },
        startDate: { lte: end },
        endDate: { gte: start },
      },
      select: { number: true },
    })) !== null;

  const day = 86_400_000;
  const mid = new Date((lease.startDate.getTime() + lease.endDate.getTime()) / 2);
  const after = new Date(lease.endDate.getTime() + day * 30);
  const wayAfter = new Date(lease.endDate.getTime() + day * 400);
  const before = new Date(lease.startDate.getTime() - day * 400);
  const justBefore = new Date(lease.startDate.getTime() - day * 30);

  check("solapado por el medio -> detecta", await overlaps(mid, after), true);
  check("contiene al existente -> detecta", await overlaps(before, wayAfter), true);
  check("empieza el dia que termina -> detecta el borde", await overlaps(lease.endDate, wayAfter), true);
  check("posterior sin tocar -> libre", await overlaps(after, wayAfter), false);
  check("anterior sin tocar -> libre", await overlaps(before, justBefore), false);
}

testOverlap()
  .then(() => {
    console.log(`\n${pass} pasaron, ${fail} fallaron.`);
    process.exit(fail === 0 ? 0 : 1);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
