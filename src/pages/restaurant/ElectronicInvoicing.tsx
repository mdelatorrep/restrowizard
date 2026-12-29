import React, { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  FileText,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Send,
  Printer,
  ShieldCheck,
  Settings2,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useOwnerScopedUser } from '@/hooks/useOwnerScopedUser';
import { useToast } from '@/hooks/use-toast';
import { buildThermalReceiptHtml, printThermalDocument } from '@/lib/posPrint';

interface DianConfig {
  id?: string;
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

interface ElectronicInvoiceRow {
  id: string;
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

const DEFAULT_CONFIG: DianConfig = {
  nit: '',
  dv: '',
  legal_name: '',
  tax_regime: 'responsable_impoconsumo',
  provider: 'sandbox',
  is_sandbox: true,
  is_active: false,
  resolution_number: '',
  prefix: 'FE',
  range_from: 1,
  range_to: 10000,
  current_number: 0,
  resolution_valid_from: '',
  resolution_valid_to: '',
  software_id: '',
  api_endpoint: '',
  api_key: '',
  auto_emit_on_pos_payment: false,
};

const PROVIDERS = [
  { id: 'sandbox', name: 'Modo Pruebas (Sandbox local)' },
  { id: 'facturatech', name: 'Facturatech (DIAN API)' },
  { id: 'alegra', name: 'Alegra (API REST)' },
  { id: 'siigo', name: 'Siigo (UBL 2.1)' },
  { id: 'tusfacturas', name: 'TusFacturas' },
  { id: 'carvajal', name: 'Carvajal Tecnología' },
] as const;

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  accepted: { label: 'Aceptada DIAN', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  sent: { label: 'Enviada', className: 'bg-blue-500/15 text-blue-700 dark:text-blue-300' },
  sandbox: { label: 'Prueba (Sandbox)', className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  pending: { label: 'Pendiente', className: 'bg-muted text-muted-foreground' },
  rejected: { label: 'Rechazada', className: 'bg-destructive/15 text-destructive' },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export default function ElectronicInvoicing() {
  const owner = useOwnerScopedUser();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [emitting, setEmitting] = useState(false);
  const [config, setConfig] = useState<DianConfig>(DEFAULT_CONFIG);
  const [invoices, setInvoices] = useState<ElectronicInvoiceRow[]>([]);

  // Quick emit form
  const [docType, setDocType] = useState<'pos_equivalent' | 'invoice' | 'credit_note'>('pos_equivalent');
  const [customerName, setCustomerName] = useState('Consumidor Final');
  const [customerDocNumber, setCustomerDocNumber] = useState('222222222222');
  const [customerEmail, setCustomerEmail] = useState('');
  const [subtotalInput, setSubtotalInput] = useState('');
  const [taxInput, setTaxInput] = useState('');

  const loadData = useCallback(async () => {
    if (!owner?.id) return;
    setLoading(true);
    try {
      const [{ data: cfg }, { data: invs }] = await Promise.all([
        db.from('dian_fiscal_configs').select('*').eq('user_id', owner.id).maybeSingle(),
        db
          .from('electronic_invoices')
          .select('*')
          .eq('user_id', owner.id)
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      if (cfg) {
        setConfig({
          id: cfg.id,
          nit: cfg.nit || '',
          dv: cfg.dv || '',
          legal_name: cfg.legal_name || '',
          tax_regime: cfg.tax_regime || 'responsable_impoconsumo',
          provider: cfg.provider || 'sandbox',
          is_sandbox: cfg.is_sandbox ?? true,
          is_active: cfg.is_active ?? false,
          resolution_number: cfg.resolution_number || '',
          prefix: cfg.prefix || 'FE',
          range_from: Number(cfg.range_from ?? 1),
          range_to: Number(cfg.range_to ?? 10000),
          current_number: Number(cfg.current_number ?? 0),
          resolution_valid_from: cfg.resolution_valid_from || '',
          resolution_valid_to: cfg.resolution_valid_to || '',
          software_id: cfg.software_id || '',
          api_endpoint: cfg.api_endpoint || '',
          api_key: cfg.api_key || '',
          auto_emit_on_pos_payment: cfg.auto_emit_on_pos_payment ?? false,
        });
      }
      if (Array.isArray(invs)) {
        setInvoices(invs as ElectronicInvoiceRow[]);
      }
    } catch (err) {
      console.error('[ElectronicInvoicing] load error:', err);
    } finally {
      setLoading(false);
    }
  }, [owner?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!owner?.id) return;
    if (!config.nit.trim() || !config.legal_name.trim()) {
      toast({
        title: 'Campos obligatorios',
        description: 'Completa el NIT y la razón social del restaurante.',
        variant: 'destructive',
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        user_id: owner.id,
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
      toast({
        title: 'Configuración DIAN guardada',
        description: 'Tu llave API se almacena cifrada en Vault y nunca queda expuesta en claro.',
      });
      await loadData();
    } catch (err) {
      toast({
        title: 'Error al guardar',
        description: err instanceof Error ? err.message : 'No se pudo guardar la configuración.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke('dian-invoice-emitter', {
        body: { action: 'test_connection', owner_id: owner?.id },
      });
      if (error) throw error;
      if (data?.ok) {
        toast({ title: 'Conexión verificada', description: data.message });
      } else {
        toast({
          title: 'Validación incompleta',
          description: data?.error || 'Revisa tus credenciales.',
          variant: 'destructive',
        });
      }
    } catch (err) {
      toast({
        title: 'Error de conexión',
        description: err instanceof Error ? err.message : 'No se pudo validar el proveedor.',
        variant: 'destructive',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleEmitDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    const subtotal = Number(subtotalInput) || 0;
    const tax = Number(taxInput) || 0;
    const total = subtotal + tax;
    if (total <= 0) {
      toast({
        title: 'Monto inválido',
        description: 'Ingresa un subtotal mayor a cero.',
        variant: 'destructive',
      });
      return;
    }

    setEmitting(true);
    try {
      const { data, error } = await supabase.functions.invoke('dian-invoice-emitter', {
        body: {
          action: 'emit',
          owner_id: owner?.id,
          document_type: docType,
          customer_name: customerName.trim() || 'Consumidor Final',
          customer_doc_number: customerDocNumber.trim() || '222222222222',
          customer_email: customerEmail.trim() || undefined,
          subtotal,
          tax_amount: tax,
          total,
          items: [{ name: 'Consumo en restaurante', quantity: 1, price: subtotal }],
        },
      });
      if (error) throw error;
      if (!data?.ok) {
        toast({
          title: 'Documento rechazado',
          description: data?.error || 'El proveedor devolvió un error.',
          variant: 'destructive',
        });
      } else {
        toast({
          title: `Comprobante ${data.invoice?.invoice_number} emitido`,
          description:
            data.invoice?.status === 'sandbox'
              ? 'Registrado en modo pruebas (sin validez fiscal).'
              : 'Enviado al proveedor tecnológico DIAN.',
        });
        setSubtotalInput('');
        setTaxInput('');
      }
      await loadData();
    } catch (err) {
      toast({
        title: 'Error al emitir documento',
        description: err instanceof Error ? err.message : 'Verifica tu configuración DIAN.',
        variant: 'destructive',
      });
    } finally {
      setEmitting(false);
    }
  };

  const handlePrintInvoice = (inv: ElectronicInvoiceRow) => {
    const html = buildThermalReceiptHtml({
      restaurantName: config.legal_name || 'Mi Restaurante',
      nit: config.nit ? `${config.nit}${config.dv ? `-${config.dv}` : ''}` : undefined,
      resolutionText: config.resolution_number
        ? `Res. DIAN ${config.resolution_number} (${config.prefix} ${config.range_from}-${config.range_to})`
        : undefined,
      invoiceNumber: inv.invoice_number,
      cufe: inv.cufe,
      customerName: `${inv.customer_name} (${inv.customer_doc_number})`,
      date: new Date(inv.emitted_at || inv.created_at),
      items: [{ name: 'Consumo facturado', quantity: 1, unitPrice: Number(inv.subtotal) }],
      subtotal: Number(inv.subtotal),
      taxLabel: 'Impoconsumo / IVA',
      taxAmount: Number(inv.tax_amount),
      tipAmount: Number(inv.tip_amount),
      total: Number(inv.total),
    });
    if (!printThermalDocument(html)) {
      toast({
        title: 'Ventana bloqueada',
        description: 'Permite ventanas emergentes para imprimir el comprobante térmico.',
        variant: 'destructive',
      });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground p-8">
        <Loader2 className="h-5 w-5 animate-spin" /> Cargando módulo de facturación DIAN…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <FileText className="h-7 w-7 text-primary" />
            Facturación Electrónica DIAN
          </h1>
          <p className="text-muted-foreground">
            Configura tu resolución DIAN, conecta tu proveedor tecnológico y emite comprobantes electrónicos desde el POS.
          </p>
        </div>
        <Badge
          variant="outline"
          className={
            config.is_sandbox || config.provider === 'sandbox'
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }
        >
          {config.is_sandbox || config.provider === 'sandbox'
            ? 'Modo Pruebas (Sandbox)'
            : `Producción · ${config.provider}`}
        </Badge>
      </div>

      <Tabs defaultValue="config" className="space-y-6">
        <TabsList>
          <TabsTrigger value="config">
            <Settings2 className="h-4 w-4 mr-1.5" />
            Configuración Fiscal y Proveedor
          </TabsTrigger>
          <TabsTrigger value="emit">
            <Send className="h-4 w-4 mr-1.5" />
            Emitir y Consultar ({invoices.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="config">
          <form onSubmit={handleSaveConfig} className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Datos tributarios y resolución DIAN</CardTitle>
                <CardDescription>
                  Información fiscal que aparece en los comprobantes electrónicos y tickets térmicos.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="dian-nit">NIT *</Label>
                  <Input
                    id="dian-nit"
                    placeholder="900123456"
                    value={config.nit}
                    onChange={(e) => setConfig({ ...config, nit: e.target.value })}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="dian-dv">Dígito de verificación (DV)</Label>
                  <Input
                    id="dian-dv"
                    maxLength={2}
                    placeholder="7"
                    value={config.dv}
                    onChange={(e) => setConfig({ ...config, dv: e.target.value })}
                  />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="dian-legal">Razón social *</Label>
                  <Input
                    id="dian-legal"
                    placeholder="Mi Restaurante S.A.S."
                    value={config.legal_name}
                    onChange={(e) => setConfig({ ...config, legal_name: e.target.value })}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label>Régimen tributario</Label>
                  <Select
                    value={config.tax_regime}
                    onValueChange={(v) =>
                      setConfig({ ...config, tax_regime: v as DianConfig['tax_regime'] })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="responsable_impoconsumo">Responsable de Impoconsumo (8%)</SelectItem>
                      <SelectItem value="responsable_iva">Responsable de IVA (19%)</SelectItem>
                      <SelectItem value="regimen_simple">Régimen Simple de Tributación (RST)</SelectItem>
                      <SelectItem value="no_responsable_iva">No responsable de IVA</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="dian-res">Número de resolución DIAN</Label>
                  <Input
                    id="dian-res"
                    placeholder="18764000000001"
                    value={config.resolution_number}
                    onChange={(e) => setConfig({ ...config, resolution_number: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="dian-prefix">Prefijo autorizado</Label>
                  <Input
                    id="dian-prefix"
                    placeholder="FE"
                    value={config.prefix}
                    onChange={(e) => setConfig({ ...config, prefix: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="dian-from">Desde</Label>
                    <Input
                      id="dian-from"
                      type="number"
                      min={1}
                      value={config.range_from}
                      onChange={(e) => setConfig({ ...config, range_from: Number(e.target.value) })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="dian-to">Hasta</Label>
                    <Input
                      id="dian-to"
                      type="number"
                      min={1}
                      value={config.range_to}
                      onChange={(e) => setConfig({ ...config, range_to: Number(e.target.value) })}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-primary" />
                  Proveedor tecnológico autorizado
                </CardTitle>
                <CardDescription>
                  La llave privada se cifra automáticamente en Supabase Vault al guardar.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Proveedor DIAN</Label>
                    <Select
                      value={config.provider}
                      onValueChange={(v) =>
                        setConfig({
                          ...config,
                          provider: v as DianConfig['provider'],
                          is_sandbox: v === 'sandbox' ? true : config.is_sandbox,
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PROVIDERS.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="dian-software">Software ID / ID de cliente</Label>
                    <Input
                      id="dian-software"
                      placeholder="Opcional según proveedor"
                      value={config.software_id}
                      onChange={(e) => setConfig({ ...config, software_id: e.target.value })}
                    />
                  </div>
                  {config.provider !== 'sandbox' && (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="dian-endpoint">Endpoint API del proveedor</Label>
                        <Input
                          id="dian-endpoint"
                          type="url"
                          placeholder="https://api.proveedor-dian.co/v1/invoices"
                          value={config.api_endpoint}
                          onChange={(e) => setConfig({ ...config, api_endpoint: e.target.value })}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="dian-apikey">Llave API / Token privado</Label>
                        <Input
                          id="dian-apikey"
                          type="password"
                          placeholder={config.api_key ? config.api_key : 'Pegar token del proveedor'}
                          value={config.api_key}
                          onChange={(e) => setConfig({ ...config, api_key: e.target.value })}
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t">
                  <div className="flex items-center gap-6">
                    <div className="flex items-center gap-2">
                      <Switch
                        id="dian-sandbox"
                        checked={config.provider === 'sandbox' ? true : config.is_sandbox}
                        disabled={config.provider === 'sandbox'}
                        onCheckedChange={(v) => setConfig({ ...config, is_sandbox: v })}
                      />
                      <Label htmlFor="dian-sandbox">Modo pruebas (Sandbox)</Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        id="dian-auto"
                        checked={config.auto_emit_on_pos_payment}
                        onCheckedChange={(v) => setConfig({ ...config, auto_emit_on_pos_payment: v })}
                      />
                      <Label htmlFor="dian-auto">Emitir al cobrar en POS</Label>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={testing || !config.id}
                      onClick={() => void handleTestConnection()}
                    >
                      {testing && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                      Probar conexión
                    </Button>
                    <Button type="submit" disabled={saving}>
                      {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                      Guardar configuración
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </form>
        </TabsContent>

        <TabsContent value="emit" className="space-y-6">
          {!config.id && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
              <AlertTriangle className="h-4 w-4 mt-0.5 text-amber-600 shrink-0" />
              <span>Guarda primero tu NIT y razón social en la pestaña de Configuración Fiscal para poder emitir comprobantes.</span>
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Emisión manual / prueba de documento electrónico</CardTitle>
              <CardDescription>
                Consecutivo actual: <strong>{config.prefix}-{config.current_number}</strong> (siguiente:{' '}
                {config.prefix}-{Math.max(config.current_number + 1, config.range_from)}).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleEmitDocument} className="grid gap-4 md:grid-cols-3">
                <div className="space-y-2">
                  <Label>Tipo de documento</Label>
                  <Select
                    value={docType}
                    onValueChange={(v) => setDocType(v as 'pos_equivalent' | 'invoice' | 'credit_note')}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pos_equivalent">Documento Equivalente POS</SelectItem>
                      <SelectItem value="invoice">Factura Electrónica de Venta</SelectItem>
                      <SelectItem value="credit_note">Nota Crédito</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cust-name">Nombre / Razón social cliente</Label>
                  <Input
                    id="cust-name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cust-doc">Cédula / NIT cliente</Label>
                  <Input
                    id="cust-doc"
                    value={customerDocNumber}
                    onChange={(e) => setCustomerDocNumber(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cust-email">Correo para copia PDF/XML</Label>
                  <Input
                    id="cust-email"
                    type="email"
                    placeholder="cliente@correo.com"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="emit-sub">Subtotal (COP) *</Label>
                  <Input
                    id="emit-sub"
                    type="number"
                    min={1}
                    placeholder="85000"
                    value={subtotalInput}
                    onChange={(e) => setSubtotalInput(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="emit-tax">Impoconsumo / IVA (COP)</Label>
                  <Input
                    id="emit-tax"
                    type="number"
                    min={0}
                    placeholder="6800"
                    value={taxInput}
                    onChange={(e) => setTaxInput(e.target.value)}
                  />
                </div>
                <div className="md:col-span-3 flex justify-end">
                  <Button type="submit" disabled={emitting || !config.id}>
                    {emitting ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 mr-2" />
                    )}
                    Emitir comprobante
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Historial de comprobantes electrónicos</CardTitle>
            </CardHeader>
            <CardContent>
              {invoices.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">
                  Aún no hay documentos electrónicos emitidos.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Número</TableHead>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Total</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>CUFE / CUDE</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoices.map((inv) => {
                      const st = STATUS_BADGE[inv.status] ?? STATUS_BADGE.pending;
                      return (
                        <TableRow key={inv.id}>
                          <TableCell className="font-mono font-medium">{inv.invoice_number}</TableCell>
                          <TableCell>
                            <div className="text-sm">{inv.customer_name}</div>
                            <div className="text-xs text-muted-foreground">{inv.customer_doc_number}</div>
                          </TableCell>
                          <TableCell>${Math.round(Number(inv.total)).toLocaleString('es-CO')}</TableCell>
                          <TableCell>
                            <Badge className={st.className}>{st.label}</Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs max-w-[180px] truncate" title={inv.cufe || ''}>
                            {inv.cufe || '—'}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handlePrintInvoice(inv)}
                              title="Imprimir ticket térmico 80mm"
                            >
                              <Printer className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
