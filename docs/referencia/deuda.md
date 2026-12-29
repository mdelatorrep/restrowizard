# Deuda conocida

Registro vivo. Cada fila corresponde a un ítem del backlog (hoja *RestroWizard · Backlog de entregabilidad*). Al cerrarse, se borra de aquí y se anota en `CHANGELOG.md`.

| Deuda | Efecto | Ítem | Plan |
| --- | --- | --- | --- |
| 35 archivos de páginas y componentes llaman a Supabase directo; ~38 `supabase as any` | Cambiar una tabla obliga a revisar UI puntual | B-20 | Fase 4 |
| TypeScript sin `strict`; ~770 `any`; errores heredados de ESLint | Errores de nulos en código legado | B-21 | Fase 4; CI ya impide empeorar lo que se toca |
| Handlers largos en 2 funciones edge (`business-opening-assistant`, `ai-restaurant-agent`) | Complejidad alta al modificar flujos largos | B-23 | Fase 3 |
| Falta suite E2E (Playwright) sobre flujos críticos de navegador | Cambios de UI complejos sin prueba end-to-end | B-11 | Fase 3 (RLS multi-tenant SQL y unitarias ya cubiertas) |
| `@lovable.dev/mcp-js` 0.21 y `zod` 3 con avisos altos; requieren versión mayor | `npm audit` con avisos altos (sin críticos en prod) | B-16 | Actualizar con prueba del MCP |
| `.env` versionado (solo valores públicos) y migración desde Lovable Cloud / AI Gateway | Dependencia operativa de backups y hosting en Lovable | B-05, B-09 | Gateway IA ya portable por env (`AI_GATEWAY_URL`); mover BD/hosting en Fase 5 |
| Bogotá, COP e impoconsumo fijos en el código; un restaurante por dueño | No sirve para cadenas ni otros países | B-27, B-29 | Fase 4 (D6) |
| Activación comercial de proveedor DIAN en producción y pasarela SaaS en vivo | Requiere contrato/llaves de producción (conector, Vault, UI y webhook ya implementados) | C-08, C-11 | Cargar llaves en producción al firmar proveedor |
| Archivo `LICENSE` pendiente del titular legal | Falta nombre jurídico oficial | B-03 | Completar al definir razón social |
