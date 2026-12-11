"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { changeOwnPin, loginWithPin } from "@/backend/auth/auth";
import { clientIp } from "@/backend/auth/rate-limit";

export interface PinLoginState {
  error?: string;
}

/**
 * Ingreso del inquilino con documento y PIN.
 *
 * Los limites de intentos viven en `loginWithPin` y no aca, porque son tres
 * (documento, IP y organizacion) y el tercero recien se puede evaluar cuando
 * se sabe a que inmobiliaria pertenece el documento.
 */
export async function pinLoginAction(
  _prev: PinLoginState,
  formData: FormData,
): Promise<PinLoginState> {
  const document = String(formData.get("document") ?? "");
  const pin = String(formData.get("pin") ?? "");

  if (!document.trim() || !pin.trim()) {
    return { error: "Completa tu documento y tu PIN." };
  }

  const ip = clientIp(await headers());
  const result = await loginWithPin(document, pin, ip);
  if (!result.ok) return { error: result.error };

  // El PIN lo genero la inmobiliaria: se le pide al inquilino que elija el suyo
  // antes de seguir.
  redirect(result.mustChangePin ? "/ingresar/cambiar-pin" : "/portal");
}

export interface ChangePinState {
  error?: string;
  ok?: boolean;
}

/** Cambio de PIN desde el portal. */
export async function changePinAction(
  _prev: ChangePinState,
  formData: FormData,
): Promise<ChangePinState> {
  const currentPin = String(formData.get("currentPin") ?? "");
  const newPin = String(formData.get("newPin") ?? "");
  const repeat = String(formData.get("repeatPin") ?? "");

  if (!currentPin.trim() || !newPin.trim()) {
    return { error: "Completa tu PIN actual y el nuevo." };
  }
  if (newPin.replace(/\D/g, "") !== repeat.replace(/\D/g, "")) {
    return { error: "El PIN nuevo y su repeticion no coinciden." };
  }

  const result = await changeOwnPin(currentPin, newPin);
  if (!result.ok) return { error: result.error };

  redirect("/portal");
}
