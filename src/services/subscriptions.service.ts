import { supabase } from '@/integrations/supabase/client';
import type { RestaurantSubscription, SubscriptionPlan } from '@/hooks/useSubscription';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const subscriptionsService = {
  async listActivePlans(): Promise<SubscriptionPlan[]> {
    const { data, error } = await db
      .from('subscription_plans')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    if (error) throw error;
    if (!Array.isArray(data)) return [];
    return data.map((p: SubscriptionPlan) => ({
      ...p,
      features: Array.isArray(p.features) ? p.features : [],
    }));
  },

  async getRestaurantSubscription(ownerId: string): Promise<RestaurantSubscription | null> {
    const { data, error } = await db
      .from('restaurant_subscriptions')
      .select('*')
      .eq('user_id', ownerId)
      .maybeSingle();
    if (error) throw error;
    return (data as RestaurantSubscription) ?? null;
  },

  async upsertPlanPreference(
    ownerId: string,
    existingId: string | undefined,
    planId: string,
    billingCycle: 'monthly' | 'yearly',
  ): Promise<RestaurantSubscription> {
    if (existingId) {
      const { data, error } = await db
        .from('restaurant_subscriptions')
        .update({
          plan_id: planId,
          billing_cycle: billingCycle,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingId)
        .select()
        .single();
      if (error) throw error;
      return data as RestaurantSubscription;
    }

    const { data, error } = await db
      .from('restaurant_subscriptions')
      .insert({
        user_id: ownerId,
        plan_id: planId,
        billing_cycle: billingCycle,
        status: 'trial',
      })
      .select()
      .single();
    if (error) throw error;
    return data as RestaurantSubscription;
  },
};
