-- B-27 / B-29: Parametrización regional por restaurante (moneda, locale, zona horaria y corte operativo).
-- Mantiene los valores por defecto de Colombia (COP / es-CO / America/Bogota / UTC-5 / corte 6 a. m.)
-- para compatibilidad total con cuentas existentes y datos de demo.

ALTER TABLE public.restaurant_businesses
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'COP'
    CHECK (currency IN ('COP', 'USD', 'MXN', 'PEN', 'CLP', 'ARS', 'EUR')),
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es-CO',
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Bogota',
  ADD COLUMN IF NOT EXISTS utc_offset_hours numeric(4,2) NOT NULL DEFAULT -5,
  ADD COLUMN IF NOT EXISTS business_day_cutoff_hour integer NOT NULL DEFAULT 6
    CHECK (business_day_cutoff_hour >= 0 AND business_day_cutoff_hour <= 12);
