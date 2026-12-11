/**
 * NOTA sobre `server-only`: este modulo NO lo importa a proposito.
 *
 * `server-only` sirve para que un componente de cliente no pueda importar
 * codigo de servidor, pero tambien rompe los scripts de linea de comandos
 * (la corrida diaria, el seed), que son servidor igual. Ver la nota 15 de
 * docs/PROGRESS.md: es el mismo motivo por el que `hashPassword` no vive en
 * `auth.ts`.
 *
 * La proteccion real la da que este archivo usa modulos nativos de Node y
 * variables de entorno: si alguien lo importara desde un componente de
 * cliente, el build de Next falla al intentar empaquetar `node:crypto` para
 * el navegador. Falla en el build, que es donde tiene que fallar.
 */

import { db } from "@/backend/database/db";
import { decryptSecrets, encryptSecrets } from "@/backend/auth/crypto";
import type { IntegrationProvider } from "@/shared/domain/automation-enums";

/**
 * Acceso a las credenciales de terceros de una organizacion.
 *
 * Toda lectura de credenciales pasa por aca. Es el unico lugar del sistema que
 * descifra secretos, lo que hace trivial auditarlo: si un dia hay que registrar
 * cada acceso a una credencial, se agrega en una sola funcion.
 */

// --- Formas tipadas de cada integracion ------------------------------------

export interface WhatsAppConfig {
  /** ID del numero de telefono en Meta (no el numero en si). */
  phoneNumberId: string;
  /** ID de la cuenta de WhatsApp Business. */
  businessAccountId: string;
  /** Numero visible, solo para mostrarlo en pantalla. */
  displayPhone?: string;
  /** Version de la Graph API. Se fija para que un cambio de Meta no rompa todo. */
  apiVersion?: string;
}

export interface WhatsAppSecrets {
  /** Token permanente del usuario de sistema de Meta. */
  accessToken: string;
  /** Token de verificacion del webhook, que elegimos nosotros. */
  verifyToken: string;
  /** Secreto de la app, para validar la firma de los webhooks. */
  appSecret?: string;
}

export interface OpenAIConfig {
  /** Modelo a usar para el bot. */
  model?: string;
  /** Tope de tokens de salida por respuesta, para acotar el costo. */
  maxOutputTokens?: number;
}

export interface OpenAISecrets {
  apiKey: string;
  /** Organizacion de OpenAI, si el cliente factura por proyecto. */
  organization?: string;
}

export interface MercadoPagoConfig {
  publicKey?: string;
  /** Si se usan suscripciones (debito automatico) ademas de links de pago. */
  useSubscriptions?: boolean;
}

export interface MercadoPagoSecrets {
  accessToken: string;
  /** Secreto para validar la firma de los webhooks de pago. */
  webhookSecret?: string;
}

export interface ArcaConfig {
  cuit: string;
  /** Punto de venta habilitado para comprobantes electronicos. */
  salesPoint: number;
  /** true mientras se prueba contra el ambiente de homologacion. */
  homologation: boolean;
}

export interface ArcaSecrets {
  /** Certificado X.509 en PEM. */
  certificatePem: string;
  /** Clave privada en PEM. */
  privateKeyPem: string;
}

export interface EmailConfig {
  /** Remitente. Su dominio tiene que estar verificado en Resend. */
  fromAddress: string;
  /** Nombre visible del remitente; por defecto, el de la inmobiliaria. */
  fromName?: string;
  /** A donde van las respuestas, si no es el remitente. */
  replyTo?: string;
}

export interface EmailSecrets {
  /** API key de Resend (re_...). Alcanza con permiso de solo envio. */
  apiKey: string;
}

// --- Lectura ---------------------------------------------------------------

export interface LoadedIntegration<C, S> {
  id: string;
  isActive: boolean;
  config: C;
  secrets: S;
}

export class IntegrationMissingError extends Error {
  constructor(readonly provider: IntegrationProvider) {
    super(
      `La organizacion no tiene configurada la integracion de ${provider}. ` +
        "Cargala en Configuracion > Integraciones.",
    );
    this.name = "IntegrationMissingError";
  }
}

/**
 * Devuelve una integracion activa con sus credenciales descifradas.
 * Lanza si no existe o esta desactivada: quien la pide la necesita para operar.
 */
export async function requireIntegration<C, S>(
  orgId: string,
  provider: IntegrationProvider,
): Promise<LoadedIntegration<C, S>> {
  const row = await db.integration.findFirst({
    where: { orgId, provider, isActive: true },
    orderBy: { updatedAt: "desc" },
  });

  if (!row) throw new IntegrationMissingError(provider);

  const secrets = decryptSecrets<S>(row.secretsEncrypted);
  if (!secrets) {
    throw new Error(
      `La integracion de ${provider} esta activa pero no tiene credenciales cargadas.`,
    );
  }

  return {
    id: row.id,
    isActive: row.isActive,
    config: (row.config ? JSON.parse(row.config) : {}) as C,
    secrets,
  };
}

/** Igual que `requireIntegration` pero devuelve null en vez de lanzar. */
export async function findIntegration<C, S>(
  orgId: string,
  provider: IntegrationProvider,
): Promise<LoadedIntegration<C, S> | null> {
  try {
    return await requireIntegration<C, S>(orgId, provider);
  } catch {
    return null;
  }
}

/** Estado de todas las integraciones, para la pantalla de configuracion. */
export async function listIntegrations(orgId: string) {
  const rows = await db.integration.findMany({
    where: { orgId },
    orderBy: { provider: "asc" },
    select: {
      id: true,
      provider: true,
      label: true,
      isActive: true,
      config: true,
      lastCheckAt: true,
      lastCheckOk: true,
      lastCheckError: true,
      updatedAt: true,
      // secretsEncrypted queda deliberadamente afuera: esta consulta alimenta
      // una pantalla y los secretos no tienen por que salir de la base.
    },
  });

  return rows.map((r) => ({
    ...r,
    provider: r.provider as IntegrationProvider,
    config: (r.config ? JSON.parse(r.config) : {}) as Record<string, unknown>,
  }));
}

// --- Escritura -------------------------------------------------------------

/**
 * Guarda o actualiza una integracion.
 *
 * Si `secrets` viene vacio en una actualizacion, se conservan los existentes:
 * asi la pantalla puede permitir editar el punto de venta de ARCA sin obligar a
 * volver a pegar el certificado entero.
 */
export async function saveIntegration(params: {
  orgId: string;
  provider: IntegrationProvider;
  label?: string | null;
  isActive?: boolean;
  config?: Record<string, unknown>;
  secrets?: Record<string, unknown> | null;
}): Promise<string> {
  const { orgId, provider, label = null } = params;

  const existing = await db.integration.findFirst({
    where: { orgId, provider, label },
    select: { id: true, secretsEncrypted: true },
  });

  const secretsEncrypted =
    params.secrets && Object.keys(params.secrets).length > 0
      ? encryptSecrets(params.secrets)
      : (existing?.secretsEncrypted ?? null);

  const data = {
    isActive: params.isActive ?? false,
    config: params.config ? JSON.stringify(params.config) : null,
    secretsEncrypted,
    // Al cambiar las credenciales, la verificacion anterior deja de valer.
    lastCheckAt: null,
    lastCheckOk: null,
    lastCheckError: null,
  };

  if (existing) {
    await db.integration.update({ where: { id: existing.id }, data });
    return existing.id;
  }

  const created = await db.integration.create({
    data: { orgId, provider, label, ...data },
    select: { id: true },
  });
  return created.id;
}

/** Deja constancia del resultado de una prueba de conexion. */
export async function recordCheck(
  integrationId: string,
  ok: boolean,
  error?: string,
): Promise<void> {
  await db.integration.update({
    where: { id: integrationId },
    data: {
      lastCheckAt: new Date(),
      lastCheckOk: ok,
      lastCheckError: ok ? null : (error ?? "Error desconocido"),
    },
  });
}
