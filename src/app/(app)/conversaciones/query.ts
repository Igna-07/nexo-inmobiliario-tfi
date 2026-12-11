import { INBOX_FILTERS, type InboxFilter } from "@/shared/domain/automation-enums";
import type { UserRole } from "@/shared/domain/enums";

/**
 * Filtro por defecto de la bandeja: un vendedor arranca viendo lo suyo, un
 * supervisor arranca viendo todo.
 */
export function defaultFiltro(role: UserRole): InboxFilter {
  return role === "AGENT" ? "mias" : "todas";
}

const FILTER_KEYS = INBOX_FILTERS.map((f) => f.key);

export function parseFiltro(value: unknown, role: UserRole): InboxFilter {
  return typeof value === "string" && (FILTER_KEYS as string[]).includes(value)
    ? (value as InboxFilter)
    : defaultFiltro(role);
}

export function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** Arma un link preservando filtro/agente/busqueda en la query string. */
export function buildHref(
  base: string,
  params: { filtro?: string; agente?: string; q?: string },
): string {
  const sp = new URLSearchParams();
  if (params.filtro) sp.set("filtro", params.filtro);
  if (params.agente) sp.set("agente", params.agente);
  if (params.q) sp.set("q", params.q);
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}
