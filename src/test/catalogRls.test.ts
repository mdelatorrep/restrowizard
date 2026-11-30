// These assertions guard the access predicates shipped to the database.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const initial = readFileSync('drizzle/migrations/0002_scope_selected_public_learning_and_reviews.sql', 'utf8');
const final = readFileSync('drizzle/migrations/0003_preserve_anonymous_selected_catalog_reads.sql', 'utf8');
const publicReviews = final.split('CREATE POLICY "Public reviews of published listings"')[1];

describe('selected catalog read permissions', () => {
  it('requires both the track and course to be published', () => {
    const helper = final.split('$$;')[0];
    expect(helper).toMatch(/track\.id = p_track_id/);
    expect(helper).toMatch(/course\.id = p_course_id/);
    expect(helper).toMatch(/track\.is_published = true\s+AND course\.is_published = true/);
    expect(final).toContain('USING (public.is_published_track_course(track_id, course_id))');
  });

  it('allows anonymous reviews only for active or published targets', () => {
    expect(publicReviews).toContain('FOR SELECT TO anon');
    expect(publicReviews).toMatch(/venue\.id = reviews\.venue_id AND venue\.is_active = true/);
    expect(publicReviews).toMatch(/provider\.id = reviews\.provider_id AND provider\.is_active = true/);
    expect(publicReviews).toMatch(/course\.id = reviews\.course_id AND course\.is_published = true/);
    expect(publicReviews).not.toMatch(/has_role|USING\s*\(\s*true\s*\)/i);
  });

  it('retains private author, administrator and target-owner access for signed-in users', () => {
    expect(final).toContain('ALTER POLICY "Anyone can view reviews" ON public.reviews TO authenticated');
    expect(initial).toContain('user_id = (SELECT auth.uid())');
    expect(initial).toContain("public.has_role((SELECT auth.uid()), 'admin'::public.app_role)");
    for (const owner of ['venue.owner_id', 'provider.owner_id', 'course.instructor_id']) {
      expect(initial).toContain(`${owner} = (SELECT auth.uid())`);
    }
  });
});