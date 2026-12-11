"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { login } from "@/backend/auth/auth";
import { clientIp, hit, retryMessage } from "@/backend/auth/rate-limit";

export interface LoginState {
  error?: string;
}

/**
 * Server Action del login.
 *
 * Las credenciales nunca salen del servidor: el formulario postea directo a
 * esta funcion y el navegador solo recibe la cookie de sesion ya firmada.
 */
export async function loginAction(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Completa el email y la contrasena." };
  }

  // Fuerza bruta: 10 intentos cada 15 minutos por cuenta y 30 por IP.
  const ip = clientIp(await headers());
  const [byEmail, byIp] = await Promise.all([
    hit(`login:email:${email.trim().toLowerCase()}`, 10, 900),
    hit(`login:ip:${ip}`, 30, 900),
  ]);
  if (!byEmail.allowed || !byIp.allowed) {
    return { error: retryMessage(Math.max(byEmail.retryAfterSeconds, byIp.retryAfterSeconds)) };
  }

  const result = await login(email, password);
  if (!result.ok) return { error: result.error };
  // Contrasena correcta, pero falta el codigo de la verificacion en dos pasos.
  if (result.needsTotp) redirect("/login/verificar");

  // Cada rol a su destino: un inquilino no tiene nada que hacer en el panel
  // interno, y mandarlo ahi para que rebote es una pantalla en blanco de mas.
  const role = result.session?.role;
  redirect(role === "TENANT" || role === "LANDLORD" ? "/portal" : "/tablero");
}
