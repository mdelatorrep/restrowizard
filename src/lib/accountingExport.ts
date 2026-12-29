/**
 * Exportación contable en formato CSV (UTF-8 con BOM) compatible con Siigo, Alegra y Excel.
 * Incluye mapeo de cuentas PUC estándar de restaurantes en Colombia y protección contra CSV injection.
 */

export type AccountingFormat = 'siigo' | 'alegra' | 'standard';

export interface AccountingOrderRow {
  created_at: string;
  order_number?: string | null;
  customer_name?: string | null;
  payment_method?: string | null;
  subtotal?: number | null;
  tax?: number | null;
  tip_amount?: number | null;
  total?: number | null;
  status?: string | null;
}

export interface AccountingExpenseRow {
  expense_date?: string | null;
  created_at?: string | null;
  category?: string | null;
  description?: string | null;
  vendor_name?: string | null;
  amount?: number | null;
  status?: string | null;
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.trimStart();
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
  if (/[",\r\n;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function toCsvLine(cells: unknown[]): string {
  return cells.map(sanitizeCsvCell).join(',');
}

function formatDateOnly(iso?: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

function pucForExpenseCategory(category?: string | null): string {
  const c = (category || '').toLowerCase();
  if (c.includes('nómina') || c.includes('nomina') || c.includes('personal') || c.includes('labor')) return '510506';
  if (c.includes('arriendo') || c.includes('alquiler') || c.includes('rent')) return '512010';
  if (c.includes('servicio') || c.includes('energ') || c.includes('agua') || c.includes('gas')) return '513530';
  if (c.includes('insumo') || c.includes('alimento') || c.includes('comida') || c.includes('food') || c.includes('compra')) return '614005';
  if (c.includes('marketing') || c.includes('publicidad')) return '523560';
  return '519595';
}

export function buildAccountingJournalCsv(
  orders: AccountingOrderRow[],
  expenses: AccountingExpenseRow[],
  format: AccountingFormat = 'siigo',
): string {
  const headers =
    format === 'alegra'
      ? ['Fecha', 'Tipo', 'Comprobante', 'Tercero', 'Cuenta PUC', 'Descripción', 'Débito (COP)', 'Crédito (COP)', 'Medio Pago']
      : ['Fecha', 'Tipo Comprobante', 'Número', 'Tercero', 'Cuenta Contable', 'Detalle', 'Débito', 'Crédito', 'Forma de Pago'];

  const lines: string[] = [toCsvLine(headers)];

  // Ventas (excluyendo canceladas)
  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    const date = formatDateOnly(o.created_at);
    const num = o.order_number || 'POS';
    const customer = o.customer_name || 'Consumidor Final';
    const method = o.payment_method || 'Efectivo';
    const total = Math.round(Number(o.total ?? 0));
    const tax = Math.round(Number(o.tax ?? 0));
    const tip = Math.round(Number(o.tip_amount ?? 0));
    const netSales = Math.max(0, total - tax - tip);
    const debitAccount = method.toLowerCase().includes('efect') || method.toLowerCase().includes('cash') ? '110505' : '111005';

    if (total <= 0) continue;

    // Débito a Caja / Bancos
    lines.push(toCsvLine([date, 'FV', num, customer, debitAccount, `Ingreso venta ${num}`, total, 0, method]));
    // Crédito a Ingresos Operacionales Restaurantes
    if (netSales > 0) {
      lines.push(toCsvLine([date, 'FV', num, customer, '414005', `Venta alimentos y bebidas ${num}`, 0, netSales, method]));
    }
    // Crédito a Impoconsumo / IVA por pagar
    if (tax > 0) {
      lines.push(toCsvLine([date, 'FV', num, customer, '240805', `Impoconsumo/IVA ${num}`, 0, tax, method]));
    }
    // Crédito a Propinas por pagar a terceros
    if (tip > 0) {
      lines.push(toCsvLine([date, 'FV', num, customer, '281505', `Propina voluntaria ${num}`, 0, tip, method]));
    }
  }

  // Gastos operativos
  for (const e of expenses) {
    const amount = Math.round(Number(e.amount ?? 0));
    if (amount <= 0) continue;
    const date = formatDateOnly(e.expense_date || e.created_at);
    const vendor = e.vendor_name || 'Proveedor General';
    const detail = e.description || e.category || 'Gasto operativo';
    const puc = pucForExpenseCategory(e.category);

    lines.push(toCsvLine([date, 'CE', '', vendor, puc, detail, amount, 0, e.status || 'registrado']));
    lines.push(toCsvLine([date, 'CE', '', vendor, '220505', `CxP / Pago ${detail}`, 0, amount, e.status || 'registrado']));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
