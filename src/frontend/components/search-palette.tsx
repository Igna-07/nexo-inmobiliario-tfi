"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import type { SearchHit } from "@/backend/services/system/search";

/** Evento con el que cualquier boton abre la busqueda (la barra lateral lo usa). */
export const OPEN_SEARCH_EVENT = "renta:buscar";

/**
 * Busqueda global: Ctrl+K (o Cmd+K) desde cualquier pantalla del panel.
 * Flechas para moverse, Enter para ir, Esc para cerrar.
 */
export function SearchPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  // Espera 200 ms desde la ultima tecla, y descarta respuestas viejas.
  useEffect(() => {
    if (q.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        const data = (await res.json()) as { hits?: SearchHit[] };
        setHits(data.hits ?? []);
        setActive(0);
      } catch {
        // Abortada por una tecla nueva: no hay nada que hacer.
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  if (!open) return null;

  const shown = q.trim().length < 2 ? [] : hits;
  const close = () => {
    setOpen(false);
    setQ("");
    setHits([]);
  };
  const go = (hit: SearchHit | undefined) => {
    if (!hit) return;
    close();
    router.push(hit.href);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
      role="dialog"
      aria-modal="true"
      aria-label="Buscar"
    >
      <div
        className="rise w-full max-w-xl overflow-hidden rounded-2xl border shadow-2xl"
        style={{ background: "var(--surface)", borderColor: "var(--border-strong)" }}
      >
        <div className="flex items-center gap-3 border-b px-4" style={{ borderColor: "var(--border)" }}>
          <Search size={16} style={{ color: "var(--text-subtle)" }} />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, shown.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") go(shown[active]);
            }}
            placeholder="Buscar contacto, contrato, direccion, DNI, telefono..."
            className="h-12 w-full bg-transparent text-sm outline-none"
            aria-label="Buscar"
          />
          <kbd className="rounded border px-1.5 text-[10px]" style={{ borderColor: "var(--border-strong)", color: "var(--text-subtle)" }}>
            Esc
          </kbd>
        </div>

        <ul className="max-h-[50vh] overflow-y-auto py-1" role="listbox">
          {shown.map((h, i) => (
            <li key={`${h.kind}-${h.href}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => go(h)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left"
                style={{ background: i === active ? "var(--surface-2)" : undefined }}
              >
                <span
                  className="caps w-20 shrink-0 text-[9px]"
                  style={{ color: "var(--text-subtle)" }}
                >
                  {h.kind}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium">{h.title}</span>
                  {h.detail ? (
                    <span className="block truncate text-xs" style={{ color: "var(--text-muted)" }}>
                      {h.detail}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
          {q.trim().length >= 2 && !loading && shown.length === 0 ? (
            <li className="px-4 py-6 text-center text-sm" style={{ color: "var(--text-muted)" }}>
              Sin resultados para &quot;{q}&quot;.
            </li>
          ) : null}
          {q.trim().length < 2 ? (
            <li className="px-4 py-6 text-center text-xs" style={{ color: "var(--text-subtle)" }}>
              Escribi al menos dos letras. Ctrl+K la abre desde cualquier pantalla.
            </li>
          ) : null}
        </ul>
      </div>
    </div>
  );
}
