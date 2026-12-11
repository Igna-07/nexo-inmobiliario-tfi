/** Espejo de TenantPortalData en src/backend/services/rentals/portal.ts (servidor). */
export interface Resumen {
  contactName: string;
  leases: {
    id: string;
    number: string;
    propertyName: string;
    unitLabel: string;
    address: string;
    startDate: string;
    endDate: string;
    currentRentCents: number;
    adjustmentIndex: string;
    nextAdjustmentDate: string | null;
    dueDay: number;
    monthlyTotalCents: number;
  }[];
  balanceCents: number;
  overdueCents: number;
  openItems: { label: string; balanceCents: number; dueDate: string; invoiceNumber: string; isOverdue: boolean }[];
  invoices: {
    id: string;
    number: string;
    periodYear: number;
    periodMonth: number;
    dueDate: string;
    totalCents: number;
    paidCents: number;
    status: string;
  }[];
  payments: { id: string; receiptNumber: string | null; paymentDate: string; amountCents: number; method: string }[];
  requests: { id: string; number: string; title: string; status: string; openedAt: string }[];
}
