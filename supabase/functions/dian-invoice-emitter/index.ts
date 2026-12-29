import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";
import { requireUser, resolveRestaurantOwner } from "../_shared/require-auth.ts";
import { sendTransactionalEmail } from "../_shared/email.ts";

interface EmitDianRequest {
  action?: "emit" | "test_connection";
  order_id?: string;
  owner_id?: string;
  document_type?: "invoice" | "pos_equivalent" | "credit_note" | "debit_note";
  customer_name?: string;
  customer_doc_type?: string;
  customer_doc_number?: string;
  customer_email?: string;
  subtotal?: number;
  tax_amount?: number;
  tip_amount?: number;
  total?: number;
  items?: Array<{ name: string; quantity: number; price: number }>;
}

async function computeSha384Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-384", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Emisor / adaptador de Facturación Electrónica DIAN (C-08).
 * - Valida sesión y permiso de módulo (`electronic_invoicing` / `pos`, nivel `write`).
 * - Lee la configuración fiscal y descifra la llave del proveedor desde Vault (`dian_provider_api_key`).
 * - Soporta modo `sandbox` (genera CUFE simulado y registra el consecutivo) y envío HTTP
 *   a proveedores autorizados DIAN (Facturatech, Alegra, Siigo, TusFacturas, Carvajal)
 *   cuando `api_endpoint` y `api_key` están configurados.
 */
Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

    const auth = await requireUser(req);
    if (auth instanceof Response) return auth;

    const body = (await req.json().catch(() => ({}))) as EmitDianRequest;
    const ownerRes = await resolveRestaurantOwner(
      req,
      auth.userId,
      body.owner_id,
      ["electronic_invoicing", "pos"],
      "write",
    );
    if (ownerRes instanceof Response) return ownerRes;
    const ownerId = ownerRes.ownerId;

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const { data: config, error: cfgErr } = await admin
      .from("dian_fiscal_configs")
      .select("*")
      .eq("user_id", ownerId)
      .maybeSingle();

    if (cfgErr || !config) {
      return jsonResponse(
        { error: "Configura primero tu NIT, resolución y proveedor en Facturación Electrónica DIAN." },
        400,
      );
    }

    if (body.action === "test_connection") {
      if (config.provider === "sandbox" || config.is_sandbox) {
        return jsonResponse({
          ok: true,
          mode: "sandbox",
          provider: config.provider,
          message: "Configuración validada en modo pruebas (sandbox). Puedes emitir documentos de prueba.",
        });
      }
      const { data: apiKey } = await admin.rpc("dian_provider_api_key", { p_id: config.id });
      if (!apiKey || !config.api_endpoint) {
        return jsonResponse(
          { ok: false, error: "Falta configurar el endpoint API o la llave privada del proveedor DIAN." },
          400,
        );
      }
      return jsonResponse({
        ok: true,
        mode: "production",
        provider: config.provider,
        message: `Credenciales de ${config.provider} almacenadas en Vault y listas para emisión.`,
      });
    }

    // Resolver datos de la orden si viene order_id
    let subtotal = Number(body.subtotal ?? 0);
    let taxAmount = Number(body.tax_amount ?? 0);
    let tipAmount = Number(body.tip_amount ?? 0);
    let total = Number(body.total ?? 0);
    let customerName = body.customer_name?.trim() || "Consumidor Final";
    let customerEmail = body.customer_email?.trim() || null;
    let items = body.items ?? [];

    if (body.order_id) {
      const { data: order } = await admin
        .from("restaurant_orders")
        .select("id, customer_name, customer_email, subtotal, tax, tip, total, items")
        .eq("id", body.order_id)
        .eq("user_id", ownerId)
        .maybeSingle();

      if (order) {
        subtotal = Number(order.subtotal ?? subtotal);
        taxAmount = Number(order.tax ?? taxAmount);
        tipAmount = Number(order.tip ?? tipAmount);
        total = Number(order.total ?? total);
        if (!body.customer_name && order.customer_name) customerName = order.customer_name;
        if (!customerEmail && order.customer_email) customerEmail = order.customer_email;
        if (items.length === 0 && Array.isArray(order.items)) {
          items = order.items as Array<{ name: string; quantity: number; price: number }>;
        }
      }
    }

    if (total <= 0) {
      return jsonResponse({ error: "El valor total de la factura debe ser mayor a cero." }, 400);
    }

    const nextNumber = Math.max(Number(config.current_number ?? 0) + 1, Number(config.range_from ?? 1));
    if (nextNumber > Number(config.range_to ?? 10000)) {
      return jsonResponse(
        { error: `Rango de numeración DIAN agotado (máximo ${config.range_to}). Actualiza tu resolución.` },
        400,
      );
    }

    const invoiceNumber = `${config.prefix}-${nextNumber}`;
    const docType = body.document_type ?? "pos_equivalent";
    const nowIso = new Date().toISOString();

    let status: "sandbox" | "accepted" | "sent" | "rejected" = "sandbox";
    let cufe: string | null = null;
    let xmlUrl: string | null = null;
    let pdfUrl: string | null = null;
    let providerResponse: Record<string, unknown> = {};
    let errorMessage: string | null = null;

    if (config.provider === "sandbox" || config.is_sandbox) {
      cufe = await computeSha384Hex(`${config.nit}|${invoiceNumber}|${total}|${nowIso}|SANDBOX`);
      status = "sandbox";
      providerResponse = {
        mode: "sandbox",
        simulated: true,
        resolution_number: config.resolution_number,
        items_count: items.length,
      };
    } else {
      const { data: apiKey } = await admin.rpc("dian_provider_api_key", { p_id: config.id });
      if (!apiKey || !config.api_endpoint) {
        return jsonResponse(
          { error: `Falta configurar api_endpoint o api_key para el proveedor ${config.provider}.` },
          400,
        );
      }

      try {
        const res = await fetch(config.api_endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "X-Provider": config.provider,
          },
          body: JSON.stringify({
            provider: config.provider,
            nit: config.nit,
            dv: config.dv,
            legal_name: config.legal_name,
            tax_regime: config.tax_regime,
            resolution_number: config.resolution_number,
            prefix: config.prefix,
            number: nextNumber,
            document_type: docType,
            customer: {
              name: customerName,
              doc_type: body.customer_doc_type || "CC",
              doc_number: body.customer_doc_number || "222222222222",
              email: customerEmail,
            },
            totals: { subtotal, tax: taxAmount, tip: tipAmount, total, currency: "COP" },
            items,
          }),
        });

        const payload = await res.json().catch(() => ({ rawStatus: res.status }));
        providerResponse = payload as Record<string, unknown>;
        if (res.ok) {
          status = payload?.cufe ? "accepted" : "sent";
          cufe = payload?.cufe ?? payload?.cude ?? null;
          xmlUrl = payload?.xml_url ?? null;
          pdfUrl = payload?.pdf_url ?? null;
        } else {
          status = "rejected";
          errorMessage = payload?.error || payload?.message || `Error HTTP ${res.status} del proveedor DIAN`;
        }
      } catch (err) {
        status = "rejected";
        errorMessage = err instanceof Error ? err.message : String(err);
      }
    }

    // Avanzar consecutivo solo si el documento se emitió o quedó en sandbox
    if (status !== "rejected") {
      await admin
        .from("dian_fiscal_configs")
        .update({ current_number: nextNumber, updated_at: nowIso })
        .eq("id", config.id);
    }

    const { data: created, error: insErr } = await admin
      .from("electronic_invoices")
      .insert({
        user_id: ownerId,
        order_id: body.order_id ?? null,
        document_type: docType,
        prefix: config.prefix,
        consecutive: nextNumber,
        invoice_number: invoiceNumber,
        customer_name: customerName,
        customer_doc_type: body.customer_doc_type || "CC",
        customer_doc_number: body.customer_doc_number || "222222222222",
        customer_email: customerEmail,
        subtotal,
        tax_amount: taxAmount,
        tip_amount: tipAmount,
        total,
        provider: config.provider,
        status,
        cufe,
        xml_url: xmlUrl,
        pdf_url: pdfUrl,
        provider_response: providerResponse,
        error_message: errorMessage,
        emitted_at: status === "rejected" ? null : nowIso,
      })
      .select()
      .single();

    if (insErr) {
      console.error("[dian-invoice-emitter] insert error:", insErr);
      return jsonResponse({ error: "No se pudo registrar la factura electrónica." }, 500);
    }

    // Enviar copia al cliente por correo si hay email y no fue rechazada
    if (customerEmail && status !== "rejected") {
      await sendTransactionalEmail({
        to: customerEmail,
        subject: `Tu comprobante electrónico ${invoiceNumber} · ${config.legal_name}`,
        html: `<p>Hola ${customerName},</p><p>Se generó tu comprobante <strong>${invoiceNumber}</strong> por valor de <strong>$${Math.round(total).toLocaleString("es-CO")} COP</strong>.</p>${cufe ? `<p><small>CUFE/CUDE: ${cufe}</small></p>` : ""}${status === "sandbox" ? "<p><em>Documento emitido en modo pruebas (sin validez fiscal).</em></p>" : ""}`,
      });
    }

    return jsonResponse({
      ok: status !== "rejected",
      invoice: created,
      error: errorMessage,
    }, status === "rejected" ? 502 : 200);
  } catch (err) {
    console.error("[dian-invoice-emitter] unexpected error:", err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Error interno" },
      500,
    );
  }
});
