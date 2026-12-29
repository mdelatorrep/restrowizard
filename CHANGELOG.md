# Cambios

Formato: [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versionado semántico.

## [Unreleased]

### Agregado
- Consola funcional de Facturación Electrónica DIAN (`/r/electronic-invoicing`), tablas `dian_fiscal_configs` y `electronic_invoices` con llave cifrada en Vault, y función edge `dian-invoice-emitter` (modo sandbox y conector para proveedores autorizados).
- Base de suscripciones SaaS (`subscription_plans`, `restaurant_subscriptions`) y pestaña **Plan y Facturación** en `/r/settings`.
- Impresión térmica 80mm de comandas de cocina y precuentas/recibos en `/r/pos` y en el POS standalone `/:slug/pos` (`src/lib/posPrint.ts`).
- Cola y sincronización offline (`useOfflineSync` + `OfflineIndicator`) integradas en el POS standalone `/:slug/pos`.
- Seguridad real en `/r/settings`: cambio de contraseña y enrolamiento/verificación 2FA (TOTP) mediante Supabase Auth MFA.
- Exportación contable CSV con cuentas PUC para Siigo / Alegra en `/r/finances` (`src/lib/accountingExport.ts`).
- Webhook HMAC-SHA256 de conciliación de pagos y suscripciones (`payment-webhook`).
- Confirmaciones transaccionales por correo vía Resend en reservas y domicilios públicos (`_shared/email.ts`).
- Observabilidad ligera de errores en cliente con soporte opcional de Sentry DSN (`src/lib/errorReporting.ts`).
- Pruebas SQL RLS multi-tenant con dos restaurantes independientes (`supabase/tests/sql/multi_tenant_rls.test.sql`).

### Cambiado
- Consolidación de las migraciones `drizzle/migrations/0000..0003` en `supabase/migrations/20261130020000_consolidate_drizzle_rls.sql`.
- Portabilidad del gateway de IA mediante `AI_GATEWAY_URL` y `AI_GATEWAY_API_KEY` (con fallback a Lovable) y mensaje de error 402 neutro.
- `send-push-notification` implementa envío real con `web-push` cuando existen llaves VAPID y responde `503` claro si no están configuradas.
- Sincronización de `package-lock.json`, eliminación de `bun.lock`, dependencias sin uso (`i18next*`) y código legado con datos ficticios (`src/pages/Dashboard.tsx`, `src/components/dashboard/mockData.ts`).

### Seguridad
- Cierre de vulnerabilidad IDOR cross-tenant en `ai-proactive-alerts` mediante `resolveRestaurantOwner`.
- Resolución multi-tenant (`team_owner_ids`) en `copilot-chat` y `pos-payment-processor`, y validación estricta de permisos de módulo en `pos-close-session` y `pos-ai-suggest`.
- Extensión de cuotas diarias de IA (`_shared/ai-quota.ts`) a todas las funciones edge de IA, con límites estrictos para las cuentas públicas de `/demo`.

## [0.9.0] — 2026-11-14

### Agregado
- Alta guiada: del registro a sitio, carta y reservas publicados en cuatro pasos (C-07).
- Cajeros entran al POS con PIN sin correo propio; la auditoría guarda su nombre (C-05).
- Domicilio desde el sitio con pago contraentrega (C-09).
- Inscripción al programa de fidelidad desde el sitio, con autorización de datos (C-14).
- Alertas diarias de ventas e inventario, por correo y en el panel (C-10).
- Chequeo de salud `GET /functions/v1/health` (B-13).
- Integración continua en GitHub Actions (B-10).

### Cambiado
- Portada, /about y metadatos sin promesas que el producto no cumple (C-01).
- Ecosistema, módulos huérfanos y Rappi apagados con interruptores (C-02 a C-04).
- La base se reconstruye desde el repositorio: línea base, crons y seed separados (B-04).
- Canonical y Open Graph con restrowizard.co (B-18).
- npm como único gestor; Node 22 (B-12).

### Seguridad
- Accesos anónimos cerrados, lealtad pública cerrada, límite de intentos de PIN (B-01, B-02, B-08, B-33).
- Llaves privadas de pasarelas cifradas en Vault (B-07).
- Límite de pedidos web y Rappi activo solo con secreto de webhook (B-14).
- Content-Security-Policy y bloqueo de incrustación (B-15).
- Topes de IA en el copiloto (B-25).
- Dependencias de producción sin hallazgos críticos (B-16, parcial).
