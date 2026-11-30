# LATAM fase 1: perfil de país — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada restaurante tiene un país (CO, MX, PE, AR) del que salen su moneda, formato, huso horario, impuestos y módulos visibles, sin que nada cambie para los restaurantes colombianos.

**Architecture:** Un catálogo de perfiles en TypeScript (`src/config/countryProfiles.ts`) es la fuente de verdad. El restaurante guarda `country_code`, `currency` y `timezone` en `restaurant_businesses` (para que SQL y edge functions los lean sin el catálogo). En el front, un provider carga esa fila y fija una configuración regional de módulo (`src/lib/regional.ts`) que leen `formatCurrency` y `businessDay`, así las ~43 pantallas que ya llaman `formatCurrency(x)` se adaptan sin tocarse. Un dueño tiene un solo país, por eso una configuración global por sesión es suficiente.

**Tech Stack:** React 18 + TypeScript, Vitest + Testing Library, Supabase (Postgres 17, migraciones SQL, pruebas en `supabase/tests/sql`), edge functions Deno.

**Spec:** `docs/superpowers/specs/2026-11-30-latam-perfil-pais-design.md`

**Fases siguientes (planes aparte, después de esta):**
- Fase 2: entrada de datos sin POS (cierre diario, venta manual en el P&L, importar ventas y compras, `invoice-ocr` con la moneda del perfil, último precio por fecha de compra).
- Fase 3: inventario y costo de comida (crear/cargar inventario, conteo guiado, costo de comida en tres niveles, P&L/dashboard/copiloto con porcentajes primero).

## Global Constraints

- Países soportados: `CO`, `MX`, `PE`, `AR`. Monedas: `COP`, `MXN`, `PEN`, `ARS`. Locales: `es-CO`, `es-MX`, `es-PE`, `es-AR`.
- Husos: `America/Bogota`, `America/Mexico_City`, `America/Lima`, `America/Argentina/Buenos_Aires`. Ninguno tiene horario de verano hoy.
- Día operativo = fecha local del restaurante de (instante − 6 h). El corte de 6 h no cambia.
- Restaurantes existentes y cualquier restaurante sin fila o sin país = `CO`.
- Fuera de `CO` se ocultan: POS (y lo que depende de él), facturación electrónica, Rappi e impoconsumo.
- Anti-meta: un restaurante `CO` no ve ningún cambio de cifras, día operativo, POS ni facturación.
- Un dueño, un país (no hay restaurantes del mismo dueño en dos países).
- La demo (`seed_demo_restaurant`, `_demo_*`, `demo_tick`) es colombiana y sigue en Bogotá: no se toca.
- Tasas de impuestos: verificadas contra la fuente oficial de cada país (DIAN, SAT, SUNAT, ARCA) al implementar, con la URL en un comentario.
- Plantilla de PR del repo: `npm test`, `npm run typecheck`, migración nueva con prueba en `supabase/tests/sql/`, `scripts/db-verify.sh` en verde.

## Review Focus

1. **Restaurante colombiano** con datos reales: el día operativo, los formatos y las cifras de finanzas/alertas deben ser idénticos a antes → Task 2 (pruebas de `businessDay` sin cambios), Task 3 (diff de cuerpos SQL: solo cambia el literal de zona).
2. **Enlace viejo a una pantalla oculta** (alerta con `action_url = '/r/pos-reports'`, marcador, botón del dashboard) abierto por un restaurante `MX` → redirige al dashboard, sin pantalla en blanco ni error → Task 5.
3. **Usuario sin fila en `restaurant_businesses`** (a mitad del onboarding) o consultor sin cliente activo → perfil `CO`, sin errores → Task 4.
4. **Cambio de país en Ajustes** con datos existentes → país, moneda y huso cambian juntos (nunca MXN con hora de Bogotá) y se pide confirmación → Task 7.
5. **Alertas diarias en México**: a las 6:50 UTC−5 fijas, en Ciudad de México son las 5:50, antes del corte, y la alerta saldría del día equivocado → Task 3 (generación por hora local).

---

### Task 1: Catálogo de perfiles de país

**Files:**
- Create: `src/config/countryProfiles.ts`
- Test: `src/config/countryProfiles.test.ts`
- Modify: `src/hooks/useBusinessTaxConfig.ts:6-11` (ampliar `TaxConfig['type']`)

**Interfaces:**
- Produces:
  - `type CountryCode = 'CO' | 'MX' | 'PE' | 'AR'`
  - `type CountryModule = 'pos' | 'electronicInvoicing' | 'rappi' | 'impoconsumo'`
  - `interface TaxPreset { type: TaxConfig['type']; label: string; rate: number /* fracción, 0.19 */ }`
  - `interface CountryProfile { code: CountryCode; name: string; currency: 'COP'|'MXN'|'PEN'|'ARS'; locale: string; timeZone: string; taxPresets: TaxPreset[]; purchaseTaxCreditable: boolean; modules: Record<CountryModule, boolean> }`
  - `COUNTRY_PROFILES: readonly CountryProfile[]` (orden: CO, MX, PE, AR)
  - `getCountryProfile(code: string | null | undefined): CountryProfile` (desconocido o vacío → CO)
  - `isModuleAvailable(profile: CountryProfile, module: CountryModule): boolean`
  - `businessCountryFields(code: CountryCode): { country: string; country_code: CountryCode; currency: string; timezone: string }` (las cuatro columnas de `restaurant_businesses`, siempre juntas)
  - `TaxConfig['type']` pasa a `'iva' | 'impoconsumo' | 'igv' | 'exento'`

- [ ] **Step 1: Write the failing test** (`countryProfiles.test.ts`)

```ts
it('CO conserva los presets actuales de POSTaxSettings', () => {
  const co = getCountryProfile('CO');
  expect(co.taxPresets).toEqual(expect.arrayContaining([
    { type: 'exento', label: 'Exento', rate: 0 },
    { type: 'iva', label: 'IVA 19%', rate: 0.19 },
    { type: 'impoconsumo', label: 'Impoconsumo 8%', rate: 0.08 },
  ]));
});
it('desconocido, null y vacío caen en CO', () => {
  for (const c of ['BR', null, undefined, '']) expect(getCountryProfile(c).code).toBe('CO');
});
it('solo CO tiene POS, facturación electrónica, Rappi e impoconsumo', () => {
  for (const m of ['pos', 'electronicInvoicing', 'rappi', 'impoconsumo'] as const) {
    expect(isModuleAvailable(getCountryProfile('CO'), m)).toBe(true);
    for (const c of ['MX', 'PE', 'AR']) expect(isModuleAvailable(getCountryProfile(c), m)).toBe(false);
  }
});
it('ningún preset fuera de CO es impoconsumo', () => {
  for (const c of ['MX', 'PE', 'AR']) expect(getCountryProfile(c).taxPresets.some(p => p.type === 'impoconsumo')).toBe(false);
});
it('businessCountryFields devuelve las cuatro columnas coherentes', () => {
  expect(businessCountryFields('MX')).toEqual({ country: 'México', country_code: 'MX', currency: 'MXN', timezone: 'America/Mexico_City' });
  expect(businessCountryFields('AR')).toEqual({ country: 'Argentina', country_code: 'AR', currency: 'ARS', timezone: 'America/Argentina/Buenos_Aires' });
});
it('purchaseTaxCreditable: CO false; MX, PE, AR true', () => {
  expect(getCountryProfile('CO').purchaseTaxCreditable).toBe(false);
  for (const c of ['MX', 'PE', 'AR']) expect(getCountryProfile(c).purchaseTaxCreditable).toBe(true);
});
```

- [ ] **Step 2: Run** `npx vitest run src/config/countryProfiles.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3: Implement** `src/config/countryProfiles.ts` con los valores de Global Constraints. Nombres: `Colombia`, `México`, `Perú`, `Argentina`. Presets (todos con `exento` primero): MX `IVA 16%` 0.16; PE `IGV 18%` 0.18 y, si SUNAT confirma un régimen reducido vigente para restaurantes, un segundo preset `igv` con esa tasa y etiqueta con el %; AR `IVA 21%` 0.21. Verificar cada tasa en la fuente oficial y dejar la URL en un comentario sobre el preset. Ampliar el tipo en `useBusinessTaxConfig.ts`.
- [ ] **Step 4: Run** el test → PASS; `npm run typecheck` → sin errores.
- [ ] **Step 5: Commit** `feat(latam): catálogo de perfiles de país`

### Task 2: Configuración regional en tiempo de ejecución (moneda, formato, día operativo)

**Files:**
- Create: `src/lib/regional.ts`, `src/lib/regional.test.ts`
- Modify: `src/lib/formatCurrency.ts:45-49` (moneda por defecto), `src/lib/businessDay.ts:16-22` (offset desde la zona), `src/hooks/useSalesReports.ts:10,286` (usar la función en vez de la constante)
- Test: `src/lib/businessDay.test.ts` (agregar casos; los existentes no se tocan)

**Interfaces:**
- Consumes: `CountryProfile`, `getCountryProfile` (Task 1)
- Produces:
  - `interface RegionalSettings { currency: CurrencyCode; locale: string; timeZone: string }`
  - `setRegionalSettings(s: RegionalSettings): void`, `getRegionalSettings(): RegionalSettings` (inicial = perfil CO)
  - `regionalFromProfile(p: CountryProfile): RegionalSettings`
  - `formatNumber(n: number, opts?: Intl.NumberFormatOptions): string` y `formatDate(d: Date | string, opts?: Intl.DateTimeFormatOptions): string` con el locale activo
  - `formatCurrency(value, currency?: CurrencyCode, opts?)`: sin `currency`, usa `getRegionalSettings().currency`
  - `businessUtcOffsetHours(): number` en `businessDay.ts` (reemplaza a la constante exportada `BUSINESS_UTC_OFFSET_HOURS`)

- [ ] **Step 1: Write the failing tests**

```ts
// regional.test.ts  (afterEach: setRegionalSettings(regionalFromProfile(getCountryProfile('CO'))))
it('por defecto formatea como hoy (COP)', () => {
  expect(formatCurrency(18000)).toBe(new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(18000));
});
it('con perfil PE usa soles y 2 decimales', () => {
  setRegionalSettings(regionalFromProfile(getCountryProfile('PE')));
  expect(formatCurrency(10)).toMatch(/S\/\s?10\.00/);
});
it('una moneda explícita sigue mandando', () => {
  setRegionalSettings(regionalFromProfile(getCountryProfile('MX')));
  expect(formatCurrency(12.5, 'USD')).toBe('$12.50');
});
// businessDay.test.ts (nuevos)
it('en Buenos Aires las 10:00 UTC ya son el día nuevo (7:00 local)', () => {
  setRegionalSettings(regionalFromProfile(getCountryProfile('AR')));
  expect(businessDayOf('2026-11-30T10:00:00Z')).toBe('2026-11-30');
});
it('en Bogotá las 10:00 UTC siguen siendo el día anterior (5:00 local)', () => {
  expect(businessDayOf('2026-11-30T10:00:00Z')).toBe('2026-11-29');
});
it('en Ciudad de México el día empieza a las 12:00 UTC', () => {
  setRegionalSettings(regionalFromProfile(getCountryProfile('MX')));
  expect(businessDayStartIso('2026-11-30')).toBe('2026-11-30T12:00:00.000Z');
});
```

- [ ] **Step 2: Run** `npx vitest run src/lib` → los nuevos FAIL, los existentes de `businessDay` PASS.
- [ ] **Step 3: Implement.** `regional.ts` guarda el estado en una variable de módulo. En `businessDay.ts`, el offset sale de `getRegionalSettings().timeZone` con `Intl.DateTimeFormat(..., { timeZone, timeZoneName: 'longOffset' })` calculado al llamar (barato y sin caché inválida). `SHIFT_MS` pasa a ser una función. `useSalesReports.ts:286` usa `businessUtcOffsetHours()`.
- [ ] **Step 4: Run** `npx vitest run` (toda la suite) → PASS, incluidos los 6 casos existentes de `businessDay.test.ts` sin modificarlos.
- [ ] **Step 5: Commit** `feat(latam): moneda, formato y día operativo según el país`

### Task 3: Base de datos: país, huso horario y funciones por zona

**Files:**
- Create: `supabase/migrations/20261130120000_latam_perfil_pais.sql`
- Create: `supabase/tests/sql/latam_perfil_pais.test.sql`
- Modify: `src/integrations/supabase/types.ts` (columnas nuevas de `restaurant_businesses`)

**Interfaces:**
- Produces (SQL):
  - Columnas en `restaurant_businesses`: `country_code text NOT NULL DEFAULT 'CO'` (CHECK en CO/MX/PE/AR), `currency text NOT NULL DEFAULT 'COP'` (CHECK en COP/MXN/PEN/ARS), `timezone text NOT NULL DEFAULT 'America/Bogota'` (CHECK en las 4 zonas).
  - `public.owner_timezone(p_owner uuid) RETURNS text STABLE`: zona del primer negocio del dueño (`ORDER BY created_at LIMIT 1`), `'America/Bogota'` si no hay.
  - `public.owner_currency_symbol(p_owner uuid) RETURNS text STABLE`: `'S/'` para PEN, `'$'` para el resto.
  - `public.business_day_of(ts timestamptz, tz text) RETURNS date IMMUTABLE`; la versión de un argumento queda igual (la usa la demo).
  - `public.generate_daily_alerts(p_day date DEFAULT NULL, p_local_hour int DEFAULT NULL)`: con `p_local_hour`, solo procesa dueños cuya hora local actual es esa; el día de cada dueño es `coalesce(p_day, business_day_of(now(), owner_timezone(uid)) - 1)`; el mensaje de caída de ventas usa `owner_currency_symbol`.

- [ ] **Step 1: Write the failing SQL test** (`latam_perfil_pais.test.sql`, mismo estilo que `c10_daily_alerts.test.sql`: `BEGIN; DO $$ … RAISE EXCEPTION … $$; ROLLBACK; \echo 'ok latam_perfil_pais'`). Asserts:
  - `business_day_of('2026-11-30 10:00+00', 'America/Bogota') = '2026-11-29'` y `business_day_of('2026-11-30 10:00+00', 'America/Argentina/Buenos_Aires') = '2026-11-30'`.
  - El negocio de la demo (`clutch-sports-bar`) tiene `country_code = 'CO'`, `currency = 'COP'`, `timezone = 'America/Bogota'`.
  - `UPDATE restaurant_businesses SET country_code = 'BR'` falla con violación de CHECK (capturar `check_violation`).
  - `owner_timezone` de un uuid sin negocio = `'America/Bogota'`.
  - Con el dueño de la demo, `generate_daily_alerts(NULL, <hora local de Bogotá actual + 1 mod 24>)` devuelve 0, y `generate_daily_alerts(NULL, <hora local actual>)` devuelve ≥ 1 (forzando el insumo bajo mínimo como en la prueba C-10).
  - Un dueño `MX`: tras `UPDATE` de su negocio a MX, `owner_currency_symbol` = `'$'`; uno `PE` = `'S/'`.
- [ ] **Step 2: Run** `DATABASE_URL=… scripts/db-verify.sh` (Postgres 17 + pgvector en Docker, ver README) → FAIL en la prueba nueva.
- [ ] **Step 3: Implement the migration.**
  1. Columnas, CHECKs, funciones auxiliares. Las filas existentes quedan en CO por los DEFAULT.
  2. `CREATE OR REPLACE` de las funciones no demo que usan `'America/Bogota'`, copiando su cuerpo vigente de la línea base y reemplazando **solo** el literal por una variable `v_tz text := public.owner_timezone(<dueño>)`: `finance_cash_flow_projection`, `finance_reconciliation`, `generate_schedule_proposal`, `compute_tip_period` (dueño del período), `public_create_reservation` (dueño del sitio por `p_slug`). Mismas firmas, mismos GRANT.
  3. `DROP FUNCTION public.generate_daily_alerts(date)` y crear la nueva firma (tomar el cuerpo de `20261114233000_c10_alertas_diarias.sql`), con los mismos REVOKE/GRANT.
  4. Reprogramar cron: `daily-alerts-generate` a `'50 * * * *'` con `SELECT public.generate_daily_alerts(NULL, 6)` y `daily-alerts-email` a `'0 * * * *'` (el envío ya es idempotente por `emailed_at`). Así Colombia sigue recibiendo a las 6:50 / 7:00 locales.
  5. No tocar `_demo_*`, `seed_demo_restaurant`, `demo_tick`, `ai_usage_bump`, `finance_materialize_recurring` ni el purge de `ai_usage_daily`.
- [ ] **Step 4: Verify CO equivalence.** Para cada función reescrita, extraer el cuerpo de la línea base y el nuevo con `pg_get_functiondef` en la base de verificación y comparar con `diff` tras sustituir `'America/Bogota'` por `v_tz`. Esperado: las únicas diferencias son la declaración de `v_tz` (y, en `generate_daily_alerts`, el filtro por hora y el símbolo).
- [ ] **Step 5: Run** `scripts/db-verify.sh` → `ok latam_perfil_pais`, `ok c10_daily_alerts` y el resto en verde. Actualizar `types.ts` con las tres columnas; `npm run typecheck` → sin errores.
- [ ] **Step 6: Commit** `feat(latam): país, moneda y huso horario por restaurante en la base`

### Task 4: Provider del perfil del restaurante

**Files:**
- Create: `src/contexts/CountryProfileContext.tsx`, `src/contexts/countryProfileRow.ts`, `src/contexts/countryProfileRow.test.ts`
- Modify: `src/layouts/AppLayout.tsx:30` (envolver dentro de `BrandThemeProvider`)

**Interfaces:**
- Consumes: `getCountryProfile`, `isModuleAvailable` (Task 1); `setRegionalSettings`, `regionalFromProfile` (Task 2); columnas de Task 3; `useDataUserId` (existente).
- Produces:
  - `profileFromBusinessRow(row: { country_code?: string | null } | null): CountryProfile`
  - `CountryProfileProvider({ children })`: consulta `restaurant_businesses` (`country_code`) del dueño de `useDataUserId` con `order('created_at').limit(1).maybeSingle()`, llama `setRegionalSettings(regionalFromProfile(profile))` **antes** de renderizar los hijos y muestra el loader existente mientras carga.
  - `useCountryProfile(): { profile: CountryProfile; isModuleAvailable: (m: CountryModule) => boolean }`; fuera del provider devuelve CO (no lanza).
  - Query key nueva en `src/lib/queryKeys.ts`: `qk.business.countryProfile(userId)`.

- [ ] **Step 1: Write the failing test**: `profileFromBusinessRow(null).code === 'CO'`, `profileFromBusinessRow({ country_code: null }).code === 'CO'`, `profileFromBusinessRow({ country_code: 'PE' }).currency === 'PEN'`; render de un componente que usa `useCountryProfile()` sin provider → muestra `CO`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**. Con error de consulta, usar CO y registrar con `logger`.
- [ ] **Step 4: Run** `npx vitest run src/contexts` → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit** `feat(latam): provider del perfil de país del restaurante`

### Task 5: Ocultar módulos por país

**Files:**
- Create: `src/components/guards/CountryGate.tsx`, `src/components/guards/CountryGate.test.tsx`
- Modify: `src/App.tsx:262-264,271,278` y las rutas `orders`, `kitchen`; `src/components/navigation/AppSidebar.tsx:80-90` (campo nuevo) y los ítems de POS, pedidos, cocina, reportes POS, auditoría POS, Rappi, facturación electrónica; `src/components/pos/POSTaxSettings.tsx:11-15,60-61` (presets del perfil)

**Interfaces:**
- Consumes: `useCountryProfile` (Task 4), `CountryModule` (Task 1)
- Produces:
  - `CountryGate({ module: CountryModule; children; redirectTo?: string = '/r/dashboard' })`
  - Ítem de menú con `countryModule?: CountryModule`; función pura exportada `visibleForCountry<T extends { countryModule?: CountryModule }>(items: T[], profile: CountryProfile): T[]`

Mapa de rutas → módulo: `pos`, `pos-reports`, `pos-audit`, `orders`, `kitchen` → `pos`; `electronic-invoicing` → `electronicInvoicing`; `integrations/rappi` → `rappi` (además de su `FeatureGate` actual, por fuera de él). `POSTaxSettings` lista las opciones de `profile.taxPresets` en vez de `TAX_PRESETS` fijo.

- [ ] **Step 1: Write the failing tests**: con un provider de prueba en `MX`, `<MemoryRouter initialEntries={['/r/pos-reports']}>` con `CountryGate module="pos"` termina en `/r/dashboard`; en `CO` renderiza a los hijos. `visibleForCountry` quita los ítems con `countryModule: 'pos'` para `MX` y los conserva para `CO`. `POSTaxSettings` en `MX` no ofrece "Impoconsumo".
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** `npx vitest run` → PASS. Revisar en el navegador (demo, que es CO) que el menú no cambió.
- [ ] **Step 5: Commit** `feat(latam): ocultar POS, facturación electrónica y Rappi fuera de Colombia`

### Task 6: Quitar el formato colombiano fijo

**Files:**
- Modify: los archivos que contienen `'es-CO'` o `currency: 'COP'` fijos (lista con el comando del Step 1), por ejemplo `src/components/menus/MenuItemBasicTab.tsx:93`, `src/pages/restaurant/Invoices.tsx:119`, `src/components/finances/integral/*.tsx`, `src/pages/restaurant/Marketing.tsx`, `src/lib/marketing/contentGenerator.ts`, `src/lib/enumLabels.ts`

**Interfaces:**
- Consumes: `formatCurrency`, `formatNumber`, `formatDate`, `getRegionalSettings` (Task 2)

- [ ] **Step 1: Listar** con `grep -rnE "'es-CO'|\"es-CO\"|currency: 'COP'|'COP'\)" src --include=*.ts --include=*.tsx | grep -vE "regional|countryProfiles|formatCurrency.ts|data/constants.ts|existingBusinessHelpers|\.test\."`. Guardar el número inicial.
- [ ] **Step 2: Reemplazar** cada caso por `formatCurrency` / `formatNumber` / `formatDate` sin moneda ni locale explícitos. Donde el dato trae su propia moneda (p. ej. `Invoices.tsx` con `ccy`), pasarla: `formatCurrency(n, ccy as CurrencyCode)`. Las pantallas del POS (`pos-standalone`, `pos`) también se cambian: con CO el resultado es idéntico.
- [ ] **Step 3: Run** el grep del Step 1 → sin resultados. `npm test`, `npm run typecheck`, `npx eslint` sobre los archivos cambiados → limpios.
- [ ] **Step 4: Commit** `refactor(latam): formato de moneda y fechas según el país del restaurante`

### Task 7: Elegir el país (onboarding y Ajustes)

**Files:**
- Modify: `src/components/onboarding/existing-steps/StepLocation.tsx:6,33` (solo los 4 perfiles), `src/components/onboarding/ExistingBusinessOnboarding.tsx:50,86-95` (guardar `businessCountryFields`), `src/pages/restaurant/Settings.tsx:56,97,154,312-313` (select en vez de texto libre)
- Test: `src/components/onboarding/existingBusinessHelpers.test.ts` o uno nuevo junto a `StepLocation`

**Interfaces:**
- Consumes: `COUNTRY_PROFILES`, `businessCountryFields` (Task 1); `qk.business.countryProfile` (Task 4)

- [ ] **Step 1: Write the failing tests**: `StepLocation` ofrece exactamente Colombia, México, Perú y Argentina, con Colombia por defecto. El insert del onboarding (mock de supabase) recibe `country_code`, `currency` y `timezone` coherentes para `PE`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**. En Ajustes, cambiar de país abre un `AlertDialog` ("Cambiarás moneda, formato y horario de todo el restaurante…"). Al confirmar, guardar las cuatro columnas en un solo `update` e invalidar `qk.business.countryProfile` y `qk.business.taxConfig`. Si el país nuevo no tiene el tipo de impuesto actual (p. ej. impoconsumo → MX), dejar `tax_config` en `exento` y avisar que lo revise.
- [ ] **Step 4: Run** `npx vitest run` → PASS. En el navegador: cambiar un restaurante de prueba a México → el menú pierde POS, los montos salen en formato MXN; volver a Colombia → todo como antes.
- [ ] **Step 5: Commit** `feat(latam): elegir el país del restaurante en onboarding y ajustes`

### Task 8: Copiloto con el contexto del país, documentación y cierre

**Files:**
- Create: `supabase/functions/_shared/regional-prompt.ts`
- Modify: `supabase/functions/copilot-chat/index.ts:88-92`, `CHANGELOG.md`, `docs/referencia/modulos.md` (sección de módulos por país)

**Interfaces:**
- Produces: `regionalPrompt(row: { country_code: string; currency: string; timezone: string } | null): string`. Sin fila → texto de CO.

- [ ] **Step 1: Implement** `regionalPrompt`: devuelve, en español, "Contexto regional: el restaurante está en {país}. Expresa todos los montos en {moneda} ({código}). La hora local es la de {zona}. Al comparar períodos, razona primero en porcentajes (prime cost %, food cost %, labor cost %), porque los montos nominales pueden engañar con la inflación." En `copilot-chat`, leer `country_code, currency, timezone` del primer negocio del dueño (mismo `uid` que usan las herramientas) y concatenar el resultado a `system`.
- [ ] **Step 2: Verify** con `deno check supabase/functions/copilot-chat/index.ts` si Deno está disponible; si no, desplegar en el entorno de pruebas y preguntar "¿cuánto vendí ayer?" con un restaurante MX (respuesta en MXN) y con la demo CO (respuesta en COP, como antes).
- [ ] **Step 3: Docs**: entrada en `CHANGELOG.md` y en `docs/referencia/modulos.md`, explicando cómo agregar un país (perfil en `countryProfiles.ts`, valor en los CHECK de la migración, huso).
- [ ] **Step 4: Full check** `npm test && npm run typecheck && npm run build` y `scripts/db-verify.sh` → todo en verde.
- [ ] **Step 5: Commit** `feat(latam): copiloto con moneda y huso del país; documentación`
