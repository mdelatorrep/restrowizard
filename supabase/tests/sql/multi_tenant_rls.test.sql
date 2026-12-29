-- B-11: Pruebas RLS multi-tenant con dos restaurantes independientes +
-- verificación de las políticas consolidadas de drizzle/migrations y Vault DIAN.
BEGIN;

DO $$
DECLARE
  v_owner_a uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  v_owner_b uuid := 'bbbbbbbb-0000-4000-8000-000000000002';
  v_dian_id uuid;
  v_dian_masked text;
  v_cnt integer;
BEGIN
  -- 1. Crear dos usuarios dueños aislados
  INSERT INTO auth.users (id, email) VALUES (v_owner_a, 'tenant.a@test.local') ON CONFLICT (id) DO NOTHING;
  INSERT INTO auth.users (id, email) VALUES (v_owner_b, 'tenant.b@test.local') ON CONFLICT (id) DO NOTHING;

  -- 2. Sembrar registros privados para Tenant A
  INSERT INTO public.inventory_items (user_id, item_name, category, unit, current_stock, reorder_point, unit_cost)
  VALUES (v_owner_a, 'Lomo Secreto A', 'Carnes', 'kg', 10, 3, 45000);

  INSERT INTO public.restaurant_subscriptions (user_id, plan_id, status)
  VALUES (v_owner_a, 'pro', 'active');

  INSERT INTO public.dian_fiscal_configs (user_id, nit, legal_name, provider, api_key)
  VALUES (v_owner_a, '900123456', 'Restaurante A SAS', 'alegra', 'sk_dian_live_SECRET9876')
  RETURNING id, api_key INTO v_dian_id, v_dian_masked;

  -- Verificar enmascaramiento y descifrado Vault DIAN
  IF v_dian_masked <> '••••9876' THEN
    RAISE EXCEPTION 'DIAN api_key no fue enmascarada: %', v_dian_masked;
  END IF;
  IF public.dian_provider_api_key(v_dian_id) <> 'sk_dian_live_SECRET9876' THEN
    RAISE EXCEPTION 'DIAN api_key no se descifró correctamente desde Vault';
  END IF;

  INSERT INTO public.electronic_invoices (user_id, prefix, consecutive, invoice_number, total, status)
  VALUES (v_owner_a, 'FE', 1, 'FE-1', 120000, 'sandbox');

  -- 3. Sembrar preregistro de growth (no legible por anon ni por usuarios normales)
  INSERT INTO public.growth_preregistrations (email, interest_type)
  VALUES ('privado.test@example.com', 'investor');
END $$;

-- 4. Como Tenant B (authenticated), NO debe poder ver datos de Tenant A ni descifrar llaves DIAN
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true);

DO $$
DECLARE v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.inventory_items WHERE item_name = 'Lomo Secreto A';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Tenant B leyó inventory_items de Tenant A (% filas)', v_cnt; END IF;

  SELECT count(*) INTO v_cnt FROM public.restaurant_subscriptions WHERE user_id = 'aaaaaaaa-0000-4000-8000-000000000001';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Tenant B leyó suscripción de Tenant A (% filas)', v_cnt; END IF;

  SELECT count(*) INTO v_cnt FROM public.dian_fiscal_configs WHERE nit = '900123456';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Tenant B leyó config DIAN de Tenant A (% filas)', v_cnt; END IF;

  SELECT count(*) INTO v_cnt FROM public.electronic_invoices WHERE invoice_number = 'FE-1';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Tenant B leyó factura electrónica de Tenant A (% filas)', v_cnt; END IF;

  SELECT count(*) INTO v_cnt FROM public.growth_preregistrations WHERE email = 'privado.test@example.com';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Usuario normal leyó growth_preregistrations (% filas)', v_cnt; END IF;

  -- Tenant B no puede invocar dian_provider_api_key
  BEGIN
    PERFORM public.dian_provider_api_key(gen_random_uuid());
    RAISE EXCEPTION 'authenticated pudo ejecutar dian_provider_api_key';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- 5. Como Tenant A (authenticated), SÍ debe poder leer sus propios registros
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);

DO $$
DECLARE v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.inventory_items WHERE item_name = 'Lomo Secreto A';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'Tenant A no pudo leer su propio inventario'; END IF;

  SELECT count(*) INTO v_cnt FROM public.dian_fiscal_configs WHERE nit = '900123456';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'Tenant A no pudo leer su propia config DIAN'; END IF;

  SELECT count(*) INTO v_cnt FROM public.electronic_invoices WHERE invoice_number = 'FE-1';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'Tenant A no pudo leer su propia factura electrónica'; END IF;

  SELECT count(*) INTO v_cnt FROM public.subscription_plans WHERE is_active = true;
  IF v_cnt < 3 THEN RAISE EXCEPTION 'No se sembraron los 3 planes de suscripción'; END IF;
END $$;

-- 6. Como anon, verificar políticas públicas consolidadas (count ok, filas bloqueadas, helper de tracks ok)
RESET ROLE;
SET LOCAL ROLE anon;

DO $$
DECLARE v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.growth_preregistrations;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'anon leyó filas de growth_preregistrations'; END IF;

  IF public.get_growth_preregistration_count() < 1 THEN
    RAISE EXCEPTION 'get_growth_preregistration_count falló para anon';
  END IF;

  -- Helper acotado para learning_track_courses ejecutable por anon
  PERFORM public.is_published_track_course(gen_random_uuid(), gen_random_uuid());

  -- Planes activos legibles por anon
  SELECT count(*) INTO v_cnt FROM public.subscription_plans;
  IF v_cnt < 3 THEN RAISE EXCEPTION 'anon no pudo leer planes activos'; END IF;

  -- Drizzle 0004: anon NO puede leer loyalty_tiers directamente
  SELECT count(*) INTO v_cnt FROM public.loyalty_tiers;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'anon leyó filas de loyalty_tiers'; END IF;

  -- Drizzle 0004: anon NO tiene permiso SELECT sobre contact_email de service_providers
  BEGIN
    PERFORM contact_email FROM public.service_providers LIMIT 1;
    RAISE EXCEPTION 'anon pudo leer contact_email de service_providers';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Drizzle 0004: anon SÍ puede leer columnas públicas de service_providers
  PERFORM id, name, city FROM public.service_providers LIMIT 1;
END $$;

ROLLBACK;
\echo 'ok multi_tenant_rls'
