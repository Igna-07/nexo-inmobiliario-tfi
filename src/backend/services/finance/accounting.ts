import { db } from "@/backend/database/db";
import { startOfDayUTC, today } from "@/shared/utils/dates";
import { type Cents, sumBy } from "@/shared/utils/money";
import { ACCOUNT_NATURAL_SIGN, type AccountType } from "@/shared/domain/enums";

/**
 * CONTABILIDAD POR PARTIDA DOBLE
 *
 * Cierra la deuda D1. Los modelos existian desde el primer dia pero nada los
 * escribia: la operacion funcionaba con `Invoice` y `Payment`, que son
 * documentos, no contabilidad.
 *
 * POR QUE HACE FALTA IGUAL: una inmobiliaria administra FONDOS DE TERCEROS. La
 * plata que entra no es suya salvo los honorarios. Si un dia hay que demostrar
 * que el dinero de los propietarios nunca se mezclo con el de la agencia
 * —ante un propietario, un contador o un juez— la cuenta corriente de los
 * contratos no alcanza: hace falta un libro que cuadre.
 *
 * MODELO ELEGIDO: metodo del agente en bruto.
 *
 *   Devengo   DR Deudores por alquileres      CR Fondos a rendir a propietarios
 *                                             CR Expensas a girar al consorcio
 *   Cobro     DR Banco cuenta de terceros     CR Deudores por alquileres
 *   Liquida.  DR Fondos a rendir              CR Honorarios de administracion
 *             DR Banco cuenta propia          CR Banco cuenta de terceros
 *   Pago liq. DR Fondos a rendir              CR Banco cuenta de terceros
 *
 * EL BARRIDO: todo peso que pasa a ser de la inmobiliaria (honorarios,
 * punitorios, conceptos propios, reparaciones recuperadas) sale de la cuenta de
 * terceros en el mismo asiento. Si se quedara ahi, la cuenta de terceros
 * mezclaria plata propia con ajena, que es exactamente lo que este libro existe
 * para impedir, y el control estructural dejaria de dar cero.
 *
 * Lo importante de esta estructura: "Fondos a rendir a propietarios" es un
 * PASIVO. Mientras tenga saldo, la inmobiliaria le debe esa plata a alguien. Si
 * el saldo de esa cuenta supera lo que hay en la cuenta bancaria de terceros,
 * hay un problema grave y el sistema lo puede detectar solo.
 */

/** Codigos del plan de cuentas que usa el motor. */
export const ACCOUNTS = {
  CASH: "1.1.01",
  BANK: "1.1.02",
  TRUST_BANK: "1.1.03",
  RECEIVABLES: "1.2.01",
  AGENCY_RECEIVABLES: "1.2.02",
  OWNER_PAYABLE: "2.1.01",
  HOA_PAYABLE: "2.1.02",
  DEPOSITS: "2.1.03",
  COMMISSION_INCOME: "4.1.01",
  PUNITIVE_INCOME: "4.1.02",
  MAINTENANCE_EXPENSE: "5.1.02",
} as const;

/**
 * Plan de cuentas minimo que necesita el motor. Vive aca y no en el seed porque
 * toda organizacion nueva lo necesita: sin estas cuentas el primer cobro falla.
 */
export const DEFAULT_CHART: {
  code: string;
  name: string;
  type: AccountType;
  isTrust?: boolean;
}[] = [
  { code: "1.1.01", name: "Caja", type: "ASSET" },
  { code: "1.1.02", name: "Banco cuenta corriente", type: "ASSET" },
  { code: "1.1.03", name: "Banco cuenta de terceros", type: "ASSET", isTrust: true },
  { code: "1.2.01", name: "Deudores por alquileres", type: "ASSET" },
  { code: "1.2.02", name: "Deudores por conceptos propios", type: "ASSET" },
  { code: "2.1.01", name: "Fondos a rendir a propietarios", type: "LIABILITY", isTrust: true },
  { code: "2.1.02", name: "Expensas a girar al consorcio", type: "LIABILITY", isTrust: true },
  { code: "2.1.03", name: "Depositos en garantia recibidos", type: "LIABILITY", isTrust: true },
  { code: "3.1.01", name: "Capital", type: "EQUITY" },
  { code: "4.1.01", name: "Honorarios de administracion", type: "INCOME" },
  { code: "4.1.02", name: "Intereses punitorios", type: "INCOME" },
  { code: "4.1.03", name: "Comisiones por operaciones", type: "INCOME" },
  { code: "5.1.01", name: "Gastos de estructura", type: "EXPENSE" },
  { code: "5.1.02", name: "Mantenimiento y reparaciones", type: "EXPENSE" },
];

/** Crea las cuentas del plan que falten. Idempotente. */
export async function ensureChartOfAccounts(
  tx: Executor,
  orgId: string,
): Promise<void> {
  const existing = await tx.account.findMany({
    where: { orgId },
    select: { code: true },
  });
  const have = new Set(existing.map((a) => a.code));

  for (const a of DEFAULT_CHART) {
    if (have.has(a.code)) continue;
    await tx.account.create({
      data: { orgId, code: a.code, name: a.name, type: a.type, isTrust: a.isTrust ?? false },
    });
  }
}

export interface JournalLineInput {
  accountCode: string;
  debitCents?: Cents;
  creditCents?: Cents;
  memo?: string;
  /** Dimensiones analiticas: permiten un balance por contrato o por persona. */
  leaseId?: string | null;
  unitId?: string | null;
  contactId?: string | null;
}

export interface PostEntryInput {
  orgId: string;
  entryDate?: Date;
  description: string;
  sourceType: string;
  sourceId?: string | null;
  lines: JournalLineInput[];
}

export class UnbalancedEntryError extends Error {
  constructor(debit: Cents, credit: Cents, description: string) {
    super(
      `El asiento "${description}" no cuadra: debe ${debit} contra haber ${credit}, ` +
        `diferencia ${debit - credit} centavos.`,
    );
    this.name = "UnbalancedEntryError";
  }
}

type Executor = typeof db | Parameters<Parameters<typeof db.$transaction>[0]>[0];

/**
 * Registra un asiento.
 *
 * VALIDA QUE CUADRE antes de escribir. Un asiento descuadrado no es un asiento
 * con un error menor: es un libro que deja de servir para lo unico que sirve.
 * Por eso lanza en vez de guardar y avisar.
 *
 * Debe llamarse dentro de la MISMA transaccion que crea el documento que lo
 * origina: si el cobro se guarda y el asiento no, el libro queda mudo sobre un
 * movimiento de plata que si ocurrio.
 */
export async function postEntry(
  tx: Executor,
  input: PostEntryInput,
): Promise<string> {
  const lines = input.lines.filter(
    (l) => (l.debitCents ?? 0) !== 0 || (l.creditCents ?? 0) !== 0,
  );

  if (lines.length === 0) {
    throw new Error(`El asiento "${input.description}" no tiene renglones.`);
  }

  const debit = sumBy(lines, (l) => l.debitCents ?? 0);
  const credit = sumBy(lines, (l) => l.creditCents ?? 0);

  if (debit !== credit) {
    throw new UnbalancedEntryError(debit, credit, input.description);
  }

  // Se resuelven los codigos a ids de una sola vez.
  const codes = [...new Set(lines.map((l) => l.accountCode))];
  const accounts = await tx.account.findMany({
    where: { orgId: input.orgId, code: { in: codes } },
    select: { id: true, code: true },
  });

  const byCode = new Map(accounts.map((a) => [a.code, a.id]));
  const missing = codes.filter((c) => !byCode.has(c));
  if (missing.length > 0) {
    throw new Error(
      `Faltan cuentas en el plan: ${missing.join(", ")}. ` +
        "Se crean al dar de alta la organizacion.",
    );
  }

  const entry = await tx.journalEntry.create({
    data: {
      orgId: input.orgId,
      entryDate: startOfDayUTC(input.entryDate ?? today()),
      description: input.description,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      status: "POSTED",
      lines: {
        create: lines.map((l) => ({
          accountId: byCode.get(l.accountCode)!,
          debitCents: BigInt(l.debitCents ?? 0),
          creditCents: BigInt(l.creditCents ?? 0),
          memo: l.memo ?? null,
          leaseId: l.leaseId ?? null,
          unitId: l.unitId ?? null,
          contactId: l.contactId ?? null,
        })),
      },
    },
    select: { id: true },
  });

  return entry.id;
}

/**
 * Anula un asiento con un contraasiento.
 *
 * No se borra ni se edita: se registra el opuesto. Un libro contable donde los
 * asientos se pueden modificar no prueba nada, porque cualquiera puede
 * reescribir el pasado.
 */
export async function reverseEntry(
  tx: Executor,
  orgId: string,
  entryId: string,
  reason: string,
): Promise<string> {
  const original = await tx.journalEntry.findFirst({
    where: { id: entryId, orgId, status: "POSTED" },
    include: { lines: { include: { account: { select: { code: true } } } } },
  });

  if (!original) {
    throw new Error("No existe el asiento a anular, o ya estaba anulado.");
  }

  const reversalId = await postEntry(tx, {
    orgId,
    description: `ANULACION de "${original.description}": ${reason}`,
    sourceType: "ADJUSTMENT",
    sourceId: original.id,
    lines: original.lines.map((l) => ({
      accountCode: l.account.code,
      // Se invierten debe y haber.
      debitCents: Number(l.creditCents),
      creditCents: Number(l.debitCents),
      memo: l.memo ?? undefined,
      leaseId: l.leaseId,
      unitId: l.unitId,
      contactId: l.contactId,
    })),
  });

  await tx.journalEntry.update({
    where: { id: entryId },
    data: { status: "REVERSED" },
  });

  return reversalId;
}

/**
 * Anula todos los asientos vigentes de un documento. Lo usan las anulaciones de
 * cobros y liquidaciones: si el comprobante se anula y el asiento queda, el
 * libro registra plata que ya no existe.
 */
export async function reverseSource(
  tx: Executor,
  orgId: string,
  sourceType: string,
  sourceId: string,
  reason: string,
): Promise<number> {
  const entries = await tx.journalEntry.findMany({
    where: { orgId, sourceType, sourceId, status: "POSTED" },
    select: { id: true },
  });
  for (const e of entries) {
    await reverseEntry(tx, orgId, e.id, reason);
  }
  return entries.length;
}

/** Los dos renglones que pasan plata propia de la cuenta de terceros a la propia. */
function sweepLines(cents: Cents, memo: string): JournalLineInput[] {
  if (cents <= 0) return [];
  return [
    { accountCode: ACCOUNTS.BANK, debitCents: cents, memo },
    { accountCode: ACCOUNTS.TRUST_BANK, creditCents: cents, memo },
  ];
}

// ---------------------------------------------------------------------------
//  ASIENTOS DE CADA OPERACION
// ---------------------------------------------------------------------------

/**
 * Devengo de una cuota.
 *
 * Reconoce lo que el inquilino debe y, en contrapartida, lo que la inmobiliaria
 * va a deberle al propietario y al consorcio cuando lo cobre. Los punitorios NO
 * se devengan aca: se reconocen al cobrarlos, porque hasta ese momento son un
 * ingreso incierto.
 */
export async function postInvoice(
  tx: Executor,
  params: {
    orgId: string;
    invoiceId: string;
    leaseId: string;
    unitId: string;
    number: string;
    issueDate: Date;
    items: { payableTo: string; amountCents: Cents; label: string }[];
  },
): Promise<string | null> {
  const ownerCents = sumBy(
    params.items.filter((i) => i.payableTo === "OWNER"),
    (i) => i.amountCents,
  );
  const thirdPartyCents = sumBy(
    params.items.filter((i) => i.payableTo === "THIRD_PARTY"),
    (i) => i.amountCents,
  );
  const agencyCents = sumBy(
    params.items.filter((i) => i.payableTo === "AGENCY"),
    (i) => i.amountCents,
  );

  const total = ownerCents + thirdPartyCents + agencyCents;
  if (total === 0) return null;

  return postEntry(tx, {
    orgId: params.orgId,
    entryDate: params.issueDate,
    description: `Devengo cuota ${params.number}`,
    sourceType: "INVOICE",
    sourceId: params.invoiceId,
    lines: [
      {
        accountCode: ACCOUNTS.RECEIVABLES,
        debitCents: ownerCents + thirdPartyCents,
        memo: `Cuota ${params.number}`,
        leaseId: params.leaseId,
        unitId: params.unitId,
      },
      // Lo que se factura por cuenta propia no es un credito de terceros: va a
      // otra cuenta para que el control de fondos ajenos siga cerrando.
      {
        accountCode: ACCOUNTS.AGENCY_RECEIVABLES,
        debitCents: agencyCents,
        memo: `Cuota ${params.number}`,
        leaseId: params.leaseId,
        unitId: params.unitId,
      },
      {
        accountCode: ACCOUNTS.OWNER_PAYABLE,
        creditCents: ownerCents,
        memo: "Alquiler a rendir",
        leaseId: params.leaseId,
      },
      {
        accountCode: ACCOUNTS.HOA_PAYABLE,
        creditCents: thirdPartyCents,
        memo: "Expensas e impuestos a girar",
        leaseId: params.leaseId,
      },
      {
        accountCode: ACCOUNTS.COMMISSION_INCOME,
        creditCents: agencyCents,
        memo: "Conceptos propios de la inmobiliaria",
        leaseId: params.leaseId,
      },
    ],
  });
}

/**
 * Cobro de un inquilino.
 *
 * El dinero entra a la CUENTA DE TERCEROS, no a la operativa: hasta que se
 * liquide, casi todo ese dinero es de otro. Los punitorios cobrados si son
 * ingreso de la inmobiliaria y se reconocen en el momento.
 */
export async function postPayment(
  tx: Executor,
  params: {
    orgId: string;
    paymentId: string;
    leaseId: string | null;
    contactId: string | null;
    receiptNumber: string;
    paymentDate: Date;
    /**
     * Imputado contra cuotas. `invoiceItemId` nulo = punitorio (renglon
     * virtual de la cabecera, que no se devengo).
     */
    allocations: {
      payableTo: string;
      invoiceItemId: string | null;
      amountCents: Cents;
    }[];
    /** Parte del cobro que quedo a cuenta. */
    unallocatedCents: Cents;
  },
): Promise<string | null> {
  const allocated = sumBy(params.allocations, (a) => a.amountCents);
  const total = allocated + params.unallocatedCents;
  if (total === 0) return null;

  // Los punitorios se devengan y cobran a la vez: se reconocen como ingreso
  // recien aca, cuando efectivamente entraron.
  const punitiveCents = sumBy(
    params.allocations.filter((a) => a.invoiceItemId === null),
    (a) => a.amountCents,
  );
  // Conceptos propios facturados en la cuota: ya son ingreso desde el devengo.
  const agencyItemCents = sumBy(
    params.allocations.filter(
      (a) => a.invoiceItemId !== null && a.payableTo === "AGENCY",
    ),
    (a) => a.amountCents,
  );
  const receivableCents = allocated - punitiveCents - agencyItemCents;

  const lines: JournalLineInput[] = [
    {
      accountCode: ACCOUNTS.TRUST_BANK,
      debitCents: total,
      memo: `Recibo ${params.receiptNumber}`,
      leaseId: params.leaseId,
      contactId: params.contactId,
    },
  ];

  if (receivableCents > 0) {
    lines.push({
      accountCode: ACCOUNTS.RECEIVABLES,
      creditCents: receivableCents,
      memo: "Cancelacion de cuotas",
      leaseId: params.leaseId,
    });
  }

  if (agencyItemCents > 0) {
    lines.push({
      accountCode: ACCOUNTS.AGENCY_RECEIVABLES,
      creditCents: agencyItemCents,
      memo: "Cancelacion de conceptos propios",
      leaseId: params.leaseId,
    });
  }

  lines.push(
    ...sweepLines(punitiveCents + agencyItemCents, "Transferencia a cuenta propia"),
  );

  if (punitiveCents > 0) {
    lines.push({
      accountCode: ACCOUNTS.PUNITIVE_INCOME,
      creditCents: punitiveCents,
      memo: "Intereses punitorios cobrados",
      leaseId: params.leaseId,
    });
  }

  // Lo que quedo a cuenta es un pasivo: plata recibida sin cuota que cancelar.
  if (params.unallocatedCents > 0) {
    lines.push({
      accountCode: ACCOUNTS.OWNER_PAYABLE,
      creditCents: params.unallocatedCents,
      memo: "Pago a cuenta",
      leaseId: params.leaseId,
    });
  }

  return postEntry(tx, {
    orgId: params.orgId,
    entryDate: params.paymentDate,
    description: `Cobro recibo ${params.receiptNumber}`,
    sourceType: "PAYMENT",
    sourceId: params.paymentId,
    lines,
  });
}

/**
 * Emision de una liquidacion.
 *
 * Aca es donde la inmobiliaria gana: los honorarios dejan de ser pasivo hacia
 * el propietario y pasan a ser ingreso propio. El neto sigue siendo pasivo
 * hasta que se transfiera.
 */
export async function postSettlement(
  tx: Executor,
  params: {
    orgId: string;
    settlementId: string;
    ownerId: string;
    number: string;
    issueDate: Date;
    commissionCents: Cents;
    deductionCents: Cents;
  },
): Promise<string | null> {
  const total = params.commissionCents + params.deductionCents;
  if (total === 0) return null;

  const lines: JournalLineInput[] = [
    {
      accountCode: ACCOUNTS.OWNER_PAYABLE,
      debitCents: total,
      memo: `Liquidacion ${params.number}`,
      contactId: params.ownerId,
    },
  ];

  if (params.commissionCents > 0) {
    lines.push({
      accountCode: ACCOUNTS.COMMISSION_INCOME,
      creditCents: params.commissionCents,
      memo: "Honorarios de administracion",
      contactId: params.ownerId,
    });
  }

  // Los descuentos por reparaciones recuperan un gasto que la inmobiliaria ya
  // pago al proveedor (ver syncWorkOrderEntry).
  if (params.deductionCents > 0) {
    lines.push({
      accountCode: ACCOUNTS.MAINTENANCE_EXPENSE,
      creditCents: params.deductionCents,
      memo: "Reparaciones recuperadas del propietario",
      contactId: params.ownerId,
    });
  }

  lines.push(...sweepLines(total, "Honorarios y recuperos a cuenta propia"));

  return postEntry(tx, {
    orgId: params.orgId,
    entryDate: params.issueDate,
    description: `Liquidacion ${params.number}`,
    sourceType: "SETTLEMENT",
    sourceId: params.settlementId,
    lines,
  });
}

/** Transferencia del neto al propietario: sale plata de la cuenta de terceros. */
export async function postSettlementPayment(
  tx: Executor,
  params: {
    orgId: string;
    settlementId: string;
    ownerId: string;
    number: string;
    paidAt: Date;
    netCents: Cents;
  },
): Promise<string | null> {
  if (params.netCents === 0) return null;

  return postEntry(tx, {
    orgId: params.orgId,
    entryDate: params.paidAt,
    description: `Pago de liquidacion ${params.number}`,
    sourceType: "SETTLEMENT",
    sourceId: params.settlementId,
    lines: [
      {
        accountCode: ACCOUNTS.OWNER_PAYABLE,
        debitCents: params.netCents,
        memo: "Neto transferido",
        contactId: params.ownerId,
      },
      {
        accountCode: ACCOUNTS.TRUST_BANK,
        creditCents: params.netCents,
        memo: `Liquidacion ${params.number}`,
        contactId: params.ownerId,
      },
    ],
  });
}

/**
 * Asiento del gasto de una orden de trabajo terminada: la inmobiliaria le paga
 * al proveedor desde su cuenta y, si corresponde, lo recupera del propietario
 * en la liquidacion.
 *
 * Se RESINCRONIZA en vez de postearse una vez: si el operador corrige el costo
 * o vuelve la orden atras, se anula el asiento anterior y se registra el nuevo.
 * Una orden ya descontada en una liquidacion no se puede editar, asi que esto
 * nunca descuadra un recupero ya registrado.
 */
export async function syncWorkOrderEntry(
  tx: Executor,
  orgId: string,
  workOrderId: string,
): Promise<void> {
  const order = await tx.workOrder.findFirst({
    where: { id: workOrderId, orgId },
    select: { id: true, number: true, status: true, actualCents: true, vendorId: true },
  });
  if (!order) return;

  const done = ["DONE", "INVOICED", "PAID"].includes(order.status);
  const cents = done ? Number(order.actualCents ?? BigInt(0)) : 0;

  const current = await tx.journalEntry.findFirst({
    where: { orgId, sourceType: "WORK_ORDER", sourceId: order.id, status: "POSTED" },
    select: { id: true, lines: { select: { debitCents: true } } },
  });
  const postedCents = current
    ? sumBy(current.lines, (l) => Number(l.debitCents))
    : 0;
  if (postedCents === cents) return;

  if (current) {
    await reverseEntry(tx, orgId, current.id, "costo de la orden modificado");
  }
  if (cents === 0) return;

  await postEntry(tx, {
    orgId,
    description: `Orden de trabajo ${order.number}`,
    sourceType: "WORK_ORDER",
    sourceId: order.id,
    lines: [
      {
        accountCode: ACCOUNTS.MAINTENANCE_EXPENSE,
        debitCents: cents,
        memo: "Pago a proveedor",
        contactId: order.vendorId,
      },
      {
        accountCode: ACCOUNTS.BANK,
        creditCents: cents,
        memo: `Orden ${order.number}`,
        contactId: order.vendorId,
      },
    ],
  });
}

// ---------------------------------------------------------------------------
//  CONSULTAS
// ---------------------------------------------------------------------------

export interface AccountBalance {
  code: string;
  name: string;
  type: AccountType;
  isTrust: boolean;
  debitCents: Cents;
  creditCents: Cents;
  /** Saldo con el signo natural de la cuenta: positivo = saldo normal. */
  balanceCents: Cents;
}

/**
 * Balance de sumas y saldos.
 *
 * El saldo se expresa con el SIGNO NATURAL de cada cuenta: un pasivo con saldo
 * acreedor de $100 figura como +100, no como -100. Un contador lee el balance
 * asi, y mostrarlo con el signo crudo obliga a traducir mentalmente cada linea.
 */
export async function getTrialBalance(
  orgId: string,
  params: { from?: Date; to?: Date } = {},
): Promise<{
  accounts: AccountBalance[];
  totalDebit: Cents;
  totalCredit: Cents;
  balanced: boolean;
}> {
  const where: Record<string, unknown> = {
    entry: {
      orgId,
      // El original anulado Y su contraasiento cuentan: juntos suman cero. Filtrar
      // solo POSTED dejaria el contraasiento solo y restaria dos veces.
      status: { not: "DRAFT" },
      ...(params.from || params.to
        ? {
            entryDate: {
              ...(params.from ? { gte: startOfDayUTC(params.from) } : {}),
              ...(params.to ? { lte: startOfDayUTC(params.to) } : {}),
            },
          }
        : {}),
    },
  };

  const lines = await db.journalLine.findMany({
    where,
    select: {
      debitCents: true,
      creditCents: true,
      account: {
        select: { code: true, name: true, type: true, isTrust: true },
      },
    },
  });

  const byAccount = new Map<string, AccountBalance>();

  for (const line of lines) {
    const key = line.account.code;
    const current = byAccount.get(key) ?? {
      code: line.account.code,
      name: line.account.name,
      type: line.account.type as AccountType,
      isTrust: line.account.isTrust,
      debitCents: 0,
      creditCents: 0,
      balanceCents: 0,
    };

    current.debitCents += Number(line.debitCents);
    current.creditCents += Number(line.creditCents);
    byAccount.set(key, current);
  }

  const accounts = [...byAccount.values()]
    .map((a) => ({
      ...a,
      balanceCents:
        (a.debitCents - a.creditCents) * ACCOUNT_NATURAL_SIGN[a.type],
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  const totalDebit = sumBy(accounts, (a) => a.debitCents);
  const totalCredit = sumBy(accounts, (a) => a.creditCents);

  return {
    accounts,
    totalDebit,
    totalCredit,
    balanced: totalDebit === totalCredit,
  };
}

/** Mayor de una cuenta: cada movimiento con su saldo acumulado. */
export async function getLedger(
  orgId: string,
  accountCode: string,
  params: { from?: Date; to?: Date; limit?: number } = {},
) {
  const account = await db.account.findFirst({
    where: { orgId, code: accountCode },
    select: { id: true, code: true, name: true, type: true, isTrust: true },
  });
  if (!account) return null;

  const lines = await db.journalLine.findMany({
    where: {
      accountId: account.id,
      entry: {
        orgId,
        status: { not: "DRAFT" },
        ...(params.from || params.to
          ? {
              entryDate: {
                ...(params.from ? { gte: startOfDayUTC(params.from) } : {}),
                ...(params.to ? { lte: startOfDayUTC(params.to) } : {}),
              },
            }
          : {}),
      },
    },
    include: {
      entry: {
        select: {
          entryDate: true,
          description: true,
          sourceType: true,
          sourceId: true,
        },
      },
    },
    orderBy: [{ entry: { entryDate: "asc" } }, { id: "asc" }],
    take: params.limit ?? 200,
  });

  const sign = ACCOUNT_NATURAL_SIGN[account.type as AccountType];
  let running = 0;

  const movements = lines.map((l) => {
    const debit = Number(l.debitCents);
    const credit = Number(l.creditCents);
    running += (debit - credit) * sign;

    return {
      id: l.id,
      date: l.entry.entryDate,
      description: l.entry.description,
      memo: l.memo,
      sourceType: l.entry.sourceType,
      sourceId: l.entry.sourceId,
      debitCents: debit,
      creditCents: credit,
      runningCents: running,
    };
  });

  return { account, movements, finalBalanceCents: running };
}

/**
 * CONTROL DE FONDOS DE TERCEROS
 *
 * Es el control mas importante de una administracion, y tiene DOS preguntas
 * distintas que conviene no mezclar:
 *
 * 1. INTEGRIDAD ESTRUCTURAL: los activos de terceros igualan a los pasivos con
 *    terceros. Los "deudores por alquileres" cuentan como activo de terceros
 *    aunque todavia no se cobraron: esa plata es del propietario, la
 *    inmobiliaria solo la va a cobrar en su nombre. Esta igualdad tiene que
 *    dar exacta siempre; si no da, hay un error contable.
 *
 * 2. COBERTURA DE CAJA: la plata que HAY en las cuentas de terceros alcanza
 *    para lo que hay que girar. Esta es la que importa operativamente. Que no
 *    de es normal —siempre hay cuotas sin cobrar— salvo que la caja sea menor
 *    a lo ya cobrado y todavia no rendido, que si es una senal de alarma.
 *
 * La primera version de esta funcion mezclaba las dos y marcaba alerta grave
 * en una cartera perfectamente sana, solo porque habia cuotas impagas.
 */
export async function getTrustCheck(orgId: string): Promise<{
  /** Banco de terceros + deudores: todo lo que se administra para otros. */
  trustAssetsCents: Cents;
  trustLiabilitiesCents: Cents;
  /** Debe dar cero. Si no, hay un error contable. */
  structuralDiffCents: Cents;
  structurallyOk: boolean;

  /** Plata efectivamente disponible en cuentas de terceros. */
  cashCents: Cents;
  /** Lo cobrado que todavia no se giro: es lo exigible hoy. */
  owedNowCents: Cents;
  /** Caja menos exigible. Negativo = se uso plata de terceros. */
  coverageCents: Cents;
  coverageOk: boolean;

  /** Cobrable pendiente: cuotas emitidas y no cobradas. */
  receivableCents: Cents;

  detail: { code: string; name: string; balanceCents: Cents; isAsset: boolean }[];
}> {
  const { accounts } = await getTrialBalance(orgId);

  const find = (code: string) =>
    accounts.find((a) => a.code === code)?.balanceCents ?? 0;

  const cashCents = find(ACCOUNTS.TRUST_BANK);
  const receivableCents = find(ACCOUNTS.RECEIVABLES);

  const ownerPayable = find(ACCOUNTS.OWNER_PAYABLE);
  const hoaPayable = find(ACCOUNTS.HOA_PAYABLE);
  const deposits = find(ACCOUNTS.DEPOSITS);

  const trustAssetsCents = cashCents + receivableCents;
  const trustLiabilitiesCents = ownerPayable + hoaPayable + deposits;
  const structuralDiffCents = trustAssetsCents - trustLiabilitiesCents;

  // Lo exigible hoy es el pasivo total menos lo que todavia no se cobro: no se
  // puede girar plata que el inquilino no pago.
  const owedNowCents = Math.max(trustLiabilitiesCents - receivableCents, 0);
  const coverageCents = cashCents - owedNowCents;

  const trust = accounts.filter((a) => a.isTrust || a.code === ACCOUNTS.RECEIVABLES);

  return {
    trustAssetsCents,
    trustLiabilitiesCents,
    structuralDiffCents,
    // Se tolera un peso por redondeos acumulados sobre cientos de asientos.
    structurallyOk: Math.abs(structuralDiffCents) <= 100,

    cashCents,
    owedNowCents,
    coverageCents,
    coverageOk: coverageCents >= -100,

    receivableCents,

    detail: trust.map((a) => ({
      code: a.code,
      name: a.name,
      balanceCents: a.balanceCents,
      isAsset: a.type === "ASSET",
    })),
  };
}

/** Resultado del periodo: ingresos menos egresos. */
export async function getIncomeStatement(
  orgId: string,
  from: Date,
  to: Date,
): Promise<{
  income: AccountBalance[];
  expenses: AccountBalance[];
  totalIncomeCents: Cents;
  totalExpenseCents: Cents;
  resultCents: Cents;
}> {
  const { accounts } = await getTrialBalance(orgId, { from, to });

  const income = accounts.filter((a) => a.type === "INCOME");
  const expenses = accounts.filter((a) => a.type === "EXPENSE");

  const totalIncomeCents = sumBy(income, (a) => a.balanceCents);
  const totalExpenseCents = sumBy(expenses, (a) => a.balanceCents);

  return {
    income,
    expenses,
    totalIncomeCents,
    totalExpenseCents,
    resultCents: totalIncomeCents - totalExpenseCents,
  };
}

// ---------------------------------------------------------------------------
//  LIBRO DIARIO Y PLAN DE CUENTAS (pantalla de contabilidad, ROADMAP 3.1-3.2)
// ---------------------------------------------------------------------------

export interface JournalEntryRow {
  id: string;
  entryDate: Date;
  description: string;
  sourceType: string;
  sourceId: string | null;
  status: string;
  lines: {
    id: string;
    accountCode: string;
    accountName: string;
    debitCents: Cents;
    creditCents: Cents;
    memo: string | null;
    leaseId: string | null;
  }[];
}

/**
 * Libro diario paginado: los asientos mas recientes primero.
 *
 * No filtra por status: el original anulado (REVERSED) y su contraasiento
 * (ADJUSTMENT) tienen que verse los dos, o el libro no explica de donde salio
 * cada anulacion.
 */
export async function getJournalEntries(
  orgId: string,
  params: { page?: number; pageSize?: number } = {},
): Promise<{
  entries: JournalEntryRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}> {
  const pageSize = params.pageSize ?? 25;
  const page = Math.max(1, params.page ?? 1);

  const [total, rows] = await Promise.all([
    db.journalEntry.count({ where: { orgId } }),
    db.journalEntry.findMany({
      where: { orgId },
      include: {
        lines: { include: { account: { select: { code: true, name: true } } } },
      },
      orderBy: [{ entryDate: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const entries: JournalEntryRow[] = rows.map((e) => ({
    id: e.id,
    entryDate: e.entryDate,
    description: e.description,
    sourceType: e.sourceType,
    sourceId: e.sourceId,
    status: e.status,
    lines: e.lines.map((l) => ({
      id: l.id,
      accountCode: l.account.code,
      accountName: l.account.name,
      debitCents: Number(l.debitCents),
      creditCents: Number(l.creditCents),
      memo: l.memo,
      leaseId: l.leaseId,
    })),
  }));

  return {
    entries,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}
