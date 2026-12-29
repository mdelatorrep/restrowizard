-- service_providers: only active profiles are public; contact details need a session.
DROP POLICY IF EXISTS "Service providers are publicly readable" ON public.service_providers;

REVOKE SELECT ON public.service_providers FROM anon;
GRANT SELECT (
  id, owner_id, name, description, category, city, state, country, price_min, price_max,
  services_offered, portfolio_images, website_url, is_active, average_rating, reviews_count,
  created_at, updated_at, rating, specialty, tags, is_verified, logo_url, headline,
  years_in_business, team_size, response_time_hours, completed_projects, cover_image_url,
  social_links, certifications, service_areas
) ON public.service_providers TO anon;

-- provider_reviews: separate visitor and signed-in reads so visitors never run role checks.
DROP POLICY IF EXISTS "Anyone can view reviews" ON public.provider_reviews;
DROP POLICY IF EXISTS "Platform admins can read all provider reviews" ON public.provider_reviews;

CREATE POLICY "Public reviews of active providers"
  ON public.provider_reviews FOR SELECT TO anon
  USING (
    EXISTS (
      SELECT 1 FROM public.service_providers AS provider
      WHERE provider.id = provider_reviews.provider_id AND provider.is_active = true
    )
  );

CREATE POLICY "Signed-in users can view permitted provider reviews"
  ON public.provider_reviews FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
    OR EXISTS (
      SELECT 1 FROM public.service_providers AS provider
      WHERE provider.id = provider_reviews.provider_id
        AND (provider.is_active = true OR provider.owner_id = (SELECT auth.uid()))
    )
  );

-- loyalty_tiers: owner and authorized team only (public loyalty pages use dedicated functions).
-- team_owner_ids() includes the signed-in user, so owners keep access to their own tiers.
DROP POLICY IF EXISTS "Public can read loyalty tiers" ON public.loyalty_tiers;
DROP POLICY IF EXISTS "Users can view their own tiers" ON public.loyalty_tiers;

CREATE POLICY "Restaurant team can view loyalty tiers"
  ON public.loyalty_tiers FOR SELECT TO authenticated
  USING (user_id IN (SELECT public.team_owner_ids('{loyalty,pos,dashboard}'::text[], 'read'::text)));

CREATE INDEX IF NOT EXISTS idx_loyalty_tiers_user_id ON public.loyalty_tiers (user_id);
CREATE INDEX IF NOT EXISTS idx_provider_reviews_user_id ON public.provider_reviews (user_id);