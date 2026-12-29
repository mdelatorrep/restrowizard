// B-25: tope diario de llamadas de IA por usuario y función.
// Usa public.ai_usage_bump (solo service_role). Incluye topes estrictos para
// las cuentas públicas de /demo para evitar consumo abusivo de créditos IA.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "./cors.ts";

export const DEMO_USER_IDS = new Set<string>([
  "de300000-0000-4000-8000-000000000001",
  "de300000-0000-4000-8000-000000000002",
  "de300000-0000-4000-8000-000000000003",
]);

export const AI_DAILY_LIMITS: Record<string, number> = {
  "copilot-chat": 60,
  "pos-ai-suggest": 100,
  "invoice-ocr": 40,
  "ai-proactive-alerts": 20,
  "ai-restaurant-agent": 40,
  "business-opening-assistant": 25,
  "recipe-ai-assistant": 30,
  "brand-ai-generator": 20,
  "feedback-ai-analysis": 25,
  "sales-ai-projections": 25,
  "social-ai-analysis": 25,
  "supplier-analyzer": 25,
  "support-ai-assistant": 30,
  "sustainability-ai-analysis": 25,
  "maturity-ai-engine": 20,
  "job-ai-profile": 20,
  "learn-ai-content": 20,
  "pos-close-session": 30,
  default: 30,
};

export const DEMO_DAILY_LIMIT = 8;

export async function checkAiQuota(
  admin: SupabaseClient,
  userId: string,
  fn: string,
): Promise<{ allowed: boolean; used: number; limit: number }> {
  const baseLimit = AI_DAILY_LIMITS[fn] ?? AI_DAILY_LIMITS.default;
  const limit = DEMO_USER_IDS.has(userId) ? Math.min(baseLimit, DEMO_DAILY_LIMIT) : baseLimit;
  const { data, error } = await admin.rpc("ai_usage_bump", { p_user: userId, p_fn: fn });
  if (error) {
    console.error("[ai-quota] no se pudo registrar el uso", error.message);
    return { allowed: true, used: 0, limit };
  }
  const used = Number(data ?? 0);
  return { allowed: used <= limit, used, limit };
}

/**
 * Helper de una línea para Edge Functions de IA:
 *   const quotaResp = await enforceAiQuota(auth.userId, "recipe-ai-assistant");
 *   if (quotaResp) return quotaResp;
 */
export async function enforceAiQuota(
  userId: string,
  fn: string,
  adminClient?: SupabaseClient,
): Promise<Response | null> {
  const admin =
    adminClient ??
    createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

  const quota = await checkAiQuota(admin, userId, fn);
  if (!quota.allowed) {
    const isDemo = DEMO_USER_IDS.has(userId);
    const message = isDemo
      ? `La cuenta demo alcanzó el límite diario de ${quota.limit} usos de IA para esta herramienta. Crea tu cuenta gratis para continuar.`
      : `Llegaste al límite diario de ${quota.limit} consultas de IA para esta función. Vuelve mañana o amplía tu plan.`;
    return new Response(
      JSON.stringify({ error: message, quota }),
      {
        status: 429,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
  return null;
}
