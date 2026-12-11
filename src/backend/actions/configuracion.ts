"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/auth";
import {
  recordCheck,
  saveIntegration,
} from "@/backend/integrations/registry";
import { testConnection as testWhatsApp } from "@/backend/integrations/whatsapp";
import { testConnection as testOpenAI } from "@/backend/integrations/llm";
import { isEmailAddress, testConnection as testEmail } from "@/backend/integrations/email";
import {
  INTEGRATION_PROVIDERS,
  type IntegrationProvider,
} from "@/shared/domain/automation-enums";
import { db } from "@/backend/database/db";

/**
 * Acciones de configuracion.
 *
 * Se exige rol ADMIN, no solo staff: quien carga la credencial de WhatsApp o la
 * clave de OpenAI puede generar gasto real y hablar en nombre de la
 * inmobiliaria. Un agente que gestiona contratos no necesita ese poder.
 */

export interface ConfigState {
  ok?: boolean;
  error?: string;
  message?: string;
}

function readString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Guarda las credenciales de una integracion.
 *
 * Los campos de secreto que llegan vacios NO borran lo guardado: la pantalla
 * muestra los secretos enmascarados y solo se reemplazan si el usuario escribe
 * algo. Asi se puede corregir el punto de venta de ARCA sin volver a pegar el
 * certificado entero.
 */
export async function saveIntegrationAction(
  _prev: ConfigState,
  formData: FormData,
): Promise<ConfigState> {
  const session = await requireRole("ADMIN");

  const provider = readString(formData, "provider") as IntegrationProvider;
  if (!(INTEGRATION_PROVIDERS as readonly string[]).includes(provider)) {
    return { error: "Proveedor invalido." };
  }

  const isActive = formData.get("isActive") === "on";

  let config: Record<string, unknown> = {};
  const secrets: Record<string, unknown> = {};

  switch (provider) {
    case "WHATSAPP": {
      const phoneNumberId = readString(formData, "phoneNumberId");
      const businessAccountId = readString(formData, "businessAccountId");
      const accessToken = readString(formData, "accessToken");
      const verifyToken = readString(formData, "verifyToken");
      const appSecret = readString(formData, "appSecret");

      if (!phoneNumberId) {
        return { error: "Falta el ID del numero de telefono de Meta." };
      }
      if (isActive && (!accessToken || !appSecret) && !(await hasSecret(session.orgId, provider))) {
        return {
          error:
            "Para activar WhatsApp hacen falta el token de acceso y el secreto de la app (sin el secreto no se puede verificar que los mensajes vengan de Meta).",
        };
      }

      config = {
        phoneNumberId,
        businessAccountId,
        displayPhone: readString(formData, "displayPhone") || undefined,
        apiVersion: readString(formData, "apiVersion") || undefined,
      };
      if (accessToken) secrets.accessToken = accessToken;
      if (verifyToken) secrets.verifyToken = verifyToken;
      if (appSecret) secrets.appSecret = appSecret;
      break;
    }

    case "OPENAI": {
      const apiKey = readString(formData, "apiKey");
      if (isActive && !apiKey) {
        const existing = await hasSecret(session.orgId, provider);
        if (!existing) {
          return { error: "Para activar la integracion hace falta la API key." };
        }
      }

      config = {
        model: readString(formData, "model") || "gpt-4o-mini",
        maxOutputTokens: Number(readString(formData, "maxOutputTokens")) || 400,
      };
      if (apiKey) secrets.apiKey = apiKey;
      const organization = readString(formData, "organization");
      if (organization) secrets.organization = organization;
      break;
    }

    case "MERCADOPAGO": {
      const accessToken = readString(formData, "accessToken");
      config = {
        publicKey: readString(formData, "publicKey") || undefined,
        useSubscriptions: formData.get("useSubscriptions") === "on",
      };
      if (accessToken) secrets.accessToken = accessToken;
      const webhookSecret = readString(formData, "webhookSecret");
      if (webhookSecret) secrets.webhookSecret = webhookSecret;
      break;
    }

    case "ARCA": {
      const cuit = readString(formData, "cuit");
      if (!cuit) return { error: "Falta el CUIT." };

      config = {
        cuit,
        salesPoint: Number(readString(formData, "salesPoint")) || 1,
        homologation: formData.get("homologation") === "on",
      };
      const certificatePem = readString(formData, "certificatePem");
      const privateKeyPem = readString(formData, "privateKeyPem");
      if (certificatePem) secrets.certificatePem = certificatePem;
      if (privateKeyPem) secrets.privateKeyPem = privateKeyPem;
      break;
    }

    case "EMAIL": {
      const apiKey = readString(formData, "apiKey");
      const fromAddress = readString(formData, "fromAddress").toLowerCase();
      const replyTo = readString(formData, "replyTo").toLowerCase();
      if (!isEmailAddress(fromAddress)) {
        return { error: "El remitente tiene que ser un email, por ejemplo avisos@tuinmobiliaria.com.ar." };
      }
      if (replyTo && !isEmailAddress(replyTo)) {
        return { error: "El email para respuestas no es valido." };
      }
      if (isActive && !apiKey && !(await hasSecret(session.orgId, provider))) {
        return { error: "Para activar la integracion hace falta la API key de Resend." };
      }
      config = {
        fromAddress,
        fromName: readString(formData, "fromName") || undefined,
        replyTo: replyTo || undefined,
      };
      if (apiKey) secrets.apiKey = apiKey;
      break;
    }

    default:
      return { error: `La integracion de ${provider} todavia no se puede configurar.` };
  }

  try {
    await saveIntegration({
      orgId: session.orgId,
      provider,
      isActive,
      config,
      secrets: Object.keys(secrets).length > 0 ? secrets : null,
    });

    revalidatePath("/configuracion");
    return {
      ok: true,
      message: isActive
        ? "Guardado y activado. Proba la conexion para confirmar que funciona."
        : "Guardado. Activalo cuando quieras empezar a usarlo.",
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "No se pudo guardar.",
    };
  }
}

async function hasSecret(
  orgId: string,
  provider: IntegrationProvider,
): Promise<boolean> {
  const row = await db.integration.findFirst({
    where: { orgId, provider },
    select: { secretsEncrypted: true },
  });
  return Boolean(row?.secretsEncrypted);
}

/**
 * Prueba la conexion contra el proveedor real.
 *
 * Guardar una credencial y descubrir tres semanas despues que estaba mal es el
 * peor escenario: los avisos no salieron y nadie se entero. La prueba llama al
 * proveedor de verdad y deja constancia del resultado.
 */
export async function testIntegrationAction(
  _prev: ConfigState,
  formData: FormData,
): Promise<ConfigState> {
  const session = await requireRole("ADMIN");

  const provider = readString(formData, "provider") as IntegrationProvider;
  const integrationId = readString(formData, "integrationId");

  let result: { ok: boolean; detail: string };

  switch (provider) {
    case "WHATSAPP":
      result = await testWhatsApp(session.orgId);
      break;
    case "OPENAI":
      result = await testOpenAI(session.orgId);
      break;
    case "EMAIL":
      result = await testEmail(session.orgId, session.email);
      break;
    default:
      return {
        error: `Todavia no hay prueba de conexion para ${provider}.`,
      };
  }

  if (integrationId) {
    await recordCheck(integrationId, result.ok, result.detail);
  }

  revalidatePath("/configuracion");

  return result.ok
    ? { ok: true, message: result.detail }
    : { error: result.detail };
}

/** Guarda los valores por defecto de la organizacion. */
export async function saveOrgDefaultsAction(
  _prev: ConfigState,
  formData: FormData,
): Promise<ConfigState> {
  const session = await requireRole("ADMIN");

  const commission = Number(readString(formData, "defaultCommissionRate").replace(",", "."));
  const punitive = Number(readString(formData, "defaultPunitiveRate").replace(",", "."));
  const grace = Number(readString(formData, "defaultGraceDays"));
  const dueDay = Number(readString(formData, "defaultDueDay"));
  const captorShare = Number(readString(formData, "defaultCaptorSharePct").replace(",", "."));
  const closerShare = Number(readString(formData, "defaultCloserSharePct").replace(",", "."));

  if (!Number.isFinite(commission) || commission < 0 || commission > 50) {
    return { error: "Los honorarios tienen que estar entre 0 y 50%." };
  }
  if (!Number.isFinite(punitive) || punitive < 0 || punitive > 10) {
    return { error: "El punitorio diario tiene que estar entre 0 y 10%." };
  }
  if (!Number.isInteger(grace) || grace < 0 || grace > 60) {
    return { error: "Los dias de gracia tienen que estar entre 0 y 60." };
  }
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
    return { error: "El dia de vencimiento va de 1 a 31." };
  }
  if (!Number.isFinite(captorShare) || captorShare < 0 || captorShare > 100) {
    return { error: "La comision del captador tiene que estar entre 0 y 100%." };
  }
  if (!Number.isFinite(closerShare) || closerShare < 0 || closerShare > 100) {
    return { error: "La comision del closer tiene que estar entre 0 y 100%." };
  }
  if (captorShare + closerShare > 100) {
    return { error: "Captador y closer juntos no pueden superar el 100% de los honorarios." };
  }

  await db.organization.update({
    where: { id: session.orgId },
    data: {
      name: readString(formData, "name") || undefined,
      taxId: readString(formData, "taxId") || null,
      rpaNumber: readString(formData, "rpaNumber") || null,
      email: readString(formData, "email") || null,
      phone: readString(formData, "phone") || null,
      addressLine: readString(formData, "addressLine") || null,
      city: readString(formData, "city") || null,
      province: readString(formData, "province") || null,
      defaultCommissionRate: commission / 100,
      defaultPunitiveRate: punitive / 100,
      defaultGraceDays: grace,
      defaultDueDay: dueDay,
      defaultCaptorSharePct: captorShare / 100,
      defaultCloserSharePct: closerShare / 100,
    },
  });

  revalidatePath("/configuracion");
  revalidatePath("/tablero");

  return { ok: true, message: "Datos de la inmobiliaria actualizados." };
}
