import { supabase } from '@/integrations/supabase/client';

export interface DianFiscalConfig {
  id?: string;
  user_id?: string;
  nit: string;
  dv: string;
  legal_name: string;
  tax_regime: 'responsable_iva' | 'no_responsable_iva' | 'responsable_impoconsumo' | 'regimen_simple';
  provider: 'sandbox' | 'facturatech' | 'alegra' | 'siigo' | 'tusfacturas' | 'carvajal';
  is_sandbox: boolean;
  is_active: boolean;
  resolution_number: string;
  prefix: string;
  range_from: number;
  range_to: number;
  current_number: number;
  resolution_valid_from: string;
  resolution_valid_to: string;
  software_id: string;
  api_endpoint: string;
  api_key: string;
  auto_emit_on_pos_payment: boolean;
}

export interface ElectronicInvoiceRecord {
  id: string;
  order_id: string | null;
  invoice_number: string;
  document_type: string;
  customer_name: string;
  customer_doc_number: string;
  subtotal: number;
  tax_amount: number;
  tip_amount: number;
  total: number;
  provider: string;
  status: 'pending' | 'sent' | 'accepted' | 'rejected' | 'sandbox';
  cufe: string | null;
  error_message: string | null;
  emitted_at: string | null;
  created_at: string;
}

export interface EmitInvoiceInput {
  ownerId: string;
  orderId?: string;
  documentType?: 'pos_equivalent' | 'invoice' | 'credit_note' | 'debit_note';
  customerName?: string;
  customerDocNumber?: string;
  customerEmail?: string;
  subtotal: number;
  taxAmount: number;
  tipAmount?: number;
  total: number;
  items?: Array<{ name: string; quantity: number; price: number }>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const dianService = {
  async getConfig(ownerId: string): Promise<DianFiscalConfig | null> {
    const { data, error } = await db
      .from('dian_fiscal_configs')
      .select('*')
      .eq('user_id', ownerId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      id: data.id,
      user_id: data.user_id,
      nit: data.nit || '',
      dv: data.dv || '',
      legal_name: data.legal_name || '',
      tax_regime: data.tax_regime || 'responsable_impoconsumo',
      provider: data.provider || 'sandbox',
      is_sandbox: data.is_sandbox ?? true,
      is_active: data.is_active ?? false,
      resolution_number: data.resolution_number || '',
      prefix: data.prefix || 'FE',
      range_from: Number(data.range_from ?? 1),
      range_to: Number(data.range_to ?? 10000),
      current_number: Number(data.current_number ?? 0),
      resolution_valid_from: data.resolution_valid_from || '',
      resolution_valid_to: data.resolution_valid_to || '',
      software_id: data.software_id || '',
      api_endpoint: data.api_endpoint || '',
      api_key: data.api_key || '',
      auto_emit_on_pos_payment: data.auto_emit_on_pos_payment ?? false,
    };
  },

  async saveConfig(ownerId: string, config: DianFiscalConfig): Promise<void> {
    const payload = {
      user_id: ownerId,
      nit: config.nit.trim(),
      dv: config.dv.trim() || null,
      legal_name: config.legal_name.trim(),
      tax_regime: config.tax_regime,
      provider: config.provider,
      is_sandbox: config.provider === 'sandbox' ? true : config.is_sandbox,
      is_active: config.is_active,
      resolution_number: config.resolution_number.trim() || null,
      prefix: config.prefix.trim().toUpperCase() || 'FE',
      range_from: Number(config.range_from) || 1,
      range_to: Number(config.range_to) || 10000,
      resolution_valid_from: config.resolution_valid_from || null,
      resolution_valid_to: config.resolution_valid_to || null,
      software_id: config.software_id.trim() || null,
      api_endpoint: config.api_endpoint.trim() || null,
      api_key: config.api_key.trim() || null,
      auto_emit_on_pos_payment: config.auto_emit_on_pos_payment,
      updated_at: new Date().toISOString(),
    };

    const { error } = config.id
      ? await db.from('dian_fiscal_configs').update(payload).eq('id', config.id)
      : await db.from('dian_fiscal_configs').insert(payload);

    if (error) throw error;
  },

  async listInvoices(ownerId: string, limit = 50): Promise<ElectronicInvoiceRecord[]> {
    const { data, error } = await db
      .from('electronic_invoices')
      .select('*')
      .eq('user_id', ownerId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as ElectronicInvoiceRecord[];
  },

  async testConnection(ownerId: string): Promise<{ ok: boolean; message?: string; error?: string }> {
    const { data, error } = await supabase.functions.invoke('dian-invoice-emitter', {
      body: { action: 'test_connection', owner_id: ownerId },
    });
    if (error) throw error;
    return data as { ok: boolean; message?: string; error?: string };
  },

  async emitInvoice(
    input: EmitInvoiceInput,
  ): Promise<{ ok: boolean; invoice?: ElectronicInvoiceRecord; error?: string }> {
    const { data, error } = await supabase.functions.invoke('dian-invoice-emitter', {
      body: {
        action: 'emit',
        owner_id: input.ownerId,
        order_id: input.orderId,
        document_type: input.documentType ?? 'pos_equivalent',
        customer_name: input.customerName?.trim() || 'Consumidor Final',
        customer_doc_number: input.customerDocNumber?.trim() || '222222222222',
        customer_email: input.customerEmail?.trim() || undefined,
        subtotal: input.subtotal,
        tax_amount: input.taxAmount,
        tip_amount: input.tipAmount ?? 0,
        total: input.total,
        items: input.items,
      },
    });
    if (error) throw error;
    return data as { ok: boolean; invoice?: ElectronicInvoiceRecord; error?: string };
  },

  /**
   * Emisión automática no bloqueante al completar un pago en POS:
   * solo invoca `dian-invoice-emitter` si el restaurante tiene `auto_emit_on_pos_payment = true`.
   */
  async maybeAutoEmitForOrder(
    input: EmitInvoiceInput,
  ): Promise<{ emitted: boolean; invoice?: ElectronicInvoiceRecord }> {
    try {
      const cfg = await this.getConfig(input.ownerId);
      if (!cfg || !cfg.auto_emit_on_pos_payment) {
        return { emitted: false };
      }
      const res = await this.emitInvoice(input);
      if (res.ok && res.invoice) {
        return { emitted: true, invoice: res.invoice };
      }
      return { emitted: false };
    } catch (err) {
      console.warn('[dianService] auto-emit skipped:', err);
      return { emitted: false };
    }
  },
};
