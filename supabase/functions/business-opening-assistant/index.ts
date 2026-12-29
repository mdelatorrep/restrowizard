import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { callAIGateway } from "../_shared/ai-gateway.ts";
import { enforceAiQuota } from "../_shared/ai-quota.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  PHASES,
  type PhaseId,
  type ProjectData,
  type BusinessOpeningRequest,
  getCountryCode,
  ANTI_HALLUCINATION_RULES,
  EXECUTIVE_FORMAT_INSTRUCTION,
  extractJsonFromResponse,
  detectTruncation,
  getLocationContext,
  PHASE_PROMPTS,
} from "./prompts.ts";

async function callOpenAI(systemPrompt: string, userPrompt: string, projectData: ProjectData): Promise<{ text: string; sources: string[] }> {
  // Migrado a Lovable AI Gateway (Fase 1.1). Web search nativo deshabilitado;
  // si necesitas búsqueda web real, considera añadir un tool de búsqueda en Fase 2.
  const _countryCtx = `${projectData.city}, ${projectData.country}`;
  void _countryCtx;

  const aiResult = await callAIGateway({
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    tier: "reasoning",
    maxTokens: 4000,
    maxRetries: 3,
    logPrefix: "[business-opening-assistant]",
  });

  if (!aiResult.ok) {
    if (aiResult.status === 429) {
      throw new RateLimitError(aiResult.error);
    }
    throw new Error(aiResult.error);
  }

  const analysisText = aiResult.content;
  if (!analysisText) throw new Error("La respuesta de la IA está vacía");

  return { text: analysisText, sources: [] as string[] };
}

// ═══════════════════════════════════════════════════════════════
// BACKGROUND JOB PROCESSOR - SELF-CHAINING
// ═══════════════════════════════════════════════════════════════
async function processBackgroundAnalysis(
  supabase: ReturnType<typeof createClient>,
  runId: string,
  projectId: string,
  projectData: ProjectData,
  includeChecklist: boolean
) {
  console.log(`[background-job] Starting processing for run ${runId}`);
  
  const baseSystemPrompt = `Eres un consultor experto en apertura de negocios gastronómicos.

REGLA CRÍTICA: ENTREGA RESULTADOS DIRECTAMENTE. 
- NUNCA preguntes "¿quieres que busque?" - USA la búsqueda automáticamente
- NUNCA expliques lo que vas a hacer - HAZLO directamente
- NUNCA muestres tu proceso de pensamiento
- Si falta información, indica "Verificar en [fuente]" y continúa

USA la búsqueda web para obtener datos ACTUALES y VERIFICABLES.
Responde SIEMPRE en ESPAÑOL, formato MARKDOWN ejecutivo (máximo 1 página).
Cada punto debe ser ACCIONABLE y CONCRETO.`;

  // Get current run status
  const { data: run, error: runError } = await supabase
    .from('opening_analysis_runs')
    .select('*')
    .eq('id', runId)
    .single();
  
  if (runError || !run) {
    console.error('[background-job] Run not found:', runError);
    return;
  }
  
  if (run.status === 'cancelled') {
    console.log('[background-job] Run was cancelled, stopping');
    return;
  }
  
  const completedPhases: string[] = run.phases_completed || [];
  const failedPhases: string[] = run.phases_failed || [];
  
  // Find next phase to process
  const remainingPhases = PHASES.filter(p => !completedPhases.includes(p));
  
  if (remainingPhases.length === 0) {
    // All phases done, generate checklist if needed
    if (includeChecklist && !run.checklist_generated) {
      await processChecklist(supabase, runId, projectId, projectData);
    } else {
      // Mark as completed
      await supabase
        .from('opening_analysis_runs')
        .update({
          status: 'completed',
          completed_at: new Date().toISOString(),
        })
        .eq('id', runId);
    }
    return;
  }
  
  const currentPhase = remainingPhases[0];
  console.log(`[background-job] Processing phase: ${currentPhase}`);
  
  // Update run status
  await supabase
    .from('opening_analysis_runs')
    .update({
      status: 'processing',
      current_phase: currentPhase,
      started_at: run.started_at || new Date().toISOString(),
    })
    .eq('id', runId);
  
  try {
    // Analyze the phase
    const userPrompt = PHASE_PROMPTS[currentPhase](projectData);
    const { text: analysisText, sources } = await callOpenAI(baseSystemPrompt, userPrompt, projectData);
    
    // Save analysis to database IMMEDIATELY
    await supabase
      .from('opening_phase_analyses')
      .upsert(
        {
          project_id: projectId,
          phase: currentPhase,
          analysis_data: { text: analysisText, structured: null },
          sources,
          status: 'completed',
        },
        { onConflict: 'project_id,phase', ignoreDuplicates: false }
      );
    
    console.log(`[background-job] Phase ${currentPhase} saved successfully`);
    
    // Update run with completed phase
    const newCompleted = [...completedPhases, currentPhase];
    const progress = Math.round((newCompleted.length / PHASES.length) * 100);
    
    await supabase
      .from('opening_analysis_runs')
      .update({
        phases_completed: newCompleted,
        current_phase: remainingPhases.length > 1 ? remainingPhases[1] : null,
      })
      .eq('id', runId);
    
    // Update project progress
    await supabase
      .from('business_opening_projects')
      .update({
        progress_percentage: progress,
        current_phase: currentPhase,
      })
      .eq('id', projectId);
      
  } catch (error) {
    console.error(`[background-job] Error processing phase ${currentPhase}:`, error);
    
    // Mark phase as failed but continue
    await supabase
      .from('opening_analysis_runs')
      .update({
        phases_failed: [...failedPhases, currentPhase],
      })
      .eq('id', runId);
  }
  
  // Check if cancelled before continuing
  const { data: checkRun } = await supabase
    .from('opening_analysis_runs')
    .select('status')
    .eq('id', runId)
    .single();
  
  if (checkRun?.status === 'cancelled') {
    console.log('[background-job] Run cancelled during processing');
    return;
  }
  
  // Self-chain: trigger next phase
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
  const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY');
  
  // Fire-and-forget the next invocation
  fetch(`${SUPABASE_URL}/functions/v1/business-opening-assistant`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'continue_analysis',
      runId,
      projectId,
      projectData,
    }),
  }).catch(err => console.error('[background-job] Self-chain failed:', err));
}

// ═══════════════════════════════════════════════════════════════
// CHECKLIST PROCESSOR
// ═══════════════════════════════════════════════════════════════
async function processChecklist(
  supabase: ReturnType<typeof createClient>,
  runId: string,
  projectId: string,
  projectData: ProjectData
) {
  console.log(`[background-job] Generating checklist for run ${runId}`);
  
  const checklistSystemPrompt = `Eres un experto consultor en apertura de negocios gastronómicos.
Genera un checklist estructurado y realista.

${ANTI_HALLUCINATION_RULES}

REGLAS:
1. Responde ÚNICAMENTE con un objeto JSON válido
2. El JSON debe seguir EXACTAMENTE el esquema solicitado
3. Máximo 25-30 tareas (calidad sobre cantidad)
4. Cada tarea debe ser ESPECÍFICA y ACCIONABLE`;

  const checklistPrompt = `
${getLocationContext(projectData)}

Genera un checklist para abrir un ${projectData.businessType}${projectData.cuisineType ? ` de cocina ${projectData.cuisineType}` : ''}.

REGLAS:
1. Cada tarea ÚNICA y ESPECÍFICA - NO repitas conceptos
2. Máximo 25-30 tareas total
3. Tareas ACCIONABLES, no genéricas

Fases:
- planning, legal, location, equipment, suppliers, staffing, marketing, pre_opening, opening

Responde ÚNICAMENTE en JSON:
{
  "items": [
    { "phase": "planning", "title": "Título", "description": "Descripción", "sortOrder": 1 }
  ]
}
`;

  try {
    const { text: analysisText } = await callOpenAI(checklistSystemPrompt, checklistPrompt, projectData);
    
    if (detectTruncation(analysisText)) {
      throw new Error('Checklist truncado');
    }
    
    const parsed = extractJsonFromResponse(analysisText) as { items?: unknown[] };
    if (!parsed?.items || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      throw new Error('Checklist vacío');
    }
    
    // Deduplicate
    const seenTitles = new Set<string>();
    const uniqueItems = parsed.items.filter((item: any) => {
      const normalized = item.title?.toLowerCase().trim();
      if (seenTitles.has(normalized)) return false;
      seenTitles.add(normalized);
      return true;
    });
    
    // Delete old checklist
    await supabase
      .from('opening_checklist_items')
      .delete()
      .eq('project_id', projectId);
    
    // Insert new
    const checklistItems = uniqueItems.map((item: any, index: number) => ({
      project_id: projectId,
      phase: item.phase || 'planning',
      title: item.title,
      description: item.description,
      sort_order: item.sortOrder || index,
    }));
    
    await supabase
      .from('opening_checklist_items')
      .insert(checklistItems);
    
    console.log(`[background-job] Checklist saved with ${checklistItems.length} items`);
    
    // Mark run as completed
    await supabase
      .from('opening_analysis_runs')
      .update({
        status: 'completed',
        checklist_generated: true,
        completed_at: new Date().toISOString(),
      })
      .eq('id', runId);
      
  } catch (error) {
    console.error('[background-job] Checklist error:', error);
    
    // Still mark as completed (phases done)
    await supabase
      .from('opening_analysis_runs')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
        error_message: `Checklist error: ${(error as Error).message}`,
      })
      .eq('id', runId);
  }
}

// ═══════════════════════════════════════════════════════════════
// MAIN HANDLER
// ═══════════════════════════════════════════════════════════════
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body: BusinessOpeningRequest = await req.json();
    const { action, projectData, phase, question, runId, projectId } = body;
    
    console.log(`[business-opening-assistant] Action: ${action}`);
    
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // AUTH (B-04): require an authenticated caller and enforce project ownership.
    const authHeader = req.headers.get('Authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '');
    const { data: { user: caller } } = await supabase.auth.getUser(jwt);
    if (!caller) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }
    const quotaResp = await enforceAiQuota(caller.id, "business-opening-assistant", supabase);
    if (quotaResp) return quotaResp;),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    if (projectId) {
      const { data: ownerRow } = await supabase
        .from('business_opening_projects')
        .select('user_id')
        .eq('id', projectId)
        .maybeSingle();
      if (!ownerRow || ownerRow.user_id !== caller.id) {
        return new Response(JSON.stringify({ error: 'Forbidden' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
    }
    
    // ═══════════════════════════════════════════════════════════════
    // START FULL ANALYSIS - Creates a run and starts background job
    // ═══════════════════════════════════════════════════════════════
    if (action === 'start_full_analysis') {
      if (!projectId) throw new Error('projectId required');
      
      // Check for existing incomplete run
      const { data: existingRun } = await supabase
        .from('opening_analysis_runs')
        .select('*')
        .eq('project_id', projectId)
        .in('status', ['pending', 'processing'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      
      if (existingRun) {
        // Resume existing run
        console.log(`[business-opening-assistant] Resuming existing run ${existingRun.id}`);
        
        // Trigger continuation
        EdgeRuntime.waitUntil(
          processBackgroundAnalysis(supabase, existingRun.id, projectId, projectData, existingRun.include_checklist)
        );
        
        return new Response(
          JSON.stringify({
            success: true,
            runId: existingRun.id,
            status: 'resumed',
            phases_completed: existingRun.phases_completed,
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      
      // Get user from project
      const { data: project } = await supabase
        .from('business_opening_projects')
        .select('user_id')
        .eq('id', projectId)
        .single();
      
      if (!project) throw new Error('Project not found');
      
      // Create new run
      const { data: newRun, error: createError } = await supabase
        .from('opening_analysis_runs')
        .insert({
          project_id: projectId,
          user_id: project.user_id,
          status: 'pending',
          include_checklist: true,
        })
        .select()
        .single();
      
      if (createError) throw createError;
      
      console.log(`[business-opening-assistant] Created new run ${newRun.id}`);
      
      // Start background processing
      EdgeRuntime.waitUntil(
        processBackgroundAnalysis(supabase, newRun.id, projectId, projectData, true)
      );
      
      return new Response(
        JSON.stringify({
          success: true,
          runId: newRun.id,
          status: 'started',
          message: 'Análisis iniciado en background',
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    
    // ═══════════════════════════════════════════════════════════════
    // CONTINUE ANALYSIS - Self-chaining endpoint
    // ═══════════════════════════════════════════════════════════════
    if (action === 'continue_analysis') {
      if (!runId || !projectId) throw new Error('runId and projectId required');
      
      EdgeRuntime.waitUntil(
        processBackgroundAnalysis(supabase, runId, projectId, projectData, true)
      );
      
      return new Response(
        JSON.stringify({ success: true, status: 'continuing' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    
    // ═══════════════════════════════════════════════════════════════
    // LEGACY: SINGLE PHASE ANALYSIS (for manual retry)
    // ═══════════════════════════════════════════════════════════════
    if (action === 'analyze_phase' && phase && PHASE_PROMPTS[phase]) {
      const baseSystemPrompt = `Eres un consultor experto en apertura de negocios gastronómicos.

REGLA CRÍTICA: ENTREGA RESULTADOS DIRECTAMENTE. 
- NUNCA preguntes "¿quieres que busque?" - USA la búsqueda automáticamente
- NUNCA expliques lo que vas a hacer - HAZLO directamente
- NUNCA muestres tu proceso de pensamiento
- Si falta información, indica "Verificar en [fuente]" y continúa

USA la búsqueda web para obtener datos ACTUALES y VERIFICABLES.
Responde SIEMPRE en ESPAÑOL, formato MARKDOWN ejecutivo (máximo 1 página).
Cada punto debe ser ACCIONABLE y CONCRETO.`;

      const userPrompt = PHASE_PROMPTS[phase](projectData);
      const { text: analysisText, sources } = await callOpenAI(baseSystemPrompt, userPrompt, projectData);
      
      return new Response(
        JSON.stringify({
          success: true,
          action,
          phase,
          analysis: analysisText,
          sources,
          timestamp: new Date().toISOString(),
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    
    // ═══════════════════════════════════════════════════════════════
    // ASK QUESTION
    // ═══════════════════════════════════════════════════════════════
    if (action === 'ask_question' && question) {
      const baseSystemPrompt = `Eres un consultor experto en apertura de negocios gastronómicos.
USA la búsqueda web para obtener datos ACTUALES.
Responde de forma CONCRETA y EJECUTIVA en ESPAÑOL.`;

      const userPrompt = `
${ANTI_HALLUCINATION_RULES}
${EXECUTIVE_FORMAT_INSTRUCTION}
${getLocationContext(projectData)}

**PREGUNTA DEL USUARIO:** ${question}

Responde de forma concisa y ejecutiva. USA LA BÚSQUEDA WEB para información actual de ${projectData.city}.
`;
      
      const { text: analysisText, sources } = await callOpenAI(baseSystemPrompt, userPrompt, projectData);
      
      return new Response(
        JSON.stringify({
          success: true,
          action,
          analysis: analysisText,
          sources,
          timestamp: new Date().toISOString(),
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    
    // ═══════════════════════════════════════════════════════════════
    // GENERATE CHECKLIST (standalone)
    // ═══════════════════════════════════════════════════════════════
    if (action === 'generate_checklist') {
      const checklistSystemPrompt = `Eres un experto consultor en apertura de negocios gastronómicos.
Genera un checklist estructurado y realista.

${ANTI_HALLUCINATION_RULES}

REGLAS:
1. Responde ÚNICAMENTE con un objeto JSON válido
2. El JSON debe seguir EXACTAMENTE el esquema solicitado
3. Máximo 25-30 tareas (calidad sobre cantidad)
4. Cada tarea debe ser ESPECÍFICA y ACCIONABLE`;

      const checklistPrompt = `
${getLocationContext(projectData)}

Genera un checklist para abrir un ${projectData.businessType}${projectData.cuisineType ? ` de cocina ${projectData.cuisineType}` : ''}.

REGLAS:
1. Cada tarea ÚNICA y ESPECÍFICA - NO repitas conceptos
2. Máximo 25-30 tareas total
3. Tareas ACCIONABLES, no genéricas

Fases:
- planning, legal, location, equipment, suppliers, staffing, marketing, pre_opening, opening

Responde ÚNICAMENTE en JSON:
{
  "items": [
    { "phase": "planning", "title": "Título", "description": "Descripción", "sortOrder": 1 }
  ]
}
`;
      
      const { text: analysisText, sources } = await callOpenAI(checklistSystemPrompt, checklistPrompt, projectData);
      
      if (detectTruncation(analysisText)) {
        throw new Error('La respuesta del checklist parece truncada. Intenta nuevamente.');
      }
      
      const parsed = extractJsonFromResponse(analysisText);
      
      return new Response(
        JSON.stringify({
          success: true,
          action,
          analysis: analysisText,
          structured_data: parsed,
          sources,
          timestamp: new Date().toISOString(),
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    
    throw new Error('Invalid action or missing parameters');

  } catch (error) {
    console.error('[business-opening-assistant] Error:', error);
    
    // Return appropriate status code based on error type
    const isRateLimit = error instanceof RateLimitError || 
      (error instanceof Error && error.message.toLowerCase().includes('rate limit'));
    
    return new Response(
      JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : 'Error desconocido',
        retryable: isRateLimit,
      }),
      { 
        status: isRateLimit ? 429 : 500, 
        headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
      }
    );
  }
});
