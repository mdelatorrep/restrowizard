import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOwnerScopedUser } from '@/hooks/useOwnerScopedUser';

export interface SubscriptionPlan {
  id: string;
  name: string;
  description: string;
  price_monthly_cop: number;
  price_yearly_cop: number;
  max_team_members: number;
  max_ai_requests_daily: number;
  includes_dian: boolean;
  includes_pos: boolean;
  includes_copilot: boolean;
  features: string[];
  sort_order: number;
}

export interface RestaurantSubscription {
  id: string;
  user_id: string;
  plan_id: string;
  billing_cycle: 'monthly' | 'yearly';
  status: 'trial' | 'active' | 'past_due' | 'cancelled';
  trial_ends_at: string;
  current_period_end: string;
  payment_provider: string | null;
  cancel_at_period_end: boolean;
}

const FALLBACK_PLANS: SubscriptionPlan[] = [
  {
    id: 'starter',
    name: 'Esencial',
    description: 'Para restaurantes y cafés independientes que están ordenando su operación.',
    price_monthly_cop: 149000,
    price_yearly_cop: 1490000,
    max_team_members: 8,
    max_ai_requests_daily: 30,
    includes_dian: false,
    includes_pos: true,
    includes_copilot: true,
    features: [
      'POS + pantalla de cocina (KDS)',
      'Recetas, inventario y alertas diarias',
      'Sitio web con carta, reservas y domicilios',
      'Hasta 8 usuarios del equipo',
      '30 consultas diarias de IA',
    ],
    sort_order: 1,
  },
  {
    id: 'pro',
    name: 'Operación Pro',
    description: 'Control financiero completo, facturación DIAN y copiloto IA para operar con margen.',
    price_monthly_cop: 299000,
    price_yearly_cop: 2990000,
    max_team_members: 30,
    max_ai_requests_daily: 120,
    includes_dian: true,
    includes_pos: true,
    includes_copilot: true,
    features: [
      'Todo lo del plan Esencial',
      'Centro financiero: P&L, prime cost, flujo de caja y conciliación',
      'Facturación electrónica DIAN (conector de proveedor autorizado)',
      'OCR de facturas de proveedores con IA',
      'Hasta 30 usuarios y 120 consultas diarias de IA',
    ],
    sort_order: 2,
  },
  {
    id: 'scale',
    name: 'Multi-turno / Grupo',
    description: 'Operaciones de alto volumen con soporte prioritario y límites extendidos de IA.',
    price_monthly_cop: 549000,
    price_yearly_cop: 5490000,
    max_team_members: 100,
    max_ai_requests_daily: 400,
    includes_dian: true,
    includes_pos: true,
    includes_copilot: true,
    features: [
      'Todo lo del plan Operación Pro',
      'Hasta 100 usuarios del equipo y roles personalizados',
      '400 consultas diarias de IA y alertas proactivas',
      'Exportación contable Siigo / Alegra',
      'Soporte prioritario y acompañamiento de onboarding',
    ],
    sort_order: 3,
  },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function useSubscription() {
  const owner = useOwnerScopedUser();
  const [plans, setPlans] = useState<SubscriptionPlan[]>(FALLBACK_PLANS);
  const [subscription, setSubscription] = useState<RestaurantSubscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: planRows } = await db
        .from('subscription_plans')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true });

      if (Array.isArray(planRows) && planRows.length > 0) {
        setPlans(
          planRows.map((p: SubscriptionPlan) => ({
            ...p,
            features: Array.isArray(p.features) ? p.features : [],
          })),
        );
      }

      if (owner?.id) {
        const { data: subRow } = await db
          .from('restaurant_subscriptions')
          .select('*')
          .eq('user_id', owner.id)
          .maybeSingle();

        if (subRow) {
          setSubscription(subRow as RestaurantSubscription);
        }
      }
    } catch (err) {
      console.error('[useSubscription] load error:', err);
    } finally {
      setLoading(false);
    }
  }, [owner?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectPlan = useCallback(
    async (planId: string, billingCycle: 'monthly' | 'yearly') => {
      if (!owner?.id) return { ok: false, error: 'Sesión no disponible' };
      setSaving(true);
      try {
        if (subscription) {
          const { data, error } = await db
            .from('restaurant_subscriptions')
            .update({
              plan_id: planId,
              billing_cycle: billingCycle,
              updated_at: new Date().toISOString(),
            })
            .eq('id', subscription.id)
            .select()
            .single();
          if (error) throw error;
          setSubscription(data as RestaurantSubscription);
        } else {
          const { data, error } = await db
            .from('restaurant_subscriptions')
            .insert({
              user_id: owner.id,
              plan_id: planId,
              billing_cycle: billingCycle,
              status: 'trial',
            })
            .select()
            .single();
          if (error) throw error;
          setSubscription(data as RestaurantSubscription);
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'No se pudo actualizar el plan',
        };
      } finally {
        setSaving(false);
      }
    },
    [owner?.id, subscription],
  );

  const currentPlan =
    plans.find((p) => p.id === (subscription?.plan_id ?? 'starter')) ?? plans[0];

  return {
    plans,
    subscription,
    currentPlan,
    loading,
    saving,
    selectPlan,
    refresh: load,
  };
}
