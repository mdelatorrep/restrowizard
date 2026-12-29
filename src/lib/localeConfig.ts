/**
 * B-27 / B-29: Configuración regional y operativa por restaurante.
 * Evita valores fijos de Colombia (COP / es-CO / America/Bogota / corte 6 a.m.)
 * en formateadores de moneda, día operativo e impresión térmica.
 */

export type CurrencyCode = 'COP' | 'USD' | 'MXN' | 'PEN' | 'CLP' | 'ARS' | 'EUR';

export interface RestaurantLocaleConfig {
  country: string;
  currency: CurrencyCode;
  locale: string;
  timezone: string;
  utcOffsetHours: number;
  businessDayCutoffHour: number;
}

export interface RegionalPreset extends RestaurantLocaleConfig {
  code: string;
  label: string;
  defaultTaxLabel: string;
  defaultTaxRate: number;
}

export const REGIONAL_PRESETS: RegionalPreset[] = [
  {
    code: 'CO',
    label: 'Colombia (COP · Bogotá)',
    country: 'Colombia',
    currency: 'COP',
    locale: 'es-CO',
    timezone: 'America/Bogota',
    utcOffsetHours: -5,
    businessDayCutoffHour: 6,
    defaultTaxLabel: 'Impoconsumo',
    defaultTaxRate: 8,
  },
  {
    code: 'MX',
    label: 'México (MXN · Ciudad de México)',
    country: 'México',
    currency: 'MXN',
    locale: 'es-MX',
    timezone: 'America/Mexico_City',
    utcOffsetHours: -6,
    businessDayCutoffHour: 6,
    defaultTaxLabel: 'IVA',
    defaultTaxRate: 16,
  },
  {
    code: 'PE',
    label: 'Perú (PEN · Lima)',
    country: 'Perú',
    currency: 'PEN',
    locale: 'es-PE',
    timezone: 'America/Lima',
    utcOffsetHours: -5,
    businessDayCutoffHour: 6,
    defaultTaxLabel: 'IGV',
    defaultTaxRate: 18,
  },
  {
    code: 'CL',
    label: 'Chile (CLP · Santiago)',
    country: 'Chile',
    currency: 'CLP',
    locale: 'es-CL',
    timezone: 'America/Santiago',
    utcOffsetHours: -4,
    businessDayCutoffHour: 6,
    defaultTaxLabel: 'IVA',
    defaultTaxRate: 19,
  },
  {
    code: 'AR',
    label: 'Argentina (ARS · Buenos Aires)',
    country: 'Argentina',
    currency: 'ARS',
    locale: 'es-AR',
    timezone: 'America/Argentina/Buenos_Aires',
    utcOffsetHours: -3,
    businessDayCutoffHour: 6,
    defaultTaxLabel: 'IVA',
    defaultTaxRate: 21,
  },
  {
    code: 'ES',
    label: 'España (EUR · Madrid)',
    country: 'España',
    currency: 'EUR',
    locale: 'es-ES',
    timezone: 'Europe/Madrid',
    utcOffsetHours: 1,
    businessDayCutoffHour: 6,
    defaultTaxLabel: 'IVA',
    defaultTaxRate: 10,
  },
  {
    code: 'US',
    label: 'Estados Unidos (USD · Eastern)',
    country: 'Estados Unidos',
    currency: 'USD',
    locale: 'en-US',
    timezone: 'America/New_York',
    utcOffsetHours: -5,
    businessDayCutoffHour: 6,
    defaultTaxLabel: 'Sales Tax',
    defaultTaxRate: 8,
  },
];

export const DEFAULT_LOCALE_CONFIG: RestaurantLocaleConfig = {
  country: 'Colombia',
  currency: 'COP',
  locale: 'es-CO',
  timezone: 'America/Bogota',
  utcOffsetHours: -5,
  businessDayCutoffHour: 6,
};

let activeConfig: RestaurantLocaleConfig = { ...DEFAULT_LOCALE_CONFIG };

export function getActiveLocaleConfig(): RestaurantLocaleConfig {
  return activeConfig;
}

export function setActiveLocaleConfig(partial: Partial<RestaurantLocaleConfig>): RestaurantLocaleConfig {
  activeConfig = {
    ...activeConfig,
    ...partial,
  };
  return activeConfig;
}

export function resetLocaleConfig(): void {
  activeConfig = { ...DEFAULT_LOCALE_CONFIG };
}

export function findPresetByCurrencyOrCountry(
  currency?: string | null,
  country?: string | null,
): RegionalPreset {
  if (currency) {
    const byCur = REGIONAL_PRESETS.find((p) => p.currency === currency);
    if (byCur) return byCur;
  }
  if (country) {
    const norm = country.trim().toLowerCase();
    const byCountry = REGIONAL_PRESETS.find((p) => p.country.toLowerCase() === norm);
    if (byCountry) return byCountry;
  }
  return REGIONAL_PRESETS[0];
}
