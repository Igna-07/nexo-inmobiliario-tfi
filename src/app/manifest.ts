import type { MetadataRoute } from "next";

/**
 * Renta como app instalable (ROADMAP 8.3): en el celular se agrega a la
 * pantalla de inicio y abre sin barra del navegador. La raiz manda a cada uno
 * a lo suyo (panel, portal o login).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Renta",
    short_name: "Renta",
    description: "CRM inmobiliario: ventas, alquileres, consorcios y portal de inquilinos y propietarios.",
    start_url: "/",
    display: "standalone",
    background_color: "#F3F0E8",
    theme_color: "#1F4D3A",
    lang: "es-AR",
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
