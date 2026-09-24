import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Politica de contenido (CSP). Lo que el navegador tiene permitido cargar:
 *
 * - Scripts y estilos propios. 'unsafe-inline' porque Next hidrata con scripts
 *   en linea y sin nonce; en desarrollo ademas 'unsafe-eval' para el refresco
 *   en caliente.
 * - Imagenes propias y https (fotos de avisos externas o en Spaces/S3).
 * - Ningun iframe nos puede contener (frame-ancestors): corta el clickjacking.
 * - Los formularios solo envian al propio sitio o a Mercado Pago (el pago del
 *   portal redirige a su checkout).
 *
 * ponytail: CSP con nonce por pedido (sin 'unsafe-inline') requiere un proxy
 * que genere el nonce; es el siguiente paso si se quiere cerrar mas.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self' https://*.mercadopago.com https://*.mercadopago.com.ar https://*.mercadolibre.com",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // HSTS solo en produccion: obliga HTTPS por dos anos, incluidos subdominios.
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  // Build autonomo: `.next/standalone` trae solo lo necesario para correr, sin
  // instalar node_modules en el servidor. Es lo que usa el Dockerfile.
  output: "standalone",
  // Solo desarrollo: poder abrir el panel tambien en 127.0.0.1 (otra sesion,
  // otras cookies) sin que Next bloquee sus recursos de desarrollo.
  allowedDevOrigins: ["127.0.0.1"],
  // No anunciar con que esta hecho el sitio.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
