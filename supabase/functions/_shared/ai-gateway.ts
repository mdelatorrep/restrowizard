/**
 * Pasarela de IA compartida (OpenAI-compatible).
 *
 * Soporta proveedor propio mediante `AI_GATEWAY_URL` + `AI_GATEWAY_API_KEY`
 * (y overrides `AI_MODEL_FAST`, `AI_MODEL_REASONING`, `AI_MODEL_CHEAP`),
 * manteniendo fallback transparente a Lovable AI Gateway (`LOVABLE_API_KEY`)
 * mientras se completa la migración de infraestructura (B-05).
 */

const DEFAULT_GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

export type ModelTier = "fast" | "reasoning" | "cheap";

export type AIGatewayMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export interface AIGatewayOptions {
  messages: AIGatewayMessage[];
  /** "fast" → modelo rápido, "reasoning" → razonamiento, "cheap" → económico */
  tier?: ModelTier;
  /** Override directo del modelo. Si se pasa, ignora `tier`. */
  model?: string;
  maxTokens?: number;
  temperature?: number;
  /** Si es true, fuerza `response_format: { type: "json_object" }`. */
  jsonMode?: boolean;
  maxRetries?: number;
  logPrefix?: string;
}

export interface AIGatewaySuccess {
  ok: true;
  content: string;
  model: string;
  raw: unknown;
}

export interface AIGatewayFailure {
  ok: false;
  status: number;
  error: string;
}

export type AIGatewayResult = AIGatewaySuccess | AIGatewayFailure;

export function pickModel(tier: ModelTier = "fast"): string {
  switch (tier) {
    case "reasoning":
      return Deno.env.get("AI_MODEL_REASONING") || "google/gemini-3.1-pro-preview";
    case "cheap":
      return Deno.env.get("AI_MODEL_CHEAP") || "google/gemini-2.5-flash-lite";
    case "fast":
    default:
      return Deno.env.get("AI_MODEL_FAST") || "google/gemini-3-flash-preview";
  }
}

function getGatewayConfig(): { url: string; apiKey: string; isLovable: boolean } {
  const customUrl = Deno.env.get("AI_GATEWAY_URL")?.trim();
  const customKey = Deno.env.get("AI_GATEWAY_API_KEY")?.trim();
  if (customUrl && customKey) {
    const normalized = customUrl.endsWith("/chat/completions")
      ? customUrl
      : `${customUrl.replace(/\/+$/, "")}/chat/completions`;
    return { url: normalized, apiKey: customKey, isLovable: false };
  }
  const lovableKey = Deno.env.get("LOVABLE_API_KEY")?.trim();
  if (!lovableKey) {
    throw new Error("AI_GATEWAY_API_KEY / LOVABLE_API_KEY is not configured");
  }
  return { url: DEFAULT_GATEWAY_URL, apiKey: lovableKey, isLovable: true };
}

/**
 * Llama a la pasarela de IA con reintentos exponenciales.
 * Devuelve `{ ok: true, content }` o `{ ok: false, status, error }`.
 */
export async function callAIGateway(
  opts: AIGatewayOptions,
): Promise<AIGatewayResult> {
  const { url, apiKey, isLovable } = getGatewayConfig();
  const model = opts.model ?? pickModel(opts.tier ?? "fast");
  const maxRetries = opts.maxRetries ?? 3;
  const log = opts.logPrefix ?? "[ai-gateway]";

  const body: Record<string, unknown> = {
    model,
    messages: opts.messages,
  };
  const usesCompletionTokens = /^openai\/gpt-5/i.test(model);
  if (opts.maxTokens) {
    if (usesCompletionTokens) body.max_completion_tokens = opts.maxTokens;
    else body.max_tokens = opts.maxTokens;
  }
  if (typeof opts.temperature === "number" && !usesCompletionTokens) {
    body.temperature = opts.temperature;
  }
  if (opts.jsonMode) body.response_format = { type: "json_object" };

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
  if (isLovable) {
    headers["Lovable-API-Key"] = apiKey;
    headers["X-Lovable-AIG-SDK"] = "vercel-ai-sdk";
  }

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`${log} → ${model} (attempt ${attempt}/${maxRetries})`);
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });

      if (response.status === 429) {
        if (attempt < maxRetries) {
          const waitMs = Math.pow(2, attempt) * 1000;
          console.warn(`${log} 429 rate-limited, esperando ${waitMs}ms`);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        return {
          ok: false,
          status: 429,
          error:
            "Límite de solicitudes excedido. Por favor espera unos segundos e intenta nuevamente.",
        };
      }

      if (response.status === 402) {
        return {
          ok: false,
          status: 402,
          error:
            "El servicio de IA alcanzó temporalmente su límite de consumo. Intenta nuevamente más tarde o contacta a soporte.",
        };
      }

      if (response.status >= 500 && attempt < maxRetries) {
        const waitMs = Math.pow(2, attempt) * 500;
        console.warn(`${log} ${response.status} server error, retry en ${waitMs}ms`);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }

      if (!response.ok) {
        const txt = await response.text();
        console.error(`${log} error ${response.status}: ${txt}`);
        return {
          ok: false,
          status: response.status,
          error: `Error IA (${response.status})`,
        };
      }

      const data = await response.json();
      const content: string = data.choices?.[0]?.message?.content ?? "";
      return { ok: true, content, model, raw: data };
    } catch (err) {
      console.error(`${log} excepción attempt ${attempt}:`, err);
      if (attempt === maxRetries) {
        return {
          ok: false,
          status: 500,
          error: (err as Error)?.message ?? "Error desconocido",
        };
      }
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }

  return { ok: false, status: 500, error: "Error tras múltiples intentos." };
}

export function gatewayErrorResponse(
  result: AIGatewayFailure,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify({ error: result.error }), {
    status: result.status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function stripJsonFences(raw: string): string {
  if (!raw) return raw;
  return raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
}

export function safeParseJson<T = unknown>(raw: string): T | null {
  try {
    return JSON.parse(stripJsonFences(raw)) as T;
  } catch {
    return null;
  }
}
