import { afterEach, describe, expect, it } from 'vitest';
import {
  findPresetByCurrencyOrCountry,
  getActiveLocaleConfig,
  resetLocaleConfig,
  setActiveLocaleConfig,
} from './localeConfig';
import { formatCurrency } from './formatCurrency';
import { businessDayOf } from './businessDay';

describe('localeConfig', () => {
  afterEach(() => {
    resetLocaleConfig();
  });

  it('defaults to Colombia COP / America/Bogota / cutoff 6am', () => {
    const cfg = getActiveLocaleConfig();
    expect(cfg.currency).toBe('COP');
    expect(cfg.timezone).toBe('America/Bogota');
    expect(cfg.businessDayCutoffHour).toBe(6);
  });

  it('switches formatCurrency and businessDayOf dynamically for another country', () => {
    setActiveLocaleConfig({
      country: 'España',
      currency: 'EUR',
      locale: 'es-ES',
      timezone: 'Europe/Madrid',
      utcOffsetHours: 1,
      businessDayCutoffHour: 5,
    });

    expect(formatCurrency(24.5)).toContain('24,50');
    // 03:30 UTC = 04:30 Madrid (< 5am cutoff) -> belongs to previous business day
    expect(businessDayOf('2026-11-20T03:30:00Z')).toBe('2026-11-19');
    // 04:30 UTC = 05:30 Madrid (>= 5am cutoff) -> belongs to current business day
    expect(businessDayOf('2026-11-20T04:30:00Z')).toBe('2026-11-20');
  });

  it('finds regional presets by currency or country with Colombia fallback', () => {
    expect(findPresetByCurrencyOrCountry('MXN').timezone).toBe('America/Mexico_City');
    expect(findPresetByCurrencyOrCountry(null, 'Perú').currency).toBe('PEN');
    expect(findPresetByCurrencyOrCountry('UNKNOWN').currency).toBe('COP');
  });
});
