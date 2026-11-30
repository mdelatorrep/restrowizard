CREATE FUNCTION public.is_published_track_course(p_track_id uuid, p_course_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.learning_tracks AS track
    JOIN public.training_courses AS course ON course.id = p_course_id
    WHERE track.id = p_track_id
      AND track.is_published = true
      AND course.is_published = true
  );
$$;
REVOKE ALL ON FUNCTION public.is_published_track_course(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_published_track_course(uuid, uuid) TO anon, authenticated, service_role;

ALTER POLICY "Anyone can view track courses" ON public.learning_track_courses
TO anon, authenticated
USING (public.is_published_track_course(track_id, course_id));
ALTER POLICY "Admins can manage track courses" ON public.learning_track_courses TO authenticated;

ALTER POLICY "Anyone can view reviews" ON public.reviews TO authenticated;
CREATE POLICY "Public reviews of published listings" ON public.reviews
FOR SELECT TO anon
USING (
  EXISTS (SELECT 1 FROM public.venues AS venue
    WHERE venue.id = reviews.venue_id AND venue.is_active = true)
  OR EXISTS (SELECT 1 FROM public.service_providers AS provider
    WHERE provider.id = reviews.provider_id AND provider.is_active = true)
  OR EXISTS (SELECT 1 FROM public.training_courses AS course
    WHERE course.id = reviews.course_id AND course.is_published = true)
);