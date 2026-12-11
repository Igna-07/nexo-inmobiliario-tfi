"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Clock, User } from "lucide-react";
import { formatMoney } from "@/shared/utils/money";
import { cn } from "@/frontend/components/ui";
import {
  LEAD_STATUS_LABELS,
  UNIT_KIND_LABELS,
  type LeadStatus,
  type UnitKind,
} from "@/shared/domain/enums";
import { updateLeadStatusAction } from "@/backend/actions/prospectos";
import type { LeadListItem } from "@/backend/services/sales/crm";
import { LEAD_FUNNEL as FUNNEL } from "@/shared/domain/enums";

/** Lo minimo que necesita una tarjeta: evita mandar el prospecto entero al cliente. */
export type BoardLead = Pick<
  LeadListItem,
  | "id"
  | "fullName"
  | "status"
  | "budgetCents"
  | "searchKinds"
  | "searchZones"
  | "assignedToName"
  | "closerName"
  | "staleDays"
>;

/** Iniciales del agente asignado, para no ocupar lugar en una tarjeta chica. */
function initials(name: string | null): string {
  if (!name) return "—";
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** Que busca el prospecto, en una linea corta. */
function searchLine(lead: BoardLead): string | null {
  const kinds = lead.searchKinds
    ?.split(",")
    .filter(Boolean)
    .map((k) => UNIT_KIND_LABELS[k as UnitKind] ?? k)
    .join(" / ");
  const parts = [kinds, lead.searchZones].filter(Boolean);
  if (parts.length > 0) return parts.join(" · ");
  if (lead.budgetCents) return formatMoney(lead.budgetCents, { hideDecimals: true });
  return null;
}

/**
 * Tablero de prospectos: una columna por estado del embudo, arrastrables entre
 * columnas. LOST queda aparte, colapsada, porque no es un paso del embudo sino
 * el final de la linea: mezclarla con las demas ensuciaria el flujo normal.
 *
 * El movimiento es optimista: la tarjeta salta de columna al soltarla y recien
 * despues se confirma contra el servidor. Si la accion falla, vuelve a su lugar.
 */
export function LeadsBoard({ leads: initialLeads }: { leads: BoardLead[] }) {
  const router = useRouter();
  const [leads, setLeads] = useState(initialLeads);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lostExpanded, setLostExpanded] = useState(false);

  async function moveTo(leadId: string, status: LeadStatus) {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.status === status) return;

    let note = "";
    if (status === "LOST") {
      const reason = window.prompt("Motivo de la perdida (obligatorio):");
      if (!reason || reason.trim().length < 3) return;
      note = reason.trim();
    }

    const previousStatus = lead.status;
    setError(null);
    setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status } : l)));

    const formData = new FormData();
    formData.set("leadId", leadId);
    formData.set("status", status);
    formData.set("note", note);

    const result = await updateLeadStatusAction({}, formData);
    if (result.error) {
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status: previousStatus } : l)));
      setError(result.error);
    } else {
      router.refresh();
    }
  }

  const lost = leads.filter((l) => l.status === "LOST");
  const columns = FUNNEL.map((status) => ({
    status,
    items: leads.filter((l) => l.status === status),
  }));

  return (
    <div className="space-y-3">
      {error ? (
        <p className="rounded-lg px-3 py-2 text-xs" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
          {error}
        </p>
      ) : null}

      <div className="flex gap-3 overflow-x-auto pb-2">
        {columns.map((col) => (
          <Column
            key={col.status}
            title={LEAD_STATUS_LABELS[col.status]}
            count={col.items.length}
            onDrop={(id) => moveTo(id, col.status)}
          >
            {col.items.map((lead) => (
              <LeadCard
                key={lead.id}
                lead={lead}
                dragging={draggingId === lead.id}
                onDragStart={() => setDraggingId(lead.id)}
                onDragEnd={() => setDraggingId(null)}
              />
            ))}
          </Column>
        ))}

        {/* Perdidos: colapsada, al final. No es un paso del embudo. */}
        <div className="w-40 shrink-0">
          <button
            type="button"
            onClick={() => setLostExpanded((v) => !v)}
            className="mb-2 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium"
            style={{ background: "var(--surface-2)", color: "var(--text-muted)" }}
          >
            <span>Perdidos ({lost.length})</span>
          </button>
          {lostExpanded ? (
            <DropZone onDrop={(id) => moveTo(id, "LOST")} className="max-h-[60vh] space-y-2 overflow-y-auto">
              {lost.map((lead) => (
                <LeadCard
                  key={lead.id}
                  lead={lead}
                  dragging={draggingId === lead.id}
                  onDragStart={() => setDraggingId(lead.id)}
                  onDragEnd={() => setDraggingId(null)}
                />
              ))}
            </DropZone>
          ) : (
            <DropZone onDrop={(id) => moveTo(id, "LOST")} className="h-16 border-dashed" />
          )}
        </div>
      </div>
    </div>
  );
}

function Column({
  title,
  count,
  onDrop,
  children,
}: {
  title: string;
  count: number;
  onDrop: (leadId: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="w-64 shrink-0">
      <div className="mb-2 flex items-center justify-between px-1">
        <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
          {title}
        </p>
        <span className="tnum text-xs" style={{ color: "var(--text-subtle)" }}>
          {count}
        </span>
      </div>
      <DropZone onDrop={onDrop} className="min-h-[8rem] space-y-2">
        {children}
      </DropZone>
    </div>
  );
}

function DropZone({
  onDrop,
  className,
  children,
}: {
  onDrop: (leadId: string) => void;
  className?: string;
  children?: ReactNode;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const leadId = e.dataTransfer.getData("text/plain");
        if (leadId) onDrop(leadId);
      }}
      className={cn(
        "rounded-xl border p-2 transition-colors",
        over && "bg-[var(--accent-soft)]",
        className,
      )}
      style={{ borderColor: over ? "var(--accent)" : "var(--border)" }}
    >
      {children}
    </div>
  );
}

function LeadCard({
  lead,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  lead: BoardLead;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const router = useRouter();
  const search = searchLine(lead);

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", lead.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onClick={() => router.push(`/prospectos/${lead.id}`)}
      className={cn(
        "cursor-grab space-y-1.5 rounded-lg border bg-[var(--surface)] p-2.5 text-xs active:cursor-grabbing",
        dragging && "opacity-40",
      )}
      style={{ borderColor: "var(--border)" }}
    >
      <p className="text-[13px] font-medium">{lead.fullName}</p>
      {search ? (
        <p style={{ color: "var(--text-muted)" }}>{search}</p>
      ) : null}
      <div className="flex items-center justify-between pt-1">
        <span
          className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5"
          style={{ background: "var(--surface-2)", color: "var(--text-muted)" }}
          title={lead.assignedToName ?? "Sin asignar"}
        >
          <User size={10} />
          {initials(lead.assignedToName)}
        </span>
        {lead.closerName ? (
          <span
            className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-medium"
            style={{ background: "var(--accent-soft)", color: "var(--accent-text)" }}
            title={`Closer: ${lead.closerName}`}
          >
            Cierre {initials(lead.closerName)}
          </span>
        ) : null}
        <span className="tnum inline-flex items-center gap-1" style={{ color: "var(--text-subtle)" }}>
          <Clock size={10} />
          {lead.staleDays}d
        </span>
      </div>
    </div>
  );
}
