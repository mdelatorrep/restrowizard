# Deuda conocida

Registro vivo. Cada fila corresponde a un ítem del backlog (hoja *RestroWizard · Backlog de entregabilidad*). Al cerrarse, se borra de aquí y se anota en `CHANGELOG.md`.

| Deuda | Efecto | Ítem | Plan |
| --- | --- | --- | --- |
| Páginas legadas remanentes que llaman a Supabase directo (DIAN, Finanzas, Settings y Suscripciones ya migrados a `src/services/`) | Cambiar una tabla legada obliga a revisar UI puntual | B-20 | Fase 4 (migración gradual en curso) |
| TypeScript sin `strict` global en archivos legados | Errores de nulos posibles en código antiguo | B-21 | Fase 4; CI impide cualquier `any` o warning en archivos tocados |
| `@lovable.dev/mcp-js` 0.21 (devDependency) y `zod` 3 con avisos altos; requieren versión mayor | Avisos altos en auditoría completa (0 críticos en prod) | B-16 | Actualizar con prueba del MCP |
| `.env` versionado (solo valores públicos) y migración de hosting/BD desde Lovable Cloud | Dependencia operativa de backups y hosting en Lovable | B-05, B-09 | Gateway IA ya portable (`AI_GATEWAY_URL`); mover BD/hosting en Fase 5 |
| Modelo de datos 1 restaurante por dueño (`user_id` en lugar de `location_id`) | No sirve aún para cadenas multi-sede (moneda, zona horaria y corte operativo ya son parametrizables) | B-27 | Fase 4 (D6) |
| Activación comercial de proveedor DIAN en producción y pasarela SaaS en vivo | Requiere contrato/llaves de producción (conector, auto-emisión POS, Vault, UI y webhook ya implementados) | C-08, C-11 | Cargar llaves en producción al firmar proveedor |
| Archivo `LICENSE` pendiente del titular legal | Falta nombre jurídico oficial | B-03 | Completar al definir razón social |
