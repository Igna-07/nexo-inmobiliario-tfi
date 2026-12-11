"use server";

import { redirect } from "next/navigation";
import { completeTotpLogin, homeFor } from "@/backend/auth/auth";

export interface VerifyState {
  error?: string;
}

/** Segundo paso del login: el codigo de la app de autenticacion. */
export async function verifyTotpAction(_prev: VerifyState, formData: FormData): Promise<VerifyState> {
  const code = String(formData.get("code") ?? "");
  const result = await completeTotpLogin(code);
  if (!result.ok || !result.session) return { error: result.error };
  redirect(homeFor(result.session.role));
}
