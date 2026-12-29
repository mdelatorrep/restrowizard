-- Consolida las 4 migraciones históricas de drizzle/migrations (0000..0003) dentro
-- de supabase/migrations para que scripts/db-verify.sh y supabase db push sean la
-- única fuente de verdad (idempotente sobre bases que ya las hayan aplicado).
--
-- Reglas de arquitectura (AGENTS.md):
-- 1. La membresía pública de rutas de aprendizaje usa una función estrecha con
--    search_path fijo que devuelve solo elegibilidad de publicación.
-- 2. Las lecturas anónimas y autenticadas de reviews usan políticas separadas para
--    que lectores públicos nunca ejecuten comprobaciones privadas de rol admin.

-- 1) growth_preregistrations: restringir lectura/borrado a administradores y validar inserciones
DROP POLICY IF EXISTS "Authenticated users can delete pre-registrations" ON public.growth_preregistrations;
DROP POLICY IF EXISTS "Authenticated users can read pre-registrations" ON public.growth_preregistrations;
DROP POLICY IF EXISTS "Platform admins can delete preregistrations" ON public.growth_preregistrations;
CREATE POLICY "Platform admins can delete preregistrations"
  ON public.growth_preregistrations FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Anyone can submit a pre-registration" ON public.growth_preregistrations;
DROP POLICY IF EXISTS "Anyone can submit a valid pre-registration" ON public.growth_preregistrations;
CREATE POLICY "Anyone can submit a valid pre-registration"
  ON public.growth_preregistrations FOR INSERT TO anon, authenticated
  WITH CHECK (
    email IS NOT NULL
    AND length(email) <= 255
    AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    AND (interest_type IS NULL OR length(interest_type) <= 100)
  );

CREATE OR REPLACE FUNCTION public.get_growth_preregistration_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::int FROM public.growth_preregistrations;
$$;
REVOKE ALL ON FUNCTION public.get_growth_preregistration_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_growth_preregistration_count() TO anon, authenticated, service_role;

-- 2) industry_benchmarks: solo miembros de restaurantes o administradores
DROP POLICY IF EXISTS "Authenticated users can view benchmarks" ON public.industry_benchmarks;
DROP POLICY IF EXISTS "Restaurant members can view benchmarks" ON public.industry_benchmarks;
CREATE POLICY "Restaurant members can view benchmarks"
  ON public.industry_benchmarks FOR SELECT TO authenticated
  USING (
    public.get_user_business_id(auth.uid()) IS NOT NULL
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  );

-- 3) course_reviews: solo reseñas propias o de cursos publicados
DROP POLICY IF EXISTS "Anyone can view reviews" ON public.course_reviews;
DROP POLICY IF EXISTS "View reviews of published courses" ON public.course_reviews;
CREATE POLICY "View reviews of published courses"
  ON public.course_reviews FOR SELECT TO anon, authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.training_courses c
      WHERE c.id = course_reviews.course_id AND c.is_published = true
    )
  );

-- 4) recipe_menu_items: solo vínculos de recetas accesibles por el tenant
DROP POLICY IF EXISTS "Authenticated can view recipe-menu links" ON public.recipe_menu_items;
DROP POLICY IF EXISTS "View links of accessible recipes" ON public.recipe_menu_items;
CREATE POLICY "View links of accessible recipes"
  ON public.recipe_menu_items FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.recipes r WHERE r.id = recipe_menu_items.recipe_id)
  );

-- 5) pos_user_activity: inserción restringida al dueño o equipo con acceso POS
DROP POLICY IF EXISTS "pos_activity insert" ON public.pos_user_activity;
CREATE POLICY "pos_activity insert"
  ON public.pos_user_activity FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR user_id IN (SELECT public.team_owner_ids('{pos}'::text[], 'read'::text))
  );

-- 6) learning_track_courses: helper público acotado + separación de rol admin
CREATE OR REPLACE FUNCTION public.is_published_track_course(p_track_id uuid, p_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.learning_tracks AS track
    JOIN public.training_courses AS course ON course.id = p_course_id
    WHERE track.id = p_track_id
      AND track.is_published = true
      AND course.is_published = true
  );
$$;
REVOKE ALL ON FUNCTION public.is_published_track_course(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_published_track_course(uuid, uuid) TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Anyone can view track courses" ON public.learning_track_courses;
CREATE POLICY "Anyone can view track courses"
  ON public.learning_track_courses FOR SELECT TO anon, authenticated
  USING (public.is_published_track_course(track_id, course_id));

DROP POLICY IF EXISTS "Admins can manage track courses" ON public.learning_track_courses;
CREATE POLICY "Admins can manage track courses"
  ON public.learning_track_courses FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- 7) reviews: políticas separadas para anon vs authenticated
DROP POLICY IF EXISTS "Anyone can view reviews" ON public.reviews;
CREATE POLICY "Anyone can view reviews"
  ON public.reviews FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
    OR EXISTS (
      SELECT 1 FROM public.venues AS venue
      WHERE venue.id = reviews.venue_id
        AND (venue.is_active = true OR venue.owner_id = (SELECT auth.uid()))
    )
    OR EXISTS (
      SELECT 1 FROM public.service_providers AS provider
      WHERE provider.id = reviews.provider_id
        AND (provider.is_active = true OR provider.owner_id = (SELECT auth.uid()))
    )
    OR EXISTS (
      SELECT 1 FROM public.training_courses AS course
      WHERE course.id = reviews.course_id
        AND (course.is_published = true OR course.instructor_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Public reviews of published listings" ON public.reviews;
CREATE POLICY "Public reviews of published listings"
  ON public.reviews FOR SELECT TO anon
  USING (
    EXISTS (
      SELECT 1 FROM public.venues AS venue
      WHERE venue.id = reviews.venue_id AND venue.is_active = true
    )
    OR EXISTS (
      SELECT 1 FROM public.service_providers AS provider
      WHERE provider.id = reviews.provider_id AND provider.is_active = true
    )
    OR EXISTS (
      SELECT 1 FROM public.training_courses AS course
      WHERE course.id = reviews.course_id AND course.is_published = true
    )
  );
