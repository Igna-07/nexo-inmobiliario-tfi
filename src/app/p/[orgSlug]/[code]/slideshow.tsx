"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff } from "lucide-react";

/**
 * Fotos de la ficha: pasan solas cada cinco segundos con un fundido y un
 * acercamiento lento; se frenan con el mouse encima y no avanzan solas para
 * quien pide menos movimiento.
 */
export function Slideshow({ photos, title }: { photos: string[]; title: string }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (photos.length < 2 || paused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % photos.length), 5000);
    return () => clearInterval(timer);
  }, [photos.length, paused]);

  if (photos.length === 0) {
    return (
      <div className="flex aspect-[16/10] items-center justify-center rounded-[28px]" style={{ background: "var(--rp-sand)", color: "var(--rp-muted)" }}>
        <ImageOff size={32} />
      </div>
    );
  }

  const go = (delta: number) => setIndex((i) => (i + delta + photos.length) % photos.length);

  return (
    <div
      className="relative aspect-[16/10] overflow-hidden rounded-[28px]"
      style={{ background: "var(--rp-sand)" }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {photos.map((url, i) => (
        <div key={url + i} className={`rp-slide ${i === index ? "on" : ""}`} aria-hidden={i !== index}>
          {/* eslint-disable-next-line @next/next/no-img-element -- fotos externas o subidas */}
          <img src={url} alt={`Foto ${i + 1} de ${title}`} />
        </div>
      ))}

      {photos.length > 1 ? (
        <>
          <button
            type="button"
            onClick={() => go(-1)}
            className="rp-focus absolute top-1/2 left-3 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-[var(--rp-ink)]"
            aria-label="Foto anterior"
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            className="rp-focus absolute top-1/2 right-3 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-[var(--rp-ink)]"
            aria-label="Foto siguiente"
          >
            <ChevronRight size={20} />
          </button>
          <div className="absolute inset-x-0 bottom-4 flex justify-center gap-2">
            {photos.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setIndex(i)}
                className="rp-focus h-2 rounded-full transition-all"
                style={{ width: i === index ? 28 : 8, background: i === index ? "#fff" : "rgb(255 255 255 / .55)" }}
                aria-label={`Ver foto ${i + 1}`}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
