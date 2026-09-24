/**
 * Unica fuente de verdad para los valores de los campos "enum" del schema.
 *
 * Se guardan como String en la base (ver nota 2 del schema.prisma) pero se
 * consumen desde TypeScript como union types, de modo que el compilador
 * detecta cualquier valor invalido antes de que llegue a la base.
 *
 * Cada bloque expone:
 *   - la lista `*_VALUES` (runtime, para validar con zod y armar <select>)
 *   - el tipo derivado
 *   - `*_LABELS` con el texto en castellano rioplatense que ve el usuario
 */

// --- helper ----------------------------------------------------------------

/** Declara una lista de literales conservando el tipo estrecho. */
const list = <const T extends readonly string[]>(v: T) => v;

// --- Usuarios y permisos ---------------------------------------------------

export const USER_ROLES = list([
  "ADMIN",
  "MANAGER",
  "AGENT",
  "ACCOUNTANT",
  "TENANT",
  "LANDLORD",
]);
export type UserRole = (typeof USER_ROLES)[number];

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Administrador",
  MANAGER: "Gerente",
  AGENT: "Agente",
  ACCOUNTANT: "Contable",
  TENANT: "Inquilino",
  LANDLORD: "Propietario",
};

/** Roles con acceso al panel interno de la inmobiliaria. */
export const STAFF_ROLES: readonly UserRole[] = [
  "ADMIN",
  "MANAGER",
  "AGENT",
  "ACCOUNTANT",
];

/** Manejan plata de terceros: cobros, liquidaciones, consorcios, indices. */
export const FINANCE_ROLES: readonly UserRole[] = ["ADMIN", "MANAGER", "ACCOUNTANT"];

/** Equipo comercial: setters, closers y quienes los supervisan. */
export const SALES_ROLES: readonly UserRole[] = ["ADMIN", "MANAGER", "AGENT"];

export const isStaffRole = (role: string): role is UserRole =>
  (STAFF_ROLES as readonly string[]).includes(role);

// --- Contactos -------------------------------------------------------------

export const CONTACT_KINDS = list(["PERSON", "COMPANY"]);
export type ContactKind = (typeof CONTACT_KINDS)[number];

export const CONTACT_KIND_LABELS: Record<ContactKind, string> = {
  PERSON: "Persona fisica",
  COMPANY: "Empresa",
};

export const DOC_TYPES = list(["DNI", "CUIT", "CUIL", "PASSPORT", "OTHER"]);
export type DocType = (typeof DOC_TYPES)[number];

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  DNI: "DNI",
  CUIT: "CUIT",
  CUIL: "CUIL",
  PASSPORT: "Pasaporte",
  OTHER: "Otro",
};

/** Condicion frente al IVA (Argentina). */
export const TAX_STATUSES = list([
  "RI",
  "MONOTRIBUTO",
  "EXENTO",
  "CF",
  "NO_CATEGORIZADO",
]);
export type TaxStatus = (typeof TAX_STATUSES)[number];

export const TAX_STATUS_LABELS: Record<TaxStatus, string> = {
  RI: "Responsable Inscripto",
  MONOTRIBUTO: "Monotributista",
  EXENTO: "Exento",
  CF: "Consumidor Final",
  NO_CATEGORIZADO: "No categorizado",
};

// --- Inmuebles -------------------------------------------------------------

export const PROPERTY_KINDS = list([
  "HOUSE",
  "APARTMENT_BUILDING",
  "OFFICE",
  "RETAIL",
  "WAREHOUSE",
  "LAND",
  "MIXED",
]);
export type PropertyKind = (typeof PROPERTY_KINDS)[number];

export const PROPERTY_KIND_LABELS: Record<PropertyKind, string> = {
  HOUSE: "Casa",
  APARTMENT_BUILDING: "Edificio",
  OFFICE: "Oficinas",
  RETAIL: "Local comercial",
  WAREHOUSE: "Deposito",
  LAND: "Terreno",
  MIXED: "Uso mixto",
};

export const UNIT_KINDS = list([
  "APARTMENT",
  "HOUSE",
  "OFFICE",
  "RETAIL",
  "GARAGE",
  "STORAGE",
  "WAREHOUSE",
  "LAND",
]);
export type UnitKind = (typeof UNIT_KINDS)[number];

export const UNIT_KIND_LABELS: Record<UnitKind, string> = {
  APARTMENT: "Departamento",
  HOUSE: "Casa",
  OFFICE: "Oficina",
  RETAIL: "Local",
  GARAGE: "Cochera",
  STORAGE: "Baulera",
  WAREHOUSE: "Deposito",
  LAND: "Lote",
};

export const UNIT_STATUSES = list([
  "AVAILABLE",
  "OCCUPIED",
  "RESERVED",
  "MAINTENANCE",
  "INACTIVE",
]);
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  AVAILABLE: "Disponible",
  OCCUPIED: "Ocupada",
  RESERVED: "Reservada",
  MAINTENANCE: "En refaccion",
  INACTIVE: "Inactiva",
};

// --- Contratos -------------------------------------------------------------

export const LEASE_STATUSES = list([
  "DRAFT",
  "ACTIVE",
  "ENDING",
  "ENDED",
  "TERMINATED",
  "RENEWED",
]);
export type LeaseStatus = (typeof LEASE_STATUSES)[number];

export const LEASE_STATUS_LABELS: Record<LeaseStatus, string> = {
  DRAFT: "Borrador",
  ACTIVE: "Vigente",
  ENDING: "Por vencer",
  ENDED: "Finalizado",
  TERMINATED: "Rescindido",
  RENEWED: "Renovado",
};

export const LEASE_PARTY_ROLES = list([
  "TENANT",
  "GUARANTOR",
  "COSIGNER",
  "OCCUPANT",
]);
export type LeasePartyRole = (typeof LEASE_PARTY_ROLES)[number];

export const LEASE_PARTY_ROLE_LABELS: Record<LeasePartyRole, string> = {
  TENANT: "Inquilino",
  GUARANTOR: "Garante",
  COSIGNER: "Co-firmante",
  OCCUPANT: "Ocupante",
};

export const GUARANTEE_KINDS = list([
  "PROPERTY",
  "SURETY_BOND",
  "SALARY",
  "INSURANCE",
  "DEPOSIT",
  "NONE",
]);
export type GuaranteeKind = (typeof GUARANTEE_KINDS)[number];

export const GUARANTEE_KIND_LABELS: Record<GuaranteeKind, string> = {
  PROPERTY: "Garantia propietaria",
  SURETY_BOND: "Seguro de caucion",
  SALARY: "Recibo de sueldo",
  INSURANCE: "Poliza de seguro",
  DEPOSIT: "Deposito ampliado",
  NONE: "Sin garantia",
};

export const COMMISSION_MODES = list([
  "PERCENT_OF_COLLECTED",
  "PERCENT_OF_RENT",
  "FIXED",
]);
export type CommissionMode = (typeof COMMISSION_MODES)[number];

export const COMMISSION_MODE_LABELS: Record<CommissionMode, string> = {
  PERCENT_OF_COLLECTED: "% de lo efectivamente cobrado",
  PERCENT_OF_RENT: "% del alquiler devengado",
  FIXED: "Importe fijo mensual",
};

// --- Indices de ajuste -----------------------------------------------------

export const INDEX_KINDS = list([
  "ICL",
  "IPC",
  "UVA",
  "CER",
  "CVS",
  "FIXED_PCT",
  "NONE",
]);
export type IndexKind = (typeof INDEX_KINDS)[number];

export const INDEX_KIND_LABELS: Record<IndexKind, string> = {
  ICL: "ICL (Indice de Contratos de Locacion - BCRA)",
  IPC: "IPC (Indice de Precios al Consumidor - INDEC)",
  UVA: "UVA (Unidad de Valor Adquisitivo - BCRA)",
  CER: "CER (Coeficiente de Estabilizacion de Referencia)",
  CVS: "CVS (Coeficiente de Variacion Salarial)",
  FIXED_PCT: "Porcentaje fijo pactado",
  NONE: "Sin ajuste",
};

/** Indices que se leen de una serie publicada (los demas se calculan). */
export const SERIES_INDEX_KINDS: readonly IndexKind[] = [
  "ICL",
  "IPC",
  "UVA",
  "CER",
  "CVS",
];

/** Periodicidad tipica de publicacion, usada al interpolar valores faltantes. */
export const INDEX_FREQUENCY: Record<IndexKind, "DAILY" | "MONTHLY" | "NONE"> = {
  ICL: "DAILY",
  IPC: "MONTHLY",
  UVA: "DAILY",
  CER: "DAILY",
  CVS: "MONTHLY",
  FIXED_PCT: "NONE",
  NONE: "NONE",
};

/** Frecuencias de ajuste habituales, en meses. */
export const ADJUSTMENT_FREQUENCIES = list(["1", "2", "3", "4", "6", "12"]);

export const ADJUSTMENT_FREQUENCY_LABELS: Record<string, string> = {
  "1": "Mensual",
  "2": "Bimestral",
  "3": "Trimestral",
  "4": "Cuatrimestral",
  "6": "Semestral",
  "12": "Anual",
};

// --- Conceptos facturables -------------------------------------------------

export const CHARGE_KINDS = list([
  "RENT",
  "EXPENSAS",
  "ABL",
  "WATER",
  "GAS",
  "ELECTRICITY",
  "INSURANCE",
  "PARKING",
  "PUNITIVE",
  "ADJUSTMENT",
  "DISCOUNT",
  "OTHER",
]);
export type ChargeKind = (typeof CHARGE_KINDS)[number];

export const CHARGE_KIND_LABELS: Record<ChargeKind, string> = {
  RENT: "Alquiler",
  EXPENSAS: "Expensas",
  ABL: "ABL / Inmobiliario",
  WATER: "Agua",
  GAS: "Gas",
  ELECTRICITY: "Luz",
  INSURANCE: "Seguro",
  PARKING: "Cochera",
  PUNITIVE: "Intereses punitorios",
  ADJUSTMENT: "Ajuste",
  DISCOUNT: "Bonificacion",
  OTHER: "Otro",
};

/**
 * Destinatario final del importe. Es el campo que hace posible la liquidacion:
 * cada peso facturado sabe de quien es antes siquiera de cobrarse.
 *
 *   OWNER       -> es del propietario (el alquiler, la cochera)
 *   AGENCY      -> es de la inmobiliaria (punitorios, gastos administrativos)
 *   THIRD_PARTY -> se cobra y se gira a un tercero (expensas al consorcio, ABL al fisco)
 */
export const PAYABLE_TO = list(["OWNER", "AGENCY", "THIRD_PARTY"]);
export type PayableTo = (typeof PAYABLE_TO)[number];

export const PAYABLE_TO_LABELS: Record<PayableTo, string> = {
  OWNER: "Propietario",
  AGENCY: "Inmobiliaria",
  THIRD_PARTY: "Tercero",
};

/** Destinatario por defecto segun el concepto. */
export const DEFAULT_PAYABLE_TO: Record<ChargeKind, PayableTo> = {
  RENT: "OWNER",
  EXPENSAS: "THIRD_PARTY",
  ABL: "THIRD_PARTY",
  WATER: "THIRD_PARTY",
  GAS: "THIRD_PARTY",
  ELECTRICITY: "THIRD_PARTY",
  INSURANCE: "THIRD_PARTY",
  PARKING: "OWNER",
  PUNITIVE: "AGENCY",
  ADJUSTMENT: "OWNER",
  DISCOUNT: "OWNER",
  OTHER: "OWNER",
};

/**
 * Prioridad de imputacion de pagos parciales: cuando el inquilino paga de menos,
 * el dinero cancela primero lo que tiene el numero mas bajo.
 *
 * Criterio adoptado: primero los pass-through que la inmobiliaria debe girar si
 * o si (expensas, impuestos), despues el alquiler del propietario, y al final los
 * punitorios que son ingreso propio. Es el orden que menos perjudica al tercero
 * y al propietario, y el mas defendible ante un reclamo.
 */
export const CHARGE_PRIORITY: Record<ChargeKind, number> = {
  EXPENSAS: 10,
  ABL: 20,
  WATER: 25,
  GAS: 26,
  ELECTRICITY: 27,
  INSURANCE: 30,
  RENT: 40,
  PARKING: 45,
  ADJUSTMENT: 50,
  OTHER: 60,
  DISCOUNT: 70,
  PUNITIVE: 90,
};

export const AMOUNT_MODES = list(["FIXED", "VARIABLE"]);
export type AmountMode = (typeof AMOUNT_MODES)[number];

export const AMOUNT_MODE_LABELS: Record<AmountMode, string> = {
  FIXED: "Importe fijo",
  VARIABLE: "Variable (se carga cada mes)",
};

// --- Cuotas y cobranza -----------------------------------------------------

export const INVOICE_STATUSES = list([
  "DRAFT",
  "ISSUED",
  "PARTIAL",
  "PAID",
  "OVERDUE",
  "VOID",
]);
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  DRAFT: "Borrador",
  ISSUED: "Emitida",
  PARTIAL: "Pago parcial",
  PAID: "Cobrada",
  OVERDUE: "Vencida",
  VOID: "Anulada",
};

export const PAYMENT_METHODS = list([
  "CASH",
  "TRANSFER",
  "CHECK",
  "CARD",
  "MERCADOPAGO",
  "DEBIT",
  "OTHER",
]);
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  CHECK: "Cheque",
  CARD: "Tarjeta",
  MERCADOPAGO: "Mercado Pago",
  DEBIT: "Debito automatico",
  OTHER: "Otro",
};

export const PAYMENT_STATUSES = list([
  "RECEIVED",
  "DEPOSITED",
  "RECONCILED",
  "BOUNCED",
  "VOID",
]);
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  RECEIVED: "Recibido",
  DEPOSITED: "Depositado",
  RECONCILED: "Conciliado",
  BOUNCED: "Rechazado",
  VOID: "Anulado",
};

// --- Liquidaciones ---------------------------------------------------------

export const SETTLEMENT_STATUSES = list(["DRAFT", "ISSUED", "PAID", "VOID"]);
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

export const SETTLEMENT_STATUS_LABELS: Record<SettlementStatus, string> = {
  DRAFT: "Borrador",
  ISSUED: "Emitida",
  PAID: "Pagada",
  VOID: "Anulada",
};

export const SETTLEMENT_LINE_KINDS = list([
  "COLLECTED",
  "COMMISSION",
  "DEDUCTION",
  "ADJUSTMENT",
]);
export type SettlementLineKind = (typeof SETTLEMENT_LINE_KINDS)[number];

export const SETTLEMENT_LINE_KIND_LABELS: Record<SettlementLineKind, string> = {
  COLLECTED: "Cobrado",
  COMMISSION: "Honorarios",
  DEDUCTION: "Descuento",
  ADJUSTMENT: "Ajuste",
};

// --- Contabilidad ----------------------------------------------------------

export const ACCOUNT_TYPES = list([
  "ASSET",
  "LIABILITY",
  "EQUITY",
  "INCOME",
  "EXPENSE",
]);
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  ASSET: "Activo",
  LIABILITY: "Pasivo",
  EQUITY: "Patrimonio Neto",
  INCOME: "Ingresos",
  EXPENSE: "Egresos",
};

/** Signo natural de la cuenta: 1 = saldo deudor, -1 = saldo acreedor. */
export const ACCOUNT_NATURAL_SIGN: Record<AccountType, 1 | -1> = {
  ASSET: 1,
  EXPENSE: 1,
  LIABILITY: -1,
  EQUITY: -1,
  INCOME: -1,
};

export const JOURNAL_SOURCE_TYPES = list([
  "INVOICE",
  "PAYMENT",
  "SETTLEMENT",
  "MANUAL",
  "ADJUSTMENT",
  // El motor (accounting.ts, syncWorkOrderEntry) ya postea con este origen;
  // faltaba en esta lista, que es la unica fuente de verdad de los valores.
  "WORK_ORDER",
]);
export type JournalSourceType = (typeof JOURNAL_SOURCE_TYPES)[number];

/** Etiqueta en castellano del origen de un asiento, para el libro diario. */
export const JOURNAL_SOURCE_TYPE_LABELS: Record<JournalSourceType, string> = {
  INVOICE: "Cuota",
  PAYMENT: "Cobro",
  SETTLEMENT: "Liquidacion",
  MANUAL: "Manual",
  ADJUSTMENT: "Anulacion",
  WORK_ORDER: "Orden de trabajo",
};

export const JOURNAL_ENTRY_STATUSES = list(["DRAFT", "POSTED", "REVERSED"]);
export type JournalEntryStatus = (typeof JOURNAL_ENTRY_STATUSES)[number];

export const JOURNAL_ENTRY_STATUS_LABELS: Record<JournalEntryStatus, string> = {
  DRAFT: "Borrador",
  POSTED: "Vigente",
  REVERSED: "Anulado",
};

// --- Mantenimiento ---------------------------------------------------------

export const MAINTENANCE_PRIORITIES = list([
  "LOW",
  "MEDIUM",
  "HIGH",
  "EMERGENCY",
]);
export type MaintenancePriority = (typeof MAINTENANCE_PRIORITIES)[number];

export const MAINTENANCE_PRIORITY_LABELS: Record<MaintenancePriority, string> = {
  LOW: "Baja",
  MEDIUM: "Media",
  HIGH: "Alta",
  EMERGENCY: "Urgencia",
};

export const MAINTENANCE_STATUSES = list([
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
  "ON_HOLD",
  "RESOLVED",
  "CLOSED",
  "CANCELLED",
]);
export type MaintenanceStatus = (typeof MAINTENANCE_STATUSES)[number];

export const MAINTENANCE_STATUS_LABELS: Record<MaintenanceStatus, string> = {
  OPEN: "Abierto",
  ASSIGNED: "Asignado",
  IN_PROGRESS: "En curso",
  ON_HOLD: "En espera",
  RESOLVED: "Resuelto",
  CLOSED: "Cerrado",
  CANCELLED: "Cancelado",
};

export const COST_RESPONSIBILITIES = list([
  "OWNER",
  "TENANT",
  "AGENCY",
  "INSURANCE",
  "UNDECIDED",
]);
export type CostResponsibility = (typeof COST_RESPONSIBILITIES)[number];

export const COST_RESPONSIBILITY_LABELS: Record<CostResponsibility, string> = {
  OWNER: "Propietario",
  TENANT: "Inquilino",
  AGENCY: "Inmobiliaria",
  INSURANCE: "Seguro",
  UNDECIDED: "A definir",
};

export const WORK_ORDER_STATUSES = list([
  "PENDING",
  "SCHEDULED",
  "IN_PROGRESS",
  "DONE",
  "INVOICED",
  "PAID",
  "CANCELLED",
]);
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  PENDING: "Pendiente",
  SCHEDULED: "Agendada",
  IN_PROGRESS: "En ejecucion",
  DONE: "Finalizada",
  INVOICED: "Facturada",
  PAID: "Pagada",
  CANCELLED: "Cancelada",
};

// --- CRM -------------------------------------------------------------------

export const LEAD_SOURCES = list([
  "WEB",
  "PORTAL",
  "REFERRAL",
  "WALK_IN",
  "PHONE",
  "WHATSAPP",
  "SOCIAL",
  "OTHER",
]);
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  WEB: "Sitio web",
  PORTAL: "Portal inmobiliario",
  REFERRAL: "Referido",
  WALK_IN: "Vino a la oficina",
  PHONE: "Telefono",
  WHATSAPP: "WhatsApp",
  SOCIAL: "Redes sociales",
  OTHER: "Otro",
};

export const LEAD_STATUSES = list([
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "VISIT_SCHEDULED",
  "VISITED",
  "OFFER",
  "WON",
  "LOST",
]);
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "Nuevo",
  CONTACTED: "Contactado",
  QUALIFIED: "Calificado",
  VISIT_SCHEDULED: "Visita agendada",
  VISITED: "Visito",
  OFFER: "Con oferta",
  WON: "Ganado",
  LOST: "Perdido",
};

export const ACTIVITY_KINDS = list([
  "NOTE",
  "CALL",
  "EMAIL",
  "WHATSAPP",
  "VISIT",
  "TASK",
  "MEETING",
]);
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  NOTE: "Nota",
  CALL: "Llamada",
  EMAIL: "Email",
  WHATSAPP: "WhatsApp",
  VISIT: "Visita",
  TASK: "Tarea",
  MEETING: "Reunion",
};

// --- Comercial: publicaciones y operaciones --------------------------------

export const LISTING_OPERATIONS = list(["SALE", "RENT"]);
export type ListingOperation = (typeof LISTING_OPERATIONS)[number];

export const LISTING_OPERATION_LABELS: Record<ListingOperation, string> = {
  SALE: "Venta",
  RENT: "Alquiler",
};

export const LISTING_STATUSES = list([
  "DRAFT",
  "ACTIVE",
  "RESERVED",
  "CLOSED",
  "PAUSED",
]);
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const LISTING_STATUS_LABELS: Record<ListingStatus, string> = {
  DRAFT: "Borrador",
  ACTIVE: "Publicada",
  RESERVED: "Reservada",
  CLOSED: "Cerrada",
  PAUSED: "Pausada",
};

export const DEAL_STATUSES = list(["RESERVED", "SIGNED", "CLOSED", "FALLEN"]);
export type DealStatus = (typeof DEAL_STATUSES)[number];

/** Etiquetas segun la operacion: en una venta se firma boleto y se escritura. */
export const DEAL_STATUS_LABELS: Record<DealStatus, string> = {
  RESERVED: "Reservada",
  SIGNED: "Boleto / contrato firmado",
  CLOSED: "Escriturada / entregada",
  FALLEN: "Caida",
};

export const CURRENCIES = list(["ARS", "USD"]);
export type Currency = (typeof CURRENCIES)[number];

// --- Documentos y series ---------------------------------------------------

export const DOCUMENT_KINDS = list([
  "CONTRACT",
  "ID",
  "RECEIPT",
  "SETTLEMENT",
  "INVOICE",
  "PHOTO",
  "INSPECTION",
  "INSURANCE",
  "OTHER",
]);
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  CONTRACT: "Contrato",
  ID: "Documentacion personal",
  RECEIPT: "Recibo",
  SETTLEMENT: "Liquidacion",
  INVOICE: "Factura",
  PHOTO: "Foto",
  INSPECTION: "Inspeccion",
  INSURANCE: "Poliza",
  OTHER: "Otro",
};

export const SERIES_KINDS = list([
  "LEASE",
  "INVOICE",
  "RECEIPT",
  "SETTLEMENT",
  "MAINTENANCE",
  "WORK_ORDER",
  "LISTING",
  "DEAL",
  "CONSORTIUM_LIQUIDATION",
  "CONSORTIUM_PAYMENT",
  "CONSORTIUM_PAYSLIP",
]);
export type SeriesKind = (typeof SERIES_KINDS)[number];

/** Prefijo por defecto de cada numerador al crear una organizacion. */
export const SERIES_DEFAULT_PREFIX: Record<SeriesKind, string> = {
  LEASE: "CTR-",
  INVOICE: "CUO-",
  RECEIPT: "REC-",
  SETTLEMENT: "LIQ-",
  MAINTENANCE: "REC-M-",
  WORK_ORDER: "OT-",
  LISTING: "PUB-",
  DEAL: "OP-",
  CONSORTIUM_LIQUIDATION: "EXP-",
  CONSORTIUM_PAYMENT: "RCE-",
  CONSORTIUM_PAYSLIP: "RS-",
};

// --- Notificaciones --------------------------------------------------------

export const NOTIFICATION_KINDS = list([
  "RENT_DUE",
  "RENT_OVERDUE",
  "ADJUSTMENT_DUE",
  "LEASE_EXPIRING",
  "MAINTENANCE",
  "SETTLEMENT",
  "SYSTEM",
]);
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
  RENT_DUE: "Cuota por vencer",
  RENT_OVERDUE: "Cuota vencida",
  ADJUSTMENT_DUE: "Ajuste pendiente",
  LEASE_EXPIRING: "Contrato por vencer",
  MAINTENANCE: "Mantenimiento",
  SETTLEMENT: "Liquidacion",
  SYSTEM: "Sistema",
};

// --- Consorcios --------------------------------------------------------------

/**
 * Rubros de gastos de la liquidacion de expensas, en el orden en que los
 * presenta la practica de la Ley 941 (CABA). El orden importa: el impreso los
 * lista asi y los propietarios estan acostumbrados a leerlos asi.
 */
export const CONSORTIUM_EXPENSE_CATEGORIES = list([
  "PAYROLL",
  "UTILITIES",
  "SERVICE_CONTRACTS",
  "COMMON_MAINTENANCE",
  "UNIT_REPAIRS",
  "BANK",
  "CLEANING",
  "ADMINISTRATION",
  "INSURANCE",
  "OTHER",
]);
export type ConsortiumExpenseCategory = (typeof CONSORTIUM_EXPENSE_CATEGORIES)[number];

export const CONSORTIUM_EXPENSE_CATEGORY_LABELS: Record<ConsortiumExpenseCategory, string> = {
  PAYROLL: "1. Remuneraciones al personal y cargas sociales",
  UTILITIES: "2. Servicios publicos",
  SERVICE_CONTRACTS: "3. Abonos de servicios",
  COMMON_MAINTENANCE: "4. Mantenimiento de partes comunes",
  UNIT_REPAIRS: "5. Reparaciones en unidades",
  BANK: "6. Gastos bancarios",
  CLEANING: "7. Gastos de limpieza",
  ADMINISTRATION: "8. Gastos de administracion",
  INSURANCE: "9. Seguros",
  OTHER: "10. Otros",
};

/** Medios de cobro de expensas: un subconjunto de PAYMENT_METHODS. */
export const CONSORTIUM_PAYMENT_METHODS = ["CASH", "TRANSFER", "CHECK", "OTHER"] as const;

export const CONSORTIUM_EXPENSE_KINDS = list(["ORDINARY", "EXTRAORDINARY"]);
export type ConsortiumExpenseKind = (typeof CONSORTIUM_EXPENSE_KINDS)[number];

export const CONSORTIUM_EXPENSE_KIND_LABELS: Record<ConsortiumExpenseKind, string> = {
  ORDINARY: "Ordinaria",
  EXTRAORDINARY: "Extraordinaria",
};

/** Orden del embudo de prospectos. Define las columnas del tablero y el avance permitido. */
export const LEAD_FUNNEL: readonly LeadStatus[] = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "VISIT_SCHEDULED",
  "VISITED",
  "OFFER",
  "WON",
];

/** Estados de prospecto que ya no avanzan. */
export const CLOSED_LEAD_STATUSES: readonly LeadStatus[] = ["WON", "LOST"];

/** Etapas en las que el setter ya puede pasarle el prospecto a un closer. */
export const HANDOFF_LEAD_STATUSES: readonly LeadStatus[] = ["QUALIFIED", "VISIT_SCHEDULED", "VISITED", "OFFER"];
