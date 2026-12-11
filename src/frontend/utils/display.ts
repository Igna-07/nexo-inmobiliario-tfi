import type { Tone } from "@/frontend/components/ui";
import {
  INVOICE_STATUS_LABELS,
  LEASE_STATUS_LABELS,
  LEAD_STATUS_LABELS,
  LISTING_STATUS_LABELS,
  DEAL_STATUS_LABELS,
  type ListingStatus,
  type DealStatus,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
  SETTLEMENT_STATUS_LABELS,
  UNIT_STATUS_LABELS,
  type InvoiceStatus,
  type LeadStatus,
  type LeaseStatus,
  type MaintenancePriority,
  type MaintenanceStatus,
  type SettlementStatus,
  type UnitStatus,
} from "@/shared/domain/enums";

/**
 * Traduccion de estados a etiqueta + color.
 *
 * Centralizado a proposito: que "vencida" sea rojo en el listado de cuotas, en
 * el tablero y en el portal del inquilino no puede depender de que cada
 * pantalla se acuerde. Un mismo estado se ve igual en todo el sistema.
 */

export interface Display {
  label: string;
  tone: Tone;
}

const INVOICE_TONES: Record<InvoiceStatus, Tone> = {
  DRAFT: "neutral",
  ISSUED: "info",
  PARTIAL: "warn",
  PAID: "ok",
  OVERDUE: "danger",
  VOID: "neutral",
};

export const invoiceDisplay = (status: string): Display => ({
  label: INVOICE_STATUS_LABELS[status as InvoiceStatus] ?? status,
  tone: INVOICE_TONES[status as InvoiceStatus] ?? "neutral",
});

const LEASE_TONES: Record<LeaseStatus, Tone> = {
  DRAFT: "neutral",
  ACTIVE: "ok",
  ENDING: "warn",
  ENDED: "neutral",
  TERMINATED: "danger",
  RENEWED: "info",
};

export const leaseDisplay = (status: string): Display => ({
  label: LEASE_STATUS_LABELS[status as LeaseStatus] ?? status,
  tone: LEASE_TONES[status as LeaseStatus] ?? "neutral",
});

const UNIT_TONES: Record<UnitStatus, Tone> = {
  AVAILABLE: "info",
  OCCUPIED: "ok",
  RESERVED: "warn",
  MAINTENANCE: "warn",
  INACTIVE: "neutral",
};

export const unitDisplay = (status: string): Display => ({
  label: UNIT_STATUS_LABELS[status as UnitStatus] ?? status,
  tone: UNIT_TONES[status as UnitStatus] ?? "neutral",
});

const SETTLEMENT_TONES: Record<SettlementStatus, Tone> = {
  DRAFT: "neutral",
  ISSUED: "info",
  PAID: "ok",
  VOID: "neutral",
};

export const settlementDisplay = (status: string): Display => ({
  label: SETTLEMENT_STATUS_LABELS[status as SettlementStatus] ?? status,
  tone: SETTLEMENT_TONES[status as SettlementStatus] ?? "neutral",
});

const MAINTENANCE_TONES: Record<MaintenanceStatus, Tone> = {
  OPEN: "danger",
  ASSIGNED: "warn",
  IN_PROGRESS: "info",
  ON_HOLD: "neutral",
  RESOLVED: "ok",
  CLOSED: "neutral",
  CANCELLED: "neutral",
};

export const maintenanceDisplay = (status: string): Display => ({
  label: MAINTENANCE_STATUS_LABELS[status as MaintenanceStatus] ?? status,
  tone: MAINTENANCE_TONES[status as MaintenanceStatus] ?? "neutral",
});

const PRIORITY_TONES: Record<MaintenancePriority, Tone> = {
  LOW: "neutral",
  MEDIUM: "info",
  HIGH: "warn",
  EMERGENCY: "danger",
};

export const priorityDisplay = (priority: string): Display => ({
  label: MAINTENANCE_PRIORITY_LABELS[priority as MaintenancePriority] ?? priority,
  tone: PRIORITY_TONES[priority as MaintenancePriority] ?? "neutral",
});

const LEAD_TONES: Record<LeadStatus, Tone> = {
  NEW: "info",
  CONTACTED: "info",
  QUALIFIED: "accent",
  VISIT_SCHEDULED: "warn",
  VISITED: "warn",
  OFFER: "accent",
  WON: "ok",
  LOST: "neutral",
};

export const leadDisplay = (status: string): Display => ({
  label: LEAD_STATUS_LABELS[status as LeadStatus] ?? status,
  tone: LEAD_TONES[status as LeadStatus] ?? "neutral",
});

/** Tono segun cuantos dias faltan (o pasaron) para un vencimiento. */
export function dueTone(daysUntilDue: number): Tone {
  if (daysUntilDue < 0) return "danger";
  if (daysUntilDue <= 7) return "warn";
  return "neutral";
}

const LISTING_TONES: Record<ListingStatus, Tone> = {
  DRAFT: "neutral",
  ACTIVE: "ok",
  RESERVED: "warn",
  CLOSED: "info",
  PAUSED: "neutral",
};

export const listingDisplay = (status: string): Display => ({
  label: LISTING_STATUS_LABELS[status as ListingStatus] ?? status,
  tone: LISTING_TONES[status as ListingStatus] ?? "neutral",
});

const DEAL_TONES: Record<DealStatus, Tone> = {
  RESERVED: "warn",
  SIGNED: "accent",
  CLOSED: "ok",
  FALLEN: "danger",
};

export const dealDisplay = (status: string): Display => ({
  label: DEAL_STATUS_LABELS[status as DealStatus] ?? status,
  tone: DEAL_TONES[status as DealStatus] ?? "neutral",
});
