// Guards the access rules shipped to the database for providers, reviews and loyalty tiers.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROVIDER_PUBLIC_COLUMNS } from '@/lib/providerPublicColumns';

const sql = readFileSync('drizzle/migrations/0004_scope_providers_reviews_and_loyalty_tiers.sql', 'utf8');
const columns = (list: string) => list.split(',').map((c) => c.trim()).sort();

describe('provider, review and loyalty tier read permissions', () => {
  it('never gives visitors provider contact details', () => {
    const granted = columns(sql.match(/GRANT SELECT \(([\s\S]*?)\) ON public\.service_providers TO anon/)![1]);
    expect(sql).toContain('REVOKE SELECT ON public.service_providers FROM anon');
    expect(granted).not.toContain('contact_phone');
    expect(granted).not.toContain('contact_email');
    // The app must request exactly what visitors may read, or public pages fail.
    expect(columns(PROVIDER_PUBLIC_COLUMNS)).toEqual(granted);
  });

  it('shows visitors only reviews of active providers', () => {
    const policy = sql.split('CREATE POLICY "Public reviews of active providers"')[1].split(';')[0];
    expect(policy).toContain('FOR SELECT TO anon');
    expect(policy).toMatch(/provider\.id = provider_reviews\.provider_id AND provider\.is_active = true/);
  });

  it('limits loyalty tiers to the restaurant and its team', () => {
    const policy = sql.split('CREATE POLICY "Restaurant team can view loyalty tiers"')[1].split(';')[0];
    expect(policy).toContain('TO authenticated');
    expect(policy).toContain('user_id IN (SELECT public.team_owner_ids(');
    expect(sql).not.toMatch(/USING\s*\(\s*true\s*\)/i);
  });
});
