import { describe, expect, it } from 'vitest';
import { getRoutePermission, RESTAURANT_ROUTE_PERMISSIONS } from './routePermissions';
import { FEATURES, isFeatureEnabled } from './features';

describe('routePermissions & features', () => {
  it('defines unique paths and maps electronic-invoicing and POS write level', () => {
    const paths = RESTAURANT_ROUTE_PERMISSIONS.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);

    expect(getRoutePermission('pos')).toEqual({ path: 'pos', module: 'pos', level: 'write' });
    expect(getRoutePermission('electronic-invoicing')).toEqual({
      path: 'electronic-invoicing',
      module: 'electronic_invoicing',
    });
    expect(getRoutePermission('non-existent')).toBeUndefined();
  });

  it('keeps unbacked ecosystem, orphanModules, and rappi feature flags disabled', () => {
    expect(FEATURES.ecosystem).toBe(false);
    expect(FEATURES.orphanModules).toBe(false);
    expect(FEATURES.rappi).toBe(false);
    expect(isFeatureEnabled('ecosystem')).toBe(false);
  });
});
