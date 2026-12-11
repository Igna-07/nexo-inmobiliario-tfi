const API = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000";

/** Ingreso con documento + PIN. Si sale bien, el cuerpo trae el token. */
export function login(document: string, pin: string): Promise<Response> {
  return fetch(`${API}/api/movil/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ document, pin }),
  });
}

/** Contrato, saldo, cuotas, pagos y reclamos del inquilino. */
export function fetchResumen(token: string): Promise<Response> {
  return fetch(`${API}/api/movil/resumen`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}
