/**
 * Envío de correo transaccional vía Resend (confirmaciones de reserva y domicilio).
 * Degrada de forma segura sin romper el flujo si RESEND_API_KEY no está configurado.
 */
export interface TransactionalEmail {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
}

export async function sendTransactionalEmail(
  mail: TransactionalEmail,
): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  if (!apiKey) {
    console.info("[email] RESEND_API_KEY no configurado; envío omitido para", mail.to);
    return { sent: false, skipped: true };
  }

  const from =
    Deno.env.get("ALERTS_FROM_EMAIL")?.trim() ||
    "RestroWizard <notificaciones@restrowizard.co>";

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
        ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      console.warn(`[email] Resend error ${res.status}:`, txt.slice(0, 200));
      return { sent: false, error: `HTTP ${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    console.warn("[email] excepción al enviar correo:", err);
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}
