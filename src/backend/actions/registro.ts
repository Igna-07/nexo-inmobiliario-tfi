"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientIp, hit, retryMessage } from "@/backend/auth/rate-limit";
import { createSession } from "@/backend/auth/auth";
import { hashPassword } from "@/backend/auth/password";
import {
  OnboardingError,
  availableSlug,
  createOrganization,
  signupCodeMatches,
  signupOpen,
  slugify,
} from "@/backend/services/organization/onboarding";

export interface SignupState {
  error?: string;
  values?: Record<string, string>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Alta autogestionada de una inmobiliaria (ROADMAP 8.2): crea la cuenta, el
 * administrador y la sesion, y lo deja en el tablero.
 */
export async function signupAction(_prev: SignupState, formData: FormData): Promise<SignupState> {
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  const values = { orgName: get("orgName"), adminName: get("adminName"), email: get("email").toLowerCase() };
  const password = String(formData.get("password") ?? "");

  if (!signupOpen()) return { error: "El alta de cuentas nuevas esta cerrada." };
  // Cinco intentos por hora por IP: frena el adivinar codigos de invitacion.
  const limit = await hit(`signup:ip:${clientIp(await headers())}`, 5, 3600);
  if (!limit.allowed) return { error: retryMessage(limit.retryAfterSeconds), values };
  if (!signupCodeMatches(get("code"))) {
    // Un poco de espera ante un codigo incorrecto: probar codigos a mano no
    // cuesta nada, a escala si.
    await new Promise((r) => setTimeout(r, 800));
    return { error: "El codigo de invitacion no es valido.", values };
  }
  if (values.orgName.length < 3) return { error: "Cargá el nombre de la inmobiliaria.", values };
  if (values.adminName.length < 3) return { error: "Cargá tu nombre.", values };
  if (!EMAIL_RE.test(values.email)) return { error: "El email no es valido.", values };
  if (password.length < 10) return { error: "La contrasena tiene que tener al menos 10 caracteres.", values };

  let session;
  try {
    const { org, user } = await createOrganization({
      name: values.orgName,
      slug: await availableSlug(slugify(values.orgName)),
      adminEmail: values.email,
      adminName: values.adminName,
      passwordHash: await hashPassword(password),
    });
    session = {
      userId: user.id,
      orgId: org.id,
      role: "ADMIN" as const,
      email: user.email,
      fullName: user.fullName,
      contactId: null,
    };
  } catch (error) {
    return {
      error: error instanceof OnboardingError ? error.message : "No se pudo crear la cuenta.",
      values,
    };
  }

  await createSession(session);
  redirect("/tablero");
}
