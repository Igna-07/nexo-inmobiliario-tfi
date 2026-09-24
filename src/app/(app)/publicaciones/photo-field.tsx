"use client";

import { useRef, useState } from "react";
import { ImagePlus, Star, X } from "lucide-react";

/**
 * Fotos de la publicacion: se suben de a varias (en el celular abre la camara
 * o la galeria), se ven como miniaturas, se quitan y se elige la portada. La
 * primera es la portada: es la que muestran el catalogo publico y los portales.
 *
 * El valor viaja al servidor en un campo oculto `photoUrls`, una URL por linea,
 * igual que antes: la accion lo valida como siempre.
 */
export function PhotoField({ initial }: { initial: string }) {
  const [urls, setUrls] = useState(() =>
    initial.split("\n").map((l) => l.trim()).filter(Boolean),
  );
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    setUploading((n) => n + files.length);

    // Una por una y en orden: el orden en que se eligen es el de la galeria.
    for (const file of Array.from(files)) {
      const body = new FormData();
      body.append("file", file);
      try {
        const res = await fetch("/api/uploads", { method: "POST", body });
        const data = (await res.json()) as { url?: string; error?: string };
        if (data.url) setUrls((prev) => [...prev, data.url!]);
        else setError(data.error ?? "No se pudo subir una foto.");
      } catch {
        setError("Se corto la conexion al subir una foto.");
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (input.current) input.current.value = "";
  }

  const remove = (i: number) => setUrls((prev) => prev.filter((_, k) => k !== i));
  const makeCover = (i: number) =>
    setUrls((prev) => [prev[i]!, ...prev.filter((_, k) => k !== i)]);

  return (
    <div className="space-y-3">
      <input type="hidden" name="photoUrls" value={urls.join("\n")} />

      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {urls.map((url, i) => (
          <figure
            key={url}
            className="rise group relative aspect-[4/3] overflow-hidden rounded-xl border"
            style={{ borderColor: i === 0 ? "var(--accent)" : "var(--border)" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- fotos subidas o externas */}
            <img src={url} alt={`Foto ${i + 1}`} className="size-full object-cover" />
            {i === 0 ? (
              <figcaption
                className="caps absolute top-2 left-2 rounded-full px-2 py-0.5 text-[9px]"
                style={{ background: "var(--accent)", color: "#f3f0e8" }}
              >
                Portada
              </figcaption>
            ) : null}
            <div className="absolute top-1.5 right-1.5 flex gap-1">
              {i !== 0 ? (
                <button
                  type="button"
                  onClick={() => makeCover(i)}
                  className="grid size-8 place-items-center rounded-lg bg-black/55 text-white"
                  aria-label={`Usar la foto ${i + 1} como portada`}
                  title="Usar como portada"
                >
                  <Star size={14} />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => remove(i)}
                className="grid size-8 place-items-center rounded-lg bg-black/55 text-white"
                aria-label={`Quitar la foto ${i + 1}`}
                title="Quitar"
              >
                <X size={14} />
              </button>
            </div>
          </figure>
        ))}

        <label
          className="lift flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed text-xs font-medium"
          style={{ borderColor: "var(--border-strong)", color: "var(--text-muted)" }}
        >
          <ImagePlus size={20} />
          {uploading > 0 ? `Subiendo ${uploading}...` : "Agregar fotos"}
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            onChange={(e) => void upload(e.target.files)}
          />
        </label>
      </div>

      {error ? (
        <p className="text-xs" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      ) : (
        <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
          JPG, PNG o WebP, hasta 8 MB cada una. La primera es la portada.
        </p>
      )}
    </div>
  );
}
