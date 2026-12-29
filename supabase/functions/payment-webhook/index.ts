import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";

/**
 * Webhook de conciliación de pagos (Wompi / Mercado Pago / Bold / ePayco).
 * Verifica firma HMAC-SHA256 con el secreto de webhook (`PAYMENT_WEBHOOK_SECRET`)
 * y actualiza el estado de pago de `restaurant_orders` (y suscripciones SaaS si aplica).
 */
async function verifyHmacSha256(
  payload: string,
  signatureHex: string,
  secret: string,
): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  const expected = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const clean = signatureHex.trim().toLowerCase().replace(/^sha256=/, "");
  if (expected.length !== clean.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ clean.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

    const webhookSecret = Deno.env.get("PAYMENT_WEBHOOK_SECRET")?.trim();
    if (!webhookSecret) {
      return jsonResponse(
        { error: "PAYMENT_WEBHOOK_SECRET no configurado en el servidor." },
        503,
      );
    }

    const rawBody = await req.text();
    const signature =
      req.headers.get("x-event-checksum") ||
      req.headers.get("x-signature") ||
      req.headers.get("x-webhook-signature") ||
      "";

    const valid = signature ? await verifyHmacSha256(rawBody, signature, webhookSecret) : false;
    if (!valid) {
      return jsonResponse({ error: "Invalid webhook signature" }, 401);
    }

    const body = JSON.parse(rawBody);
    const gateway: string = body?.gateway || body?.provider || "wompi";

    // Normalizar referencia y estado entre Wompi, MercadoPago, Bold y ePayco
    const tx = body?.data?.transaction ?? body?.transaction ?? body;
    const reference: string | undefined =
      tx?.reference || body?.external_reference || body?.order_id;
    const rawStatus = String(tx?.status || body?.status || "").toUpperCase();
    const transactionId = String(tx?.id || body?.id || "");

    if (!reference) {
      return jsonResponse({ error: "Missing order/subscription reference" }, 400);
    }

    const isApproved = ["APPROVED", "PAID", "CAPTURED", "ACEPTADA", "COMPLETED"].includes(rawStatus);
    const isFailed = ["DECLINED", "VOIDED", "ERROR", "REJECTED", "RECHAZADA", "CANCELLED"].includes(rawStatus);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    // 1) Conciliación de suscripción SaaS (referencia con prefijo "sub:")
    if (reference.startsWith("sub:")) {
      const subscriptionId = reference.slice(4);
      const nextPeriodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const { error } = await admin
        .from("restaurant_subscriptions")
        .update({
          status: isApproved ? "active" : isFailed ? "past_due" : "trial",
          payment_provider: gateway,
          external_subscription_id: transactionId || null,
          ...(isApproved ? { current_period_end: nextPeriodEnd } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", subscriptionId);

      if (error) {
        console.error("[payment-webhook] subscription update error:", error);
        return jsonResponse({ error: "Subscription reconciliation failed" }, 500);
      }
      return jsonResponse({ ok: true, target: "subscription", subscriptionId, status: rawStatus });
    }

    // 2) Conciliación de pedido de restaurante (order UUID o order_number)
    const paymentStatus = isApproved ? "paid" : isFailed ? "failed" : "pending";
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reference);

    const query = admin
      .from("restaurant_orders")
      .update({
        payment_status: paymentStatus,
        payment_method: gateway,
        ...(isApproved ? { paid_at: new Date().toISOString() } : {}),
      });

    const { data: updated, error: ordErr } = isUuid
      ? await query.eq("id", reference).select("id, payment_status").maybeSingle()
      : await query.eq("order_number", reference).select("id, payment_status").maybeSingle();

    if (ordErr) {
      console.error("[payment-webhook] order update error:", ordErr);
      return jsonResponse({ error: "Order reconciliation failed" }, 500);
    }

    return jsonResponse({
      ok: true,
      target: "order",
      order_id: updated?.id ?? null,
      payment_status: paymentStatus,
    });
  } catch (err) {
    console.error("[payment-webhook] error:", err);
    return jsonResponse({ error: err instanceof Error ? err.message : "Error" }, 500);
  }
});
