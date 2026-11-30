ALTER POLICY "Anyone can view track courses"
ON public.learning_track_courses
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.learning_tracks AS track
    WHERE track.id = learning_track_courses.track_id
      AND track.is_published = true
  )
  AND EXISTS (
    SELECT 1 FROM public.training_courses AS course
    WHERE course.id = learning_track_courses.course_id
      AND course.is_published = true
  )
);

ALTER POLICY "Anyone can view reviews"
ON public.reviews
TO anon, authenticated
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