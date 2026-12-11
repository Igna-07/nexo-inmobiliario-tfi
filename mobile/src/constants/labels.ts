/** Textos en castellano de los estados y medios de pago que manda el servidor. */
export const INVOICE_STATUS: Record<string, string> = {
  ISSUED: "Pendiente",
  PARTIAL: "Pago parcial",
  PAID: "Pagada",
  OVERDUE: "Vencida",
  VOID: "Anulada",
  DRAFT: "Borrador",
};
export const REQUEST_STATUS: Record<string, string> = {
  OPEN: "Abierto",
  ASSIGNED: "Asignado",
  IN_PROGRESS: "En curso",
  ON_HOLD: "En espera",
  RESOLVED: "Resuelto",
  CLOSED: "Cerrado",
  CANCELLED: "Cancelado",
};
export const METHOD: Record<string, string> = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  CHECK: "Cheque",
  CARD: "Tarjeta",
  MERCADOPAGO: "Mercado Pago",
  DEBIT: "Debito",
  OTHER: "Otro",
};
