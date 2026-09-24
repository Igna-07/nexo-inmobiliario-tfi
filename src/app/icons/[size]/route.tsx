import { ImageResponse } from "next/og";

/**
 * Iconos de la app instalable. Se dibujan en el servidor (una "r" sobre el
 * verde de la marca) para no mantener PNGs sueltos. Fondo a sangre: sirve
 * tambien como icono "maskable", que Android recorta en circulo.
 */
const SIZES = new Set([180, 192, 512]);

export async function GET(_request: Request, ctx: RouteContext<"/icons/[size]">) {
  const size = Number((await ctx.params).size);
  if (!SIZES.has(size)) return new Response("No encontrado.", { status: 404 });

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#1F4D3A",
          color: "#F3F0E8",
          fontSize: size * 0.62,
          fontWeight: 700,
          letterSpacing: -size * 0.02,
          paddingBottom: size * 0.08,
        }}
      >
        r
      </div>
    ),
    {
      width: size,
      height: size,
      headers: { "Cache-Control": "public, max-age=604800, immutable" },
    },
  );
}
