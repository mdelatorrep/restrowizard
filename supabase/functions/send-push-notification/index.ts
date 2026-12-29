import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface PushNotificationRequest {
  userId?: string;
  title: string;
  body: string;
  icon?: string;
  actionUrl?: string;
  notificationType?: string;
  data?: any;
}

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const supabase = createClient(supabaseUrl, supabaseServiceKey);

const handler = async (req: Request): Promise<Response> => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { 
      userId, 
      title, 
      body, 
      icon = '/assets/restrowizard-logo.png',
      actionUrl = '/dashboard',
      notificationType = 'general',
      data = {}
    }: PushNotificationRequest = await req.json();

    // B-08: verify_jwt deja pasar la llave pública, así que la identidad se
    // comprueba aquí. Sin userId (envío a todos) solo el service role.
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const isService = token.length > 0 && token === supabaseServiceKey;
    if (!isService) {
      const { data: auth } = await supabase.auth.getUser(token);
      const callerId = auth?.user?.id;
      if (!callerId) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      let allowed = !!userId && userId === callerId;
      if (userId && !allowed) {
        // Un miembro del equipo puede avisarle al dueño de su restaurante.
        const asCaller = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
          global: { headers: { Authorization: `Bearer ${token}` } },
        });
        const { data: owners } = await asCaller.rpc('team_owner_ids', { _modules: ['dashboard', 'pos'], _level: 'read' });
        allowed = ((owners ?? []) as unknown[])
          .map((o) => (typeof o === 'string' ? o : (o as any)?.team_owner_ids))
          .includes(userId);
      }
      if (!allowed) {
        return new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
    }

    console.log('🔔 Sending push notification:', { userId, title, notificationType });

    // Get push subscriptions for user or all active users
    let query = supabase
      .from('push_subscriptions')
      .select('*')
      .eq('is_active', true);

    if (userId) {
      query = query.eq('user_id', userId);
    }

    const { data: subscriptions, error: subError } = await query;

    if (subError) {
      console.error('Error fetching subscriptions:', subError);
      throw subError;
    }

    if (!subscriptions || subscriptions.length === 0) {
      console.log('📭 No active subscriptions found');
      return new Response(JSON.stringify({ 
        success: false, 
        message: 'No active subscriptions found' 
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...corsHeaders }
      });
    }

    // Prepare notification payload
    const notificationPayload = {
      title,
      body,
      icon,
      badge: icon,
      tag: `restrowizard-${notificationType}`,
      requireInteraction: notificationType === 'critical',
      actions: [
        {
          action: 'open',
          title: 'Abrir',
          icon: icon
        },
        {
          action: 'dismiss', 
          title: 'Descartar'
        }
      ],
      data: {
        url: actionUrl,
        notificationType,
        timestamp: Date.now(),
        ...data
      }
    };

    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')?.trim();
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')?.trim();
    const vapidSubject = Deno.env.get('VAPID_SUBJECT')?.trim() || 'mailto:soporte@restrowizard.co';

    if (!vapidPublicKey || !vapidPrivateKey) {
      return new Response(
        JSON.stringify({
          success: false,
          configured: false,
          error: 'Las notificaciones push no están configuradas en el servidor (faltan VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } },
      );
    }

    const webpush = (await import('npm:web-push@3.6.7')).default;
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    const results = [];

    // Send real Web Push notification to each active subscription
    for (const subscription of subscriptions) {
      try {
        console.log(`📤 Sending web-push to subscription ${subscription.id}`);

        const pushSub = {
          endpoint: subscription.endpoint,
          keys: {
            p256dh: subscription.p256dh,
            auth: subscription.auth,
          },
        };

        await webpush.sendNotification(pushSub, JSON.stringify(notificationPayload));

        results.push({
          subscriptionId: subscription.id,
          success: true,
          endpoint: subscription.endpoint,
        });

        await supabase.from('notifications_log').insert({
          user_id: subscription.user_id,
          title,
          body,
          icon,
          data: { ...data, actionUrl },
          notification_type: notificationType,
          action_url: actionUrl,
          delivery_status: 'sent',
        });
      } catch (error: any) {
        const statusCode = error?.statusCode;
        console.error(`❌ Failed to send to subscription ${subscription.id}:`, error);

        // Desactivar suscripciones expiradas (404/410)
        if (statusCode === 404 || statusCode === 410) {
          await supabase
            .from('push_subscriptions')
            .update({ is_active: false })
            .eq('id', subscription.id);
        }

        results.push({
          subscriptionId: subscription.id,
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });

        await supabase.from('notifications_log').insert({
          user_id: subscription.user_id,
          title,
          body,
          icon,
          data: { ...data, actionUrl },
          notification_type: notificationType,
          action_url: actionUrl,
          delivery_status: 'failed',
        });
      }
    }

    const successCount = results.filter(r => r.success).length;
    const failureCount = results.filter(r => !r.success).length;

    return new Response(JSON.stringify({
      success: successCount > 0,
      configured: true,
      message: `Sent ${successCount} notifications, ${failureCount} failed`,
      results,
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });

  } catch (error) {
    console.error('❌ Error in send-push-notification function:', error);
    return new Response(JSON.stringify({ 
      error: (error instanceof Error ? error.message : String(error)),
      success: false
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
    });
  }
};

serve(handler);