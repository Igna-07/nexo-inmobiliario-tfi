import { db } from "@/backend/database/db";
import { addDays, addMonths, daysBetween, startOfDayUTC, today } from "@/shared/utils/dates";

/**
 * RIESGO DE MOROSIDAD (ROADMAP 6.5)
 *
 * Una regla, no un modelo: con decenas de contratos por inmobiliaria no hay
 * datos para entrenar nada serio, y un puntaje que nadie puede explicar no le
 * sirve al operador que tiene que decirle al propietario POR QUE su inquilino
 * esta en riesgo. Cada punto del puntaje se puede leer en voz alta.
 *
 * Mira los ultimos 12 meses:
 *   - que parte de las cuotas se pago tarde (despues del vencimiento + gracia)
 *   - cuantos dias de atraso promedio
 *   - si hoy tiene cuotas vencidas impagas, y hace cuanto
 */

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";

export interface RiskInput {
  /** Cuotas vencidas en la ventana, pagadas o no. */
  dueInvoices: number;
  /** De esas, cuantas se pagaron (o siguen impagas) pasado el vencimiento + gracia. */
  lateInvoices: number;
  /** Dias de atraso promedio de las cuotas tardias. */
  avgDaysLate: number;
  /** Dias de la cuota impaga mas vieja; 0 si esta al dia. */
  oldestOverdueDays: number;
}

export interface RiskResult {
  level: RiskLevel;
  score: number;
  reasons: string[];
}

/** La regla, pura y probada en tests/test-risk.ts. */
export function scoreRisk(input: RiskInput): RiskResult {
  const reasons: string[] = [];
  let score = 0;

  if (input.dueInvoices > 0) {
    const lateShare = input.lateInvoices / input.dueInvoices;
    score += Math.round(lateShare * 50);
    if (input.lateInvoices > 0) {
      reasons.push(
        `Pago tarde ${input.lateInvoices} de ${input.dueInvoices} cuotas del ultimo ano`,
      );
    }
    if (input.avgDaysLate >= 10) {
      score += 15;
      reasons.push(`Atraso promedio de ${Math.round(input.avgDaysLate)} dias`);
    }
  }

  if (input.oldestOverdueDays > 0) {
    score += input.oldestOverdueDays > 60 ? 35 : input.oldestOverdueDays > 30 ? 25 : 10;
    reasons.push(`Tiene deuda vencida hace ${input.oldestOverdueDays} dias`);
  }

  score = Math.min(score, 100);
  const level: RiskLevel = score >= 50 ? "HIGH" : score >= 20 ? "MEDIUM" : "LOW";
  return { level, score, reasons };
}

export const RISK_LABELS: Record<RiskLevel, string> = {
  LOW: "Riesgo bajo",
  MEDIUM: "Riesgo medio",
  HIGH: "Riesgo alto",
};

/** Riesgo de los contratos vigentes de una organizacion (o de uno solo). */
export async function getLeaseRisks(
  orgId: string,
  leaseId?: string,
): Promise<Map<string, RiskResult>> {
  const now = today();
  const since = addMonths(now, -12);

  const leases = await db.lease.findMany({
    where: {
      orgId,
      status: { in: ["ACTIVE", "ENDING"] },
      ...(leaseId ? { id: leaseId } : {}),
    },
    select: {
      id: true,
      graceDays: true,
      invoices: {
        where: { status: { not: "VOID" }, dueDate: { gte: since, lt: now } },
        select: {
          dueDate: true,
          status: true,
          allocations: { select: { payment: { select: { paymentDate: true, status: true } } } },
        },
      },
    },
  });

  const out = new Map<string, RiskResult>();
  for (const lease of leases) {
    let late = 0;
    let lateDays = 0;
    let oldestOverdue = 0;

    for (const inv of lease.invoices) {
      const limit = addDays(startOfDayUTC(inv.dueDate), lease.graceDays);
      if (inv.status === "PAID") {
        const paidOn = inv.allocations
          .filter((a) => a.payment.status !== "VOID")
          .map((a) => a.payment.paymentDate.getTime())
          .reduce((max, t) => Math.max(max, t), 0);
        if (paidOn > limit.getTime()) {
          late++;
          lateDays += daysBetween(limit, new Date(paidOn));
        }
      } else if (now > limit) {
        late++;
        const days = daysBetween(startOfDayUTC(inv.dueDate), now);
        lateDays += days;
        oldestOverdue = Math.max(oldestOverdue, days);
      }
    }

    out.set(
      lease.id,
      scoreRisk({
        dueInvoices: lease.invoices.length,
        lateInvoices: late,
        avgDaysLate: late > 0 ? lateDays / late : 0,
        oldestOverdueDays: oldestOverdue,
      }),
    );
  }
  return out;
}
