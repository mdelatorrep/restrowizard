import { createOpenAICompatible } from "npm:@ai-sdk/openai-compatible";

export const createAiGatewayProvider = (apiKey?: string) => {
  const customUrl = Deno.env.get("AI_GATEWAY_URL")?.trim();
  const customKey = Deno.env.get("AI_GATEWAY_API_KEY")?.trim();

  if (customUrl && (customKey || apiKey)) {
    const key = customKey || apiKey!;
    return createOpenAICompatible({
      name: "restrowizard-ai",
      baseURL: customUrl.replace(/\/chat\/completions$/, "").replace(/\/+$/, ""),
      apiKey: key,
    });
  }

  const lovableKey = apiKey || Deno.env.get("LOVABLE_API_KEY")?.trim();
  if (!lovableKey) {
    throw new Error("AI_GATEWAY_API_KEY / LOVABLE_API_KEY is not configured");
  }

  return createOpenAICompatible({
    name: "lovable",
    baseURL: "https://ai.gateway.lovable.dev/v1",
    headers: {
      "Lovable-API-Key": lovableKey,
      "X-Lovable-AIG-SDK": "vercel-ai-sdk",
    },
  });
};

// Alias retrocompatible para funciones existentes
export const createLovableAiGatewayProvider = createAiGatewayProvider;

export type ModelTier = "fast" | "reasoning" | "cheap";

export const pickSdkModel = (tier: ModelTier = "fast") => {
  const models: Record<ModelTier, string> = {
    fast: Deno.env.get("AI_MODEL_FAST") || "google/gemini-3-flash-preview",
    reasoning: Deno.env.get("AI_MODEL_REASONING") || "google/gemini-3.1-pro-preview",
    cheap: Deno.env.get("AI_MODEL_CHEAP") || "google/gemini-2.5-flash-lite",
  };
  const gateway = createAiGatewayProvider();
  return gateway(models[tier]);
};
