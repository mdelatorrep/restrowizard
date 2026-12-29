// ═══════════════════════════════════════════════════════════════
// PHASES DEFINITION
// ═══════════════════════════════════════════════════════════════
export const PHASES = [
  'legal_requirements',
  'location_analysis', 
  'equipment_setup',
  'supplier_network',
  'staffing_plan',
  'marketing_launch',
  'financial_projection',
] as const;

export type PhaseId = typeof PHASES[number];

// ═══════════════════════════════════════════════════════════════
// COUNTRY CODE MAPPING FOR USER_LOCATION
// ═══════════════════════════════════════════════════════════════
export const COUNTRY_CODES: Record<string, string> = {
  'México': 'MX', 'Mexico': 'MX', 'Colombia': 'CO', 'Argentina': 'AR',
  'Chile': 'CL', 'Perú': 'PE', 'Peru': 'PE', 'Ecuador': 'EC',
  'España': 'ES', 'Spain': 'ES', 'Estados Unidos': 'US', 'United States': 'US',
  'Guatemala': 'GT', 'Costa Rica': 'CR', 'Panamá': 'PA', 'Panama': 'PA',
  'Uruguay': 'UY', 'Paraguay': 'PY', 'Bolivia': 'BO', 'Venezuela': 'VE',
  'Honduras': 'HN', 'El Salvador': 'SV', 'Nicaragua': 'NI',
  'República Dominicana': 'DO', 'Dominican Republic': 'DO',
  'Puerto Rico': 'PR', 'Cuba': 'CU',
};

export const getCountryCode = (country: string): string => COUNTRY_CODES[country] || 'MX';

// ═══════════════════════════════════════════════════════════════
// ANTI-HALLUCINATION + DIRECT ACTION GUARDRAILS
// ═══════════════════════════════════════════════════════════════
export const ANTI_HALLUCINATION_RULES = `
═══════════════════════════════════════════════════════════════
🚨 REGLA #0 - ACCIÓN DIRECTA (MÁS IMPORTANTE)
═══════════════════════════════════════════════════════════════
- NUNCA preguntes "¿quieres que busque?" o "¿cómo prefieres proceder?"
- NUNCA expliques lo que VAS a hacer - simplemente HAZLO
- NUNCA muestres tu proceso de pensamiento interno
- USA la búsqueda web AUTOMÁTICAMENTE sin pedir permiso
- Entrega DIRECTAMENTE los resultados en formato ejecutivo
- Si no encuentras algo, indica "No disponible - verificar directamente" y continúa

PROHIBIDO responder con:
❌ "Voy a hacer una búsqueda..."
❌ "¿Quieres que te entregue...?"
❌ "Antes de empezar..."
❌ "¿Cómo quieres proceder?"
❌ Cualquier pregunta al usuario

OBLIGATORIO responder con:
✅ Resultados directos en formato ejecutivo
✅ Datos concretos (o indicar que no están disponibles)
✅ Próximos pasos accionables

═══════════════════════════════════════════════════════════════
⚠️ REGLAS DE HONESTIDAD
═══════════════════════════════════════════════════════════════
1. NUNCA inventes nombres de negocios, proveedores o direcciones.
   - Si no encuentras información específica: usa categorías genéricas
   - ✅ "Centrales de abasto de la zona"
   - ❌ "Distribuidora García S.A. en Calle Reforma 123" (inventado)

2. Para precios y costos:
   - Con datos reales: usa el valor específico
   - Sin datos: usa rangos: "Entre $X y $Y aproximadamente"
   - NUNCA inventes números exactos

3. Cuando NO tengas información específica:
   - "Verificar en [institución]" y CONTINÚA con el resto
   - NO te detengas a preguntar

4. Prioriza CALIDAD sobre CANTIDAD:
   - Mejor 3 datos verificables que 10 inventados
═══════════════════════════════════════════════════════════════
`;

export const EXECUTIVE_FORMAT_INSTRUCTION = `
FORMATO DE RESPUESTA (OBLIGATORIO - ESTILO EJECUTIVO):
- Máximo 1 página de contenido (NO más de 600 palabras)
- Usar bullets cortos (máximo 15 palabras cada uno)
- Incluir SOLO números clave y métricas importantes
- Terminar cada sección con "→ Próximo paso:" concreto
- NO incluir explicaciones extensas ni párrafos largos
- Usar tablas SOLO para comparativas numéricas (máximo 5 filas)
- Cada bullet debe ser ACCIONABLE, no teórico

ESTRUCTURA REQUERIDA (SIGUE ESTE ORDEN):
## Resumen Ejecutivo
3-4 bullets con lo más importante

## Puntos Clave
5-7 bullets con datos concretos y verificables

## Costos Estimados (si aplica)
Tabla concisa con rangos realistas

## Próximos Pasos
2-3 acciones inmediatas y específicas
`;

export function extractJsonFromResponse(responseText: string): unknown {
  let cleaned = responseText.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  if (jsonStart === -1 || jsonEnd === -1 || jsonEnd <= jsonStart) {
    throw new Error('No se encontró un objeto JSON en la respuesta.');
  }
  cleaned = cleaned.substring(jsonStart, jsonEnd + 1);
  try {
    return JSON.parse(cleaned);
  } catch {
    const fixed = cleaned.replace(/,\s*}/g, '}').replace(/,\s*]/g, ']').replace(/[\x00-\x1F\x7F]/g, '');
    return JSON.parse(fixed);
  }
}

export function detectTruncation(responseText: string): boolean {
  const text = responseText.trim();
  const openBraces = (text.match(/{/g) || []).length;
  const closeBraces = (text.match(/}/g) || []).length;
  if (openBraces !== closeBraces) return true;
  const truncationPatterns = [/\.\.\.$/, /\u2026$/, /\[truncated\]/i, /\[continued\]/i];
  return truncationPatterns.some((p) => p.test(text));
}

export interface ProjectData {
  id?: string;
  projectName: string;
  businessType: string;
  cuisineType?: string;
  description?: string;
  city: string;
  country: string;
  neighborhood?: string;
  estimatedBudget?: number;
}

export interface BusinessOpeningRequest {
  action: 'analyze_phase' | 'ask_question' | 'generate_checklist' | 'start_full_analysis' | 'continue_analysis';
  projectData: ProjectData;
  phase?: string;
  question?: string;
  runId?: string;
  projectId?: string;
}

export const getLocationContext = (data: ProjectData) => `
📍 CONTEXTO GEOGRÁFICO:
• Ciudad: ${data.city}, ${data.country}
${data.neighborhood ? `• Zona/Barrio: ${data.neighborhood}` : ''}
• Tipo de negocio: ${data.businessType}
${data.cuisineType ? `• Cocina: ${data.cuisineType}` : ''}
${data.description ? `• Concepto: ${data.description}` : ''}
${data.estimatedBudget ? `• Presupuesto: $${data.estimatedBudget.toLocaleString()}` : ''}
`;

// ═══════════════════════════════════════════════════════════════
// PHASE PROMPTS - EXECUTIVE FORMAT WITH ANTI-HALLUCINATION
// ═══════════════════════════════════════════════════════════════
export const PHASE_PROMPTS: Record<string, (data: ProjectData) => string> = {
  legal_requirements: (data) => `
${ANTI_HALLUCINATION_RULES}
${EXECUTIVE_FORMAT_INSTRUCTION}
${getLocationContext(data)}

🎯 TAREA: Requisitos legales para ${data.businessType} en ${data.city}, ${data.country}.

USA LA BÚSQUEDA WEB para encontrar información REAL y ACTUAL.

## Resumen Ejecutivo
- 3-4 bullets con los requisitos MÁS críticos

## Permisos Principales
Lista los 5-7 permisos OBLIGATORIOS:
- Nombre del permiso
- Costo aproximado (rango si no hay dato exacto)
- Tiempo estimado
- Dependencia responsable

## Costos Estimados
| Concepto | Rango de Costo |
|----------|----------------|

## Próximos Pasos
1. Primera acción inmediata
2. Segunda acción
3. Tercera acción

⚠️ Si no encuentras el costo o tiempo exacto para un trámite en ${data.city}, indica "Verificar en oficina local" en lugar de inventar.
`,

  location_analysis: (data) => `
${ANTI_HALLUCINATION_RULES}
${EXECUTIVE_FORMAT_INSTRUCTION}
${getLocationContext(data)}

🎯 TAREA: Análisis de ubicación para ${data.businessType} en ${data.city}, ${data.country}.
${data.neighborhood ? `Interés específico en: ${data.neighborhood}` : ''}

USA LA BÚSQUEDA WEB para encontrar información REAL sobre zonas comerciales.

## Resumen Ejecutivo
- 3-4 bullets sobre las mejores opciones de ubicación

## Zonas Recomendadas
Lista 3-5 zonas de ${data.city} ideales para este negocio:
- Nombre de zona
- Por qué es adecuada
- Rango de renta por m²
${data.neighborhood ? `\n### Análisis de ${data.neighborhood}\nEvalúa esta zona específica.` : ''}

## Costos de Renta
| Zona | Renta/m² mensual |
|------|------------------|

## Próximos Pasos
1. Visitar zonas recomendadas
2. Contactar inmobiliarias
3. Verificar uso de suelo

⚠️ Solo menciona zonas y precios que encuentres en la búsqueda web. Si no hay datos específicos, indica rangos generales del mercado.
`,

  equipment_setup: (data) => `
${ANTI_HALLUCINATION_RULES}
${EXECUTIVE_FORMAT_INSTRUCTION}
${getLocationContext(data)}

🎯 TAREA: Equipamiento para ${data.businessType}${data.cuisineType ? ` de cocina ${data.cuisineType}` : ''} en ${data.city}.

USA LA BÚSQUEDA WEB para encontrar precios REALES de equipo en ${data.country}.

## Resumen Ejecutivo
- 3-4 bullets con equipo esencial y rangos de inversión

## Equipo Esencial
Lista los 6-8 equipos INDISPENSABLES:
- Nombre del equipo
- Rango de precio (nuevo)
- Alternativa (usado si aplica)

## Inversión Estimada
| Categoría | Rango de Inversión |
|-----------|-------------------|
| Cocina | $ - $ |
| Refrigeración | $ - $ |
| Mobiliario | $ - $ |
| **Total estimado** | **$ - $** |

## Próximos Pasos
1. Cotizar equipo prioritario
2. Evaluar opciones usadas
3. Revisar financiamiento

⚠️ Los precios deben basarse en búsquedas reales. Si no hay datos específicos, indica "precio a cotizar".
`,

  supplier_network: (data) => `
${ANTI_HALLUCINATION_RULES}
${EXECUTIVE_FORMAT_INSTRUCTION}
${getLocationContext(data)}

🎯 TAREA: Red de proveedores para ${data.businessType}${data.cuisineType ? ` de cocina ${data.cuisineType}` : ''} en ${data.city}.

USA LA BÚSQUEDA WEB para encontrar información sobre mercados y proveedores en ${data.city}.

## Resumen Ejecutivo
- 3-4 bullets sobre dónde conseguir insumos

## Mercados y Centrales de Abasto
Lista los principales puntos de compra en ${data.city}:
- Nombre (si lo encuentras en búsqueda)
- Tipo de productos
- Ubicación general

## Categorías de Proveedores
### Insumos prioritarios:
- Proteínas: dónde buscar
- Vegetales/frutas: opciones
- Abarrotes: mayoristas
- Especialidades: según tipo de cocina

## Costos de Referencia
| Producto | Precio aproximado |
|----------|-------------------|

## Próximos Pasos
1. Visitar mercados principales
2. Solicitar listas de precios
3. Negociar condiciones

⚠️ SOLO incluye nombres de proveedores que encuentres en la búsqueda. Si no hay resultados específicos, indica categorías genéricas.
`,

  staffing_plan: (data) => `
${ANTI_HALLUCINATION_RULES}
${EXECUTIVE_FORMAT_INSTRUCTION}
${getLocationContext(data)}

🎯 TAREA: Plan de personal para ${data.businessType} en ${data.city}, ${data.country}.

USA LA BÚSQUEDA WEB para encontrar salarios actuales del sector en ${data.city}.

## Resumen Ejecutivo
- 3-4 bullets sobre estructura de personal recomendada

## Puestos Esenciales
Lista 5-7 puestos clave:
- Nombre del puesto
- Cantidad necesaria
- Rango salarial mensual

## Salarios en ${data.city}
| Puesto | Salario mensual |
|--------|-----------------|
| Chef/Cocinero principal | $ - $ |
| Cocinero de línea | $ - $ |
| Ayudante de cocina | $ - $ |
| Mesero | $ - $ |
| Cajero | $ - $ |

## Costo Total de Nómina
- Estimado mensual (incluyendo cargas): $ - $

## Próximos Pasos
1. Definir organigrama final
2. Publicar vacantes en plataformas locales
3. Calcular carga patronal exacta

⚠️ Los salarios deben basarse en datos encontrados. Si no hay información específica de ${data.city}, usa referencias nacionales e indícalo.
`,

  marketing_launch: (data) => `
${ANTI_HALLUCINATION_RULES}
${EXECUTIVE_FORMAT_INSTRUCTION}
${getLocationContext(data)}

🎯 TAREA: Estrategia de lanzamiento para ${data.businessType} en ${data.city}.

USA LA BÚSQUEDA WEB para encontrar información sobre plataformas de delivery y marketing en ${data.city}.

## Resumen Ejecutivo
- 3-4 bullets sobre estrategia de lanzamiento

## Plataformas de Delivery
| Plataforma | Disponible en ${data.city} | Comisión |
|------------|---------------------------|----------|

## Estrategia Digital
- Redes prioritarias para ${data.businessType}
- Tipo de contenido recomendado
- Frecuencia sugerida

## Presupuesto de Lanzamiento
| Concepto | Inversión sugerida |
|----------|-------------------|
| Fotografía profesional | $ - $ |
| Publicidad inicial | $ - $ |
| Evento de apertura | $ - $ |

## Próximos Pasos
1. Crear perfiles en redes sociales
2. Registrarse en plataformas de delivery
3. Planificar evento de apertura

⚠️ Solo incluye plataformas confirmadas para ${data.city}. Las comisiones deben ser verificables.
`,

  financial_projection: (data) => `
${ANTI_HALLUCINATION_RULES}
${EXECUTIVE_FORMAT_INSTRUCTION}
${getLocationContext(data)}

🎯 TAREA: Proyección financiera para ${data.businessType} en ${data.city}.
${data.estimatedBudget ? `Inversión estimada: $${data.estimatedBudget.toLocaleString()}` : ''}

USA LA BÚSQUEDA WEB para encontrar benchmarks financieros del sector en ${data.country}.

## Resumen Ejecutivo
- 3-4 bullets sobre viabilidad financiera

## Inversión Inicial
| Concepto | Rango estimado |
|----------|----------------|
| Adecuación local | $ - $ |
| Equipamiento | $ - $ |
| Capital de trabajo | $ - $ |
| Permisos y legal | $ - $ |
| **Total** | **$ - $** |

## Costos Operativos Mensuales
| Concepto | Monto estimado |
|----------|----------------|
| Renta | $ |
| Nómina | $ |
| Insumos (% ventas) | % |
| Servicios | $ |
| **Total fijos** | **$** |

## Métricas Clave
- Food cost objetivo: 28-35%
- Labor cost objetivo: 25-35%
- Punto de equilibrio: $ ventas/mes

## Próximos Pasos
1. Validar costos con cotizaciones reales
2. Definir ticket promedio objetivo
3. Proyectar escenarios (pesimista/optimista)

⚠️ Estos son rangos referenciales. Los números finales dependen de cotizaciones específicas y modelo de negocio.
`
};

// ═══════════════════════════════════════════════════════════════
// CUSTOM ERROR FOR RATE LIMITING
// ═══════════════════════════════════════════════════════════════
class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RateLimitError';
  }
}

// ═══════════════════════════════════════════════════════════════
// HELPER: CALL OPENAI API WITH RETRY AND BACKOFF
// ═══════════════════════════════════════════════════════════════
