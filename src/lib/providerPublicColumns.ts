/**
 * Columnas de `service_providers` que un visitante sin sesión puede leer.
 *
 * La base no le concede a `anon` el correo ni el teléfono de contacto, así que
 * un `select('*')` sin sesión falla: usar esta lista en toda lectura pública.
 */
export const PROVIDER_PUBLIC_COLUMNS =
  'id, owner_id, name, description, category, city, state, country, price_min, price_max, services_offered, portfolio_images, website_url, is_active, average_rating, reviews_count, created_at, updated_at, rating, specialty, tags, is_verified, logo_url, headline, years_in_business, team_size, response_time_hours, completed_projects, cover_image_url, social_links, certifications, service_areas' as const;
