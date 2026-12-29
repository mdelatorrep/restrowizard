import { supabase } from '@/integrations/supabase/client';
import {
  DEFAULT_LOCALE_CONFIG,
  findPresetByCurrencyOrCountry,
  setActiveLocaleConfig,
  type CurrencyCode,
} from '@/lib/localeConfig';

export interface ProfileSettings {
  id: string;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
}

export interface BusinessSettings {
  id: string;
  name: string | null;
  business_type: string | null;
  cuisine_type: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  phone: string | null;
  website: string | null;
  currency: CurrencyCode;
  locale: string;
  timezone: string;
  utc_offset_hours: number;
  business_day_cutoff_hour: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const settingsService = {
  async loadAccountSettings(userId: string): Promise<{
    profile: ProfileSettings | null;
    business: BusinessSettings | null;
  }> {
    const [{ data: prof }, { data: biz }] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, full_name, phone, avatar_url')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      db
        .from('restaurant_businesses')
        .select(
          'id, name, business_type, cuisine_type, address, city, country, phone, website, currency, locale, timezone, utc_offset_hours, business_day_cutoff_hour',
        )
        .eq('owner_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    let business: BusinessSettings | null = null;
    if (biz) {
      const preset = findPresetByCurrencyOrCountry(biz.currency, biz.country);
      business = {
        id: biz.id,
        name: biz.name ?? null,
        business_type: biz.business_type ?? null,
        cuisine_type: biz.cuisine_type ?? null,
        address: biz.address ?? null,
        city: biz.city ?? null,
        country: biz.country ?? preset.country,
        phone: biz.phone ?? null,
        website: biz.website ?? null,
        currency: (biz.currency as CurrencyCode) || preset.currency,
        locale: biz.locale || preset.locale,
        timezone: biz.timezone || preset.timezone,
        utc_offset_hours: Number(biz.utc_offset_hours ?? preset.utcOffsetHours),
        business_day_cutoff_hour: Number(biz.business_day_cutoff_hour ?? DEFAULT_LOCALE_CONFIG.businessDayCutoffHour),
      };

      setActiveLocaleConfig({
        country: business.country || preset.country,
        currency: business.currency,
        locale: business.locale,
        timezone: business.timezone,
        utcOffsetHours: business.utc_offset_hours,
        businessDayCutoffHour: business.business_day_cutoff_hour,
      });
    }

    return {
      profile: (prof as ProfileSettings) ?? null,
      business,
    };
  },

  async saveProfile(
    userId: string,
    profileId: string | undefined,
    payload: { full_name: string; phone: string },
  ): Promise<ProfileSettings | null> {
    if (profileId) {
      const { error } = await supabase.from('profiles').update(payload).eq('id', profileId);
      if (error) throw error;
      return null;
    }
    const { data, error } = await supabase
      .from('profiles')
      .insert({ user_id: userId, ...payload, user_type: 'restaurant_owner' })
      .select('id, full_name, phone, avatar_url')
      .single();
    if (error) throw error;
    return data as ProfileSettings;
  },

  async saveBusiness(
    businessId: string,
    payload: Omit<BusinessSettings, 'id'>,
  ): Promise<void> {
    const { error } = await db
      .from('restaurant_businesses')
      .update({
        name: payload.name,
        business_type: payload.business_type,
        cuisine_type: payload.cuisine_type,
        address: payload.address,
        city: payload.city,
        country: payload.country,
        phone: payload.phone,
        website: payload.website,
        currency: payload.currency,
        locale: payload.locale,
        timezone: payload.timezone,
        utc_offset_hours: payload.utc_offset_hours,
        business_day_cutoff_hour: payload.business_day_cutoff_hour,
      })
      .eq('id', businessId);
    if (error) throw error;

    setActiveLocaleConfig({
      country: payload.country || DEFAULT_LOCALE_CONFIG.country,
      currency: payload.currency,
      locale: payload.locale,
      timezone: payload.timezone,
      utcOffsetHours: payload.utc_offset_hours,
      businessDayCutoffHour: payload.business_day_cutoff_hour,
    });
  },
};
