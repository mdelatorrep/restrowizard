-- Base para suscripciones SaaS (C-11) y Facturación Electrónica DIAN (C-08).
-- Incluye almacenamiento cifrado en Vault para la llave del proveedor DIAN
-- (mismo patrón que B-07 para pasarelas de pago) y RLS multi-tenant con team_owner_ids.

-- ═══════════════════════════════════════════════════════════════
-- 1. PLANES Y SUSCRIPCIONES SAAS (C-11)
-- ═══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL,
  price_monthly_cop integer NOT NULL CHECK (price_monthly_cop >= 0),
  price_yearly_cop integer NOT NULL CHECK (price_yearly_cop >= 0),
  max_team_members integer NOT NULL DEFAULT 5,
  max_ai_requests_daily integer NOT NULL DEFAULT 40,
  includes_dian boolean NOT NULL DEFAULT false,
  includes_pos boolean NOT NULL DEFAULT true,
  includes_copilot boolean NOT NULL DEFAULT true,
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read active subscription plans" ON public.subscription_plans;
CREATE POLICY "Anyone can read active subscription plans"
  ON public.subscription_plans FOR SELECT TO anon, authenticated
  USING (is_active = true);

INSERT INTO public.subscription_plans
  (id, name, description, price_monthly_cop, price_yearly_cop, max_team_members, max_ai_requests_daily, includes_dian, includes_pos, includes_copilot, features, sort_order)
VALUES
  (
    'starter',
    'Esencial',
    'Para restaurantes y cafés independientes que están ordenando su operación.',
    149000, 1490000, 8, 30, false, true, true,
    '["POS + pantalla de cocina (KDS)", "Recetas, inventario y alertas diarias", "Sitio web con carta, reservas y domicilios", "Hasta 8 usuarios del equipo", "30 consultas diarias de IA"]'::jsonb,
    1
  ),
  (
    'pro',
    'Operación Pro',
    'Control financiero completo, facturación DIAN y copiloto IA para operar con margen.',
    299000, 2990000, 30, 120, true, true, true,
    '["Todo lo del plan Esencial", "Centro financiero: P&L, prime cost, flujo de caja y conciliación", "Facturación electrónica DIAN (conector de proveedor autorizado)", "OCR de facturas de proveedores con IA", "Hasta 30 usuarios y 120 consultas diarias de IA"]'::jsonb,
    2
  ),
  (
    'scale',
    'Multi-turno / Grupo',
    'Operaciones de alto volumen con soporte prioritario y límites extendidos de IA.',
    549000, 5490000, 100, 400, true, true, true,
    '["Todo lo del plan Operación Pro", "Hasta 100 usuarios del equipo y roles personalizados", "400 consultas diarias de IA y alertas proactivas", "Exportación contable Siigo / Alegra", "Soporte prioritario y acompañamiento de onboarding"]'::jsonb,
    3
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_monthly_cop = EXCLUDED.price_monthly_cop,
  price_yearly_cop = EXCLUDED.price_yearly_cop,
  max_team_members = EXCLUDED.max_team_members,
  max_ai_requests_daily = EXCLUDED.max_ai_requests_daily,
  includes_dian = EXCLUDED.includes_dian,
  features = EXCLUDED.features,
  sort_order = EXCLUDED.sort_order;

CREATE TABLE IF NOT EXISTS public.restaurant_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  plan_id text NOT NULL REFERENCES public.subscription_plans(id) DEFAULT 'starter',
  billing_cycle text NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'yearly')),
  status text NOT NULL DEFAULT 'trial' CHECK (status IN ('trial', 'active', 'past_due', 'cancelled')),
  trial_ends_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  payment_provider text,
  external_customer_id text,
  external_subscription_id text,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.restaurant_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant can read own subscription" ON public.restaurant_subscriptions;
CREATE POLICY "Tenant can read own subscription"
  ON public.restaurant_subscriptions FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR user_id IN (SELECT public.team_owner_ids(ARRAY['settings', 'finances'], 'read'))
  );

DROP POLICY IF EXISTS "Owner can insert own trial subscription" ON public.restaurant_subscriptions;
CREATE POLICY "Owner can insert own trial subscription"
  ON public.restaurant_subscriptions FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND status = 'trial');

DROP POLICY IF EXISTS "Owner can update own subscription preferences" ON public.restaurant_subscriptions;
CREATE POLICY "Owner can update own subscription preferences"
  ON public.restaurant_subscriptions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ═══════════════════════════════════════════════════════════════
-- 2. FACTURACIÓN ELECTRÓNICA DIAN (C-08)
-- ═══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.dian_fiscal_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  nit text NOT NULL,
  dv text,
  legal_name text NOT NULL,
  tax_regime text NOT NULL DEFAULT 'responsable_impoconsumo'
    CHECK (tax_regime IN ('responsable_iva', 'no_responsable_iva', 'responsable_impoconsumo', 'regimen_simple')),
  provider text NOT NULL DEFAULT 'sandbox'
    CHECK (provider IN ('sandbox', 'facturatech', 'alegra', 'siigo', 'tusfacturas', 'carvajal')),
  is_sandbox boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT false,
  resolution_number text,
  prefix text NOT NULL DEFAULT 'FE',
  range_from integer NOT NULL DEFAULT 1 CHECK (range_from >= 1),
  range_to integer NOT NULL DEFAULT 10000 CHECK (range_to >= range_from),
  current_number integer NOT NULL DEFAULT 0 CHECK (current_number >= 0),
  resolution_valid_from date,
  resolution_valid_to date,
  software_id text,
  api_endpoint text,
  api_key text,
  api_key_secret_id uuid,
  auto_emit_on_pos_payment boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.dian_fiscal_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant can view dian config" ON public.dian_fiscal_configs;
CREATE POLICY "Tenant can view dian config"
  ON public.dian_fiscal_configs FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR user_id IN (SELECT public.team_owner_ids(ARRAY['electronic_invoicing', 'pos', 'settings'], 'read'))
  );

DROP POLICY IF EXISTS "Tenant can manage dian config" ON public.dian_fiscal_configs;
CREATE POLICY "Tenant can manage dian config"
  ON public.dian_fiscal_configs FOR ALL TO authenticated
  USING (
    auth.uid() = user_id
    OR user_id IN (SELECT public.team_owner_ids(ARRAY['electronic_invoicing', 'settings'], 'write'))
  )
  WITH CHECK (
    auth.uid() = user_id
    OR user_id IN (SELECT public.team_owner_ids(ARRAY['electronic_invoicing', 'settings'], 'write'))
  );

CREATE OR REPLACE FUNCTION public.tg_dian_api_key_vault()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_plain text := NEW.api_key;
BEGIN
  IF v_plain IS NULL OR v_plain = '' OR v_plain LIKE '••••%' THEN
    IF TG_OP = 'UPDATE' AND (v_plain IS NULL OR v_plain = '') AND OLD.api_key_secret_id IS NOT NULL THEN
      NEW.api_key := OLD.api_key;
      NEW.api_key_secret_id := OLD.api_key_secret_id;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.api_key_secret_id IS NOT NULL THEN
    PERFORM vault.update_secret(OLD.api_key_secret_id, v_plain);
    NEW.api_key_secret_id := OLD.api_key_secret_id;
  ELSE
    NEW.api_key_secret_id := vault.create_secret(
      v_plain,
      'dian_' || NEW.id::text,
      'Llave API proveedor DIAN ' || NEW.provider
    );
  END IF;

  NEW.api_key := '••••' || right(v_plain, 4);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_dian_api_key_vault() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS aa_dian_api_key_vault ON public.dian_fiscal_configs;
CREATE TRIGGER aa_dian_api_key_vault
  BEFORE INSERT OR UPDATE ON public.dian_fiscal_configs
  FOR EACH ROW EXECUTE FUNCTION public.tg_dian_api_key_vault();

DROP TRIGGER IF EXISTS a_assign_owner_dian_fiscal_configs ON public.dian_fiscal_configs;
CREATE TRIGGER a_assign_owner_dian_fiscal_configs
  BEFORE INSERT ON public.dian_fiscal_configs
  FOR EACH ROW EXECUTE FUNCTION public.assign_team_owner_user_id();

CREATE OR REPLACE FUNCTION public.dian_provider_api_key(p_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, vault
AS $$
  SELECT s.decrypted_secret
  FROM public.dian_fiscal_configs c
  JOIN vault.decrypted_secrets s ON s.id = c.api_key_secret_id
  WHERE c.id = p_id;
$$;
REVOKE ALL ON FUNCTION public.dian_provider_api_key(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dian_provider_api_key(uuid) TO service_role;

CREATE TABLE IF NOT EXISTS public.electronic_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  order_id uuid REFERENCES public.restaurant_orders(id) ON DELETE SET NULL,
  document_type text NOT NULL DEFAULT 'pos_equivalent'
    CHECK (document_type IN ('invoice', 'pos_equivalent', 'credit_note', 'debit_note')),
  prefix text NOT NULL,
  consecutive integer NOT NULL,
  invoice_number text NOT NULL,
  customer_name text NOT NULL DEFAULT 'Consumidor Final',
  customer_doc_type text NOT NULL DEFAULT 'CC',
  customer_doc_number text NOT NULL DEFAULT '222222222222',
  customer_email text,
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  tax_amount numeric(14,2) NOT NULL DEFAULT 0,
  tip_amount numeric(14,2) NOT NULL DEFAULT 0,
  total numeric(14,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'COP',
  provider text NOT NULL DEFAULT 'sandbox',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'accepted', 'rejected', 'sandbox')),
  cufe text,
  xml_url text,
  pdf_url text,
  provider_response jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text,
  emitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, invoice_number)
);

CREATE INDEX IF NOT EXISTS idx_electronic_invoices_user_created
  ON public.electronic_invoices (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_electronic_invoices_order
  ON public.electronic_invoices (order_id) WHERE order_id IS NOT NULL;

ALTER TABLE public.electronic_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant can view electronic invoices" ON public.electronic_invoices;
CREATE POLICY "Tenant can view electronic invoices"
  ON public.electronic_invoices FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR user_id IN (SELECT public.team_owner_ids(ARRAY['electronic_invoicing', 'pos', 'finances'], 'read'))
  );

DROP POLICY IF EXISTS "Tenant can insert electronic invoices" ON public.electronic_invoices;
CREATE POLICY "Tenant can insert electronic invoices"
  ON public.electronic_invoices FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR user_id IN (SELECT public.team_owner_ids(ARRAY['electronic_invoicing', 'pos'], 'write'))
  );

DROP POLICY IF EXISTS "Tenant can update electronic invoices" ON public.electronic_invoices;
CREATE POLICY "Tenant can update electronic invoices"
  ON public.electronic_invoices FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id
    OR user_id IN (SELECT public.team_owner_ids(ARRAY['electronic_invoicing', 'pos'], 'write'))
  )
  WITH CHECK (
    auth.uid() = user_id
    OR user_id IN (SELECT public.team_owner_ids(ARRAY['electronic_invoicing', 'pos'], 'write'))
  );

DROP TRIGGER IF EXISTS a_assign_owner_electronic_invoices ON public.electronic_invoices;
CREATE TRIGGER a_assign_owner_electronic_invoices
  BEFORE INSERT ON public.electronic_invoices
  FOR EACH ROW EXECUTE FUNCTION public.assign_team_owner_user_id();
