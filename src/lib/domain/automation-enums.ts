/**
 * Valores del motor de automatizacion, del bot y de las integraciones.
 *
 * Separado de `enums.ts` porque ese archivo ya cubre el dominio inmobiliario y
 * este cubre la capa de comunicacion. Mezclarlos haria que cualquier pantalla
 * que necesita el nombre de un estado de contrato arrastre tambien todo el
 * vocabulario de WhatsApp.
 */

const list = <const T extends readonly string[]>(v: T) => v;

// --- Integraciones ---------------------------------------------------------

export const INTEGRATION_PROVIDERS = list([
  "WHATSAPP",
  "OPENAI",
  "MERCADOPAGO",
  "ARCA",
  "EMAIL",
  "PORTAL_ZONAPROP",
  "PORTAL_ARGENPROP",
  "PORTAL_MELI",
]);
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const INTEGRATION_LABELS: Record<IntegrationProvider, string> = {
  WHATSAPP: "WhatsApp Business",
  OPENAI: "OpenAI",
  MERCADOPAGO: "Mercado Pago",
  ARCA: "ARCA (ex AFIP)",
  EMAIL: "Email saliente",
  PORTAL_ZONAPROP: "ZonaProp",
  PORTAL_ARGENPROP: "Argenprop",
  PORTAL_MELI: "Mercado Libre Inmuebles",
};

export const INTEGRATION_DESCRIPTIONS: Record<IntegrationProvider, string> = {
  WHATSAPP: "Avisos automaticos y bot de atencion a inquilinos.",
  OPENAI: "Modelo de lenguaje que responde las consultas del bot.",
  MERCADOPAGO: "Cobro online de cuotas y debito automatico.",
  ARCA: "Facturacion electronica y recibos de alquiler.",
  EMAIL: "Envio de liquidaciones y comprobantes por correo.",
  PORTAL_ZONAPROP: "Publicacion automatica de unidades disponibles.",
  PORTAL_ARGENPROP: "Publicacion automatica de unidades disponibles.",
  PORTAL_MELI: "Publicacion automatica de unidades disponibles.",
};

// --- Eventos que disparan automatizaciones ---------------------------------

export const AUTOMATION_EVENTS = list([
  "RENT_DUE_SOON",
  "RENT_OVERDUE",
  "ADJUSTMENT_DUE",
  "ADJUSTMENT_APPLIED",
  "LEASE_EXPIRING",
  "INVOICE_ISSUED",
  "PAYMENT_RECEIVED",
  "SETTLEMENT_ISSUED",
  "MAINTENANCE_OPENED",
  "MAINTENANCE_RESOLVED",
]);
export type AutomationEvent = (typeof AUTOMATION_EVENTS)[number];

export const AUTOMATION_EVENT_LABELS: Record<AutomationEvent, string> = {
  RENT_DUE_SOON: "La cuota esta por vencer",
  RENT_OVERDUE: "La cuota vencio sin pagarse",
  ADJUSTMENT_DUE: "Corresponde ajustar el alquiler",
  ADJUSTMENT_APPLIED: "Se aplico un ajuste",
  LEASE_EXPIRING: "El contrato esta por vencer",
  INVOICE_ISSUED: "Se emitio la cuota del mes",
  PAYMENT_RECEIVED: "Se registro un cobro",
  SETTLEMENT_ISSUED: "Se emitio la liquidacion",
  MAINTENANCE_OPENED: "Se abrio un reclamo",
  MAINTENANCE_RESOLVED: "Se resolvio un reclamo",
};

/**
 * Eventos que se evaluan recorriendo el estado de la cartera (los dispara la
 * corrida diaria) contra los que se disparan en el momento en que ocurre algo.
 *
 * La diferencia importa: los primeros necesitan que alguien los busque, los
 * segundos se emiten desde el servicio que produjo el hecho.
 */
export const SCHEDULED_EVENTS: readonly AutomationEvent[] = [
  "RENT_DUE_SOON",
  "RENT_OVERDUE",
  "ADJUSTMENT_DUE",
  "LEASE_EXPIRING",
];

export const AUDIENCES = list([
  "TENANT",
  "OWNER",
  "GUARANTOR",
  "STAFF",
  "VENDOR",
]);
export type Audience = (typeof AUDIENCES)[number];

export const AUDIENCE_LABELS: Record<Audience, string> = {
  TENANT: "Inquilino",
  OWNER: "Propietario",
  GUARANTOR: "Garante",
  STAFF: "Equipo interno",
  VENDOR: "Proveedor",
};

export const CHANNELS = list(["WHATSAPP", "EMAIL", "SMS", "IN_APP"]);
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel, string> = {
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  SMS: "SMS",
  IN_APP: "Aviso en el sistema",
};

// --- Estados de un mensaje saliente ----------------------------------------

export const MESSAGE_STATUSES = list([
  "PENDING",
  "SENDING",
  "SENT",
  "DELIVERED",
  "READ",
  "FAILED",
  "CANCELLED",
  "SKIPPED",
]);
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export const MESSAGE_STATUS_LABELS: Record<MessageStatus, string> = {
  PENDING: "En cola",
  SENDING: "Enviando",
  SENT: "Enviado",
  DELIVERED: "Entregado",
  READ: "Leido",
  FAILED: "Fallo",
  CANCELLED: "Cancelado",
  SKIPPED: "Omitido",
};

/** Estados desde los que todavia se puede reintentar. */
export const RETRYABLE_STATUSES: readonly MessageStatus[] = [
  "PENDING",
  "FAILED",
];

// --- Conversaciones --------------------------------------------------------

export const CONVERSATION_HANDLERS = list(["BOT", "HUMAN", "CLOSED"]);
export type ConversationHandler = (typeof CONVERSATION_HANDLERS)[number];

export const CONVERSATION_HANDLER_LABELS: Record<ConversationHandler, string> = {
  BOT: "Atiende el bot",
  HUMAN: "Derivado a una persona",
  CLOSED: "Cerrada",
};

/** Filtros de la bandeja de WhatsApp. */
export const INBOX_FILTERS = [
  { key: "mias", label: "Mias" },
  { key: "sin-asignar", label: "Sin asignar" },
  { key: "esperando", label: "Esperando respuesta" },
  { key: "todas", label: "Todas" },
  { key: "bot", label: "Atiende el bot" },
  { key: "cerradas", label: "Cerradas" },
] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number]["key"];

/** Gerentes y administradores ven y escriben en todas; supervisan al equipo. */
export const canSuperviseChats = (role: string): boolean => role === "ADMIN" || role === "MANAGER";

/** Quien puede responder desde la bandeja (el contable solo mira). */
export const canUseChats = (role: string): boolean => canSuperviseChats(role) || role === "AGENT";

/**
 * Puede escribir o cerrar esta conversacion: un supervisor siempre; un agente
 * si es suya o no es de nadie. Evita que dos vendedores le contesten al mismo
 * cliente a la vez.
 */
export function canWriteChat(
  viewer: { userId: string; role: string },
  assignedToId: string | null,
): boolean {
  if (canSuperviseChats(viewer.role)) return true;
  return canUseChats(viewer.role) && (assignedToId === null || assignedToId === viewer.userId);
}

export const CHAT_ROLES = list([
  "USER",
  "ASSISTANT",
  "SYSTEM",
  "TOOL",
  "AGENT",
]);
export type ChatRole = (typeof CHAT_ROLES)[number];

/**
 * Ventana de servicio de WhatsApp: 24 horas desde el ultimo mensaje del
 * usuario. Dentro de la ventana se puede responder con texto libre; fuera, solo
 * con una plantilla aprobada por Meta.
 */
export const WHATSAPP_WINDOW_HOURS = 24;

/**
 * Categorias de plantilla de Meta. La categoria determina el precio: UTILITY es
 * mucho mas barata que MARKETING, y un aviso de vencimiento de alquiler es
 * legitimamente UTILITY porque se refiere a una transaccion en curso.
 *
 * Clasificar un aviso operativo como MARKETING para "asegurarse" de que pase la
 * aprobacion multiplica el costo sin necesidad.
 */
export const TEMPLATE_CATEGORIES = list([
  "UTILITY",
  "MARKETING",
  "AUTHENTICATION",
]);
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

/**
 * Variables que se pueden usar en el texto de cada evento, con {{nombre}}.
 * Tienen que coincidir con lo que arma el motor (automation.ts) o el servicio
 * que emite el evento: una variable que no existe sale tal cual en el mensaje.
 */
export const EVENT_VARIABLES: Record<AutomationEvent, string[]> = {
  RENT_DUE_SOON: ["nombre", "nombreCompleto", "propiedad", "periodo", "importe", "vencimiento", "contrato", "cuota"],
  RENT_OVERDUE: ["nombre", "nombreCompleto", "propiedad", "periodo", "importe", "vencimiento", "contrato", "cuota"],
  ADJUSTMENT_DUE: ["nombre", "contrato", "propiedad", "indice", "alquilerActual", "fecha"],
  ADJUSTMENT_APPLIED: ["nombre"],
  LEASE_EXPIRING: ["nombre", "contrato", "propiedad", "vencimiento", "alquilerActual"],
  INVOICE_ISSUED: ["nombre"],
  PAYMENT_RECEIVED: ["nombre", "nombreCompleto", "importe", "recibo", "fecha", "contrato", "propiedad"],
  SETTLEMENT_ISSUED: ["nombre", "nombreCompleto", "periodo", "importe", "numero"],
  MAINTENANCE_OPENED: ["nombre"],
  MAINTENANCE_RESOLVED: ["nombre", "nombreCompleto", "numero", "reclamo", "propiedad"],
};

/** Eventos que el sistema realmente dispara hoy (los demas no tienen emisor). */
export const WIRED_EVENTS: readonly AutomationEvent[] = [
  "RENT_DUE_SOON",
  "RENT_OVERDUE",
  "ADJUSTMENT_DUE",
  "LEASE_EXPIRING",
  "PAYMENT_RECEIVED",
  "SETTLEMENT_ISSUED",
  "MAINTENANCE_RESOLVED",
];
