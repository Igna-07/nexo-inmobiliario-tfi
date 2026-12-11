"use client";

import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Input, Select } from "@/frontend/components/ui";
import { buildHref } from "./query";

/**
 * Busqueda y selector de vendedor de la bandeja.
 *
 * Cliente porque necesitan reaccionar a onChange/onSubmit; el resto de la
 * lista (chips de filtro, items) son links comunes y no lo necesitan.
 */
export function FilterBar({
  basePath,
  filtro,
  agente,
  q,
  teamUsers,
}: {
  basePath: string;
  filtro: string;
  agente?: string;
  q?: string;
  teamUsers: { id: string; fullName: string }[];
}) {
  const router = useRouter();

  function go(next: { agente?: string; q?: string }) {
    router.push(buildHref(basePath, { filtro, agente, q, ...next }));
  }

  return (
    <div className="space-y-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const value = String(new FormData(e.currentTarget).get("q") ?? "").trim();
          go({ q: value || undefined });
        }}
        className="relative"
      >
        <Search
          size={14}
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2"
          style={{ color: "var(--text-subtle)" }}
        />
        <Input name="q" defaultValue={q ?? ""} placeholder="Buscar..." className="pl-8" />
      </form>

      {teamUsers.length > 0 ? (
        <Select
          aria-label="Vendedor"
          defaultValue={agente ?? ""}
          onChange={(e) => go({ agente: e.target.value || undefined })}
        >
          <option value="">Vendedor: todos</option>
          {teamUsers.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName}
            </option>
          ))}
        </Select>
      ) : null}
    </div>
  );
}
