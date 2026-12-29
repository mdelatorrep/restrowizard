import { useEffect } from 'react';
import { useOwnerScopedUser } from '@/hooks/useOwnerScopedUser';
import { settingsService } from '@/services/settings.service';
import { resetLocaleConfig } from '@/lib/localeConfig';

/**
 * Sincroniza la configuración regional (moneda, locale, zona horaria y corte operativo)
 * del restaurante activo al montar el shell de la aplicación.
 */
export function useRestaurantLocaleSync(): void {
  const owner = useOwnerScopedUser();

  useEffect(() => {
    if (!owner?.id) {
      resetLocaleConfig();
      return;
    }
    let cancelled = false;
    void settingsService.loadAccountSettings(owner.id).catch((err) => {
      if (!cancelled) {
        console.warn('[useRestaurantLocaleSync] fallback to default locale:', err);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [owner?.id]);
}
