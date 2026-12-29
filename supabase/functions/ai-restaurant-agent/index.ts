import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { requireUser } from "../_shared/require-auth.ts";
import { enforceAiQuota } from "../_shared/ai-quota.ts";
import { callAIGateway } from "../_shared/ai-gateway.ts";
import { webResearch, formatSourcesForPrompt } from "../_shared/web-research.ts";
import { composeSystemPrompt, checkIntegrity } from "../_shared/ai-guardrails.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { MODULE_WEB_QUERIES, buildAgentPrompts } from "./prompts.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const auth = await requireUser(req);
    if (auth instanceof Response) return auth;
    const quotaResp = await enforceAiQuota(auth.userId, "ai-restaurant-agent");
    if (quotaResp) return quotaResp;

    const { module, action, data } = await req.json();
    console.log(`AI Agent request - Module: ${module}, Action: ${action}`);

    const { systemPrompt, userPrompt } = buildAgentPrompts(module, action, data);

    const webQuery = MODULE_WEB_QUERIES[module] || "";
    const research = webQuery
      ? await webResearch(webQuery, { limit: 3, scrape: false, logPrefix: `[ai-agent:${module}]` })
      : { enabled: false, provider: "none" as const, sources: [] };

    const wrappedSystem = composeSystemPrompt({
      guardrails: { domain: `${module} para restaurantes`, requireConfidence: true },
      rolePrompt: systemPrompt,
      webContextBlock: webQuery ? formatSourcesForPrompt(research) : undefined,
    });

    const aiResult = await callAIGateway({
      messages: [
        { role: "system", content: wrappedSystem },
        { role: "user", content: userPrompt },
      ],
      tier: "reasoning",
      maxTokens: 2500,
      logPrefix: `[ai-restaurant-agent:${module}/${action}]`,
    });
    if (!aiResult.ok) {
      return new Response(
        JSON.stringify({ error: aiResult.error, success: false }),
        { status: aiResult.status, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const analysis = aiResult.content || "No se pudo generar el análisis.";
    const integrity = checkIntegrity(analysis, research.enabled);

    console.log(`AI analysis completed successfully for ${module}/${action}`);

    return new Response(JSON.stringify({
      analysis,
      success: true,
      meta: {
        web_research: { enabled: research.enabled, provider: research.provider, sources_count: research.sources.length },
        integrity,
      },
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Error in AI restaurant agent:', error);
    return new Response(JSON.stringify({ 
      error: (error instanceof Error ? error.message : String(error)) || 'Error en el servicio de IA', 
      success: false 
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
