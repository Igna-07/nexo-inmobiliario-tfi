"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Mantiene la bandeja al dia sin que nadie tenga que recargar.
 *
 * Sondea la huella de la bandeja cada 3 s mientras la pestaña esta visible y
 * pide un `router.refresh()` cuando cambia. Ademas refresca cada 60 s de
 * todas formas, para que "Espera hace X min" no se quede clavado aunque no
 * haya mensajes nuevos.
 *
 * ponytail: sondeo corto en vez de WebSocket/SSE. Con esto alcanza para un
 * equipo chico; si el trafico crece, pasar a lo que ya se documenta en
 * `inboxVersion` (LISTEN/NOTIFY de Postgres).
 */
export function LiveRefresh() {
  const router = useRouter();
  const lastVersion = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/conversaciones/version", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const { v } = (await res.json()) as { v: string };
        if (cancelled) return;
        if (lastVersion.current !== null && v !== lastVersion.current) {
          router.refresh();
        }
        lastVersion.current = v;
      } catch {
        // Sin conexion momentanea: se reintenta en el proximo tick.
      }
    }

    void poll();
    const shortTick = setInterval(poll, 3_000);
    const longTick = setInterval(() => router.refresh(), 60_000);

    return () => {
      cancelled = true;
      clearInterval(shortTick);
      clearInterval(longTick);
    };
  }, [router]);

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: "var(--ok)" }}>
      <span className="relative flex size-2">
        <span
          className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
          style={{ background: "var(--ok)" }}
        />
        <span className="relative inline-flex size-2 rounded-full" style={{ background: "var(--ok)" }} />
      </span>
      En vivo
    </span>
  );
}
