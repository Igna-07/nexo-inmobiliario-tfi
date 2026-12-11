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

import {
  findIntegration,
  type OpenAIConfig,
  type OpenAISecrets,
} from "@/backend/integrations/registry";

/**
 * Adaptador del modelo de lenguaje.
 *
 * Se usa OpenAI porque es la decision del proyecto, pero toda la superficie del
 * proveedor queda encapsulada aca: el bot habla con `chatCompletion`, no con
 * OpenAI. Cambiar de proveedor, o darle a cada inmobiliaria la opcion de elegir
 * el suyo, es reimplementar esta interfaz.
 *
 * CONTROL DE COSTO. El bot corre sobre WhatsApp, donde desde el 1/10/2026 cada
 * mensaje saliente se cobra ademas de los tokens. Por eso:
 *   - modelo chico por defecto (las consultas son "cuanto debo", no analisis);
 *   - tope duro de tokens de salida, porque un WhatsApp largo no se lee;
 *   - el historial viejo va resumido, no completo (ver `Conversation.summary`).
 */

const DEFAULT_MODEL = "gpt-4o-mini";
const DEFAULT_MAX_OUTPUT = 400;
const API_URL = "https://api.openai.com/v1/chat/completions";

export interface ChatMessageInput {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  /** Solo para role="tool". */
  tool_call_id?: string;
  /** Solo para role="assistant" cuando pidio herramientas. */
  tool_calls?: ToolCall[];
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ChatResult {
  ok: boolean;
  /** Texto de la respuesta, si el modelo respondio directamente. */
  content: string | null;
  /** Herramientas que el modelo quiere ejecutar. */
  toolCalls: ToolCall[];
  tokensIn: number;
  tokensOut: number;
  error?: string;
  retryable?: boolean;
}

interface OpenAIResponse {
  choices?: {
    message?: {
      content?: string | null;
      tool_calls?: ToolCall[];
    };
    finish_reason?: string;
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string; type?: string; code?: string };
}

/**
 * Una vuelta de conversacion con el modelo.
 *
 * No hace el bucle de herramientas: eso vive en `bot.ts`, para que el limite de
 * iteraciones y la persistencia de cada turno queden en un solo lugar.
 */
export async function chatCompletion(params: {
  orgId: string;
  messages: ChatMessageInput[];
  tools?: unknown[];
  /** Fuerza una respuesta de texto en vez de otra llamada a herramienta. */
  forceText?: boolean;
}): Promise<ChatResult> {
  const integration = await findIntegration<OpenAIConfig, OpenAISecrets>(
    params.orgId,
    "OPENAI",
  );

  if (!integration) {
    return {
      ok: false,
      content: null,
      toolCalls: [],
      tokensIn: 0,
      tokensOut: 0,
      error:
        "La organizacion no tiene configurada la integracion de OpenAI. " +
        "Cargala en Configuracion > Integraciones.",
      retryable: false,
    };
  }

  const model = integration.config.model ?? DEFAULT_MODEL;
  const maxTokens = integration.config.maxOutputTokens ?? DEFAULT_MAX_OUTPUT;

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${integration.secrets.apiKey}`,
        "Content-Type": "application/json",
        ...(integration.secrets.organization
          ? { "OpenAI-Organization": integration.secrets.organization }
          : {}),
      },
      body: JSON.stringify({
        model,
        messages: params.messages,
        ...(params.tools && !params.forceText
          ? { tools: params.tools, tool_choice: "auto" }
          : {}),
        max_tokens: maxTokens,
        // Temperatura baja: el bot informa saldos y fechas, no escribe poesia.
        // Un valor alto le daria variedad al fraseo a costa de precision.
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    const json = (await response.json()) as OpenAIResponse;

    if (!response.ok) {
      return {
        ok: false,
        content: null,
        toolCalls: [],
        tokensIn: 0,
        tokensOut: 0,
        error: `OpenAI ${response.status}: ${json.error?.message ?? "sin detalle"}`,
        // 429 = limite de tasa, 5xx = problema del proveedor.
        retryable: response.status === 429 || response.status >= 500,
      };
    }

    const message = json.choices?.[0]?.message;

    return {
      ok: true,
      content: message?.content ?? null,
      toolCalls: message?.tool_calls ?? [],
      tokensIn: json.usage?.prompt_tokens ?? 0,
      tokensOut: json.usage?.completion_tokens ?? 0,
    };
  } catch (error) {
    return {
      ok: false,
      content: null,
      toolCalls: [],
      tokensIn: 0,
      tokensOut: 0,
      error: error instanceof Error ? error.message : "Error de red",
      retryable: true,
    };
  }
}

/** Prueba de conexion: pide la lista de modelos. */
export async function testConnection(
  orgId: string,
): Promise<{ ok: boolean; detail: string }> {
  const integration = await findIntegration<OpenAIConfig, OpenAISecrets>(
    orgId,
    "OPENAI",
  );
  if (!integration) {
    return { ok: false, detail: "No hay credenciales cargadas." };
  }

  try {
    const response = await fetch("https://api.openai.com/v1/models", {
      headers: { Authorization: `Bearer ${integration.secrets.apiKey}` },
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const json = (await response.json()) as OpenAIResponse;
      return {
        ok: false,
        detail: `OpenAI ${response.status}: ${json.error?.message ?? "sin detalle"}`,
      };
    }

    return {
      ok: true,
      detail: `Conexion correcta. Modelo configurado: ${integration.config.model ?? DEFAULT_MODEL}`,
    };
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : "Error de conexion",
    };
  }
}

/**
 * Costo aproximado de un turno, en centavos de dolar.
 *
 * Los precios se fijan aca a proposito y con fecha: son un dato externo que
 * cambia, y tenerlo en una constante visible es mejor que esconderlo en un
 * calculo. Sirve para mostrarle a la inmobiliaria cuanto le sale el bot, no
 * para facturar.
 *
 * Referencia de agosto de 2026, USD por millon de tokens.
 */
const PRICING: Record<string, { in: number; out: number }> = {
  "gpt-4o-mini": { in: 0.15, out: 0.6 },
  "gpt-4o": { in: 2.5, out: 10 },
};

export function estimateCostCents(
  model: string,
  tokensIn: number,
  tokensOut: number,
): number {
  const price = PRICING[model] ?? PRICING["gpt-4o-mini"]!;
  const usd =
    (tokensIn / 1_000_000) * price.in + (tokensOut / 1_000_000) * price.out;
  return Math.round(usd * 100 * 100) / 100;
}
