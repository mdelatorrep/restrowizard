/**
 * Utilidad de impresión térmica (80mm / 58mm) para recibos de venta y comandas de cocina.
 * Escapa todo contenido dinámico para prevenir XSS y abre una ventana de impresión limpia.
 */

export interface PrintableOrderItem {
  name: string;
  quantity: number;
  unitPrice: number;
  notes?: string | null;
}

export interface ThermalReceiptData {
  restaurantName: string;
  nit?: string | null;
  address?: string | null;
  phone?: string | null;
  resolutionText?: string | null;
  orderNumber?: string | null;
  invoiceNumber?: string | null;
  cufe?: string | null;
  tableLabel?: string | null;
  cashierName?: string | null;
  customerName?: string | null;
  date?: Date;
  items: PrintableOrderItem[];
  subtotal: number;
  taxLabel?: string;
  taxAmount?: number;
  tipAmount?: number;
  total: number;
  paymentMethod?: string | null;
  isPreBill?: boolean;
  paperWidthMm?: 58 | 80;
}

export interface KitchenTicketData {
  restaurantName: string;
  orderNumber?: string | null;
  tableLabel?: string | null;
  waiterName?: string | null;
  date?: Date;
  items: PrintableOrderItem[];
  isReprint?: boolean;
  paperWidthMm?: 58 | 80;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

import { getActiveLocaleConfig } from './localeConfig';

function formatMoney(amount: number): string {
  const { locale, currency } = getActiveLocaleConfig();
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'COP' || currency === 'CLP' || currency === 'ARS' ? 0 : 2,
    currencyDisplay: 'symbol',
  }).format(amount);
}

function formatDateLocal(date: Date): string {
  const { locale, timezone } = getActiveLocaleConfig();
  return date.toLocaleString(locale, {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function baseThermalStyles(widthMm: 58 | 80): string {
  return `
    @page { size: ${widthMm}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: ${widthMm}mm;
      margin: 0 auto;
      padding: 4mm 3mm;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${widthMm === 58 ? '11px' : '12px'};
      line-height: 1.35;
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .title { font-size: ${widthMm === 58 ? '14px' : '15px'}; font-weight: 700; margin: 0 0 2px; }
    .muted { font-size: 10px; }
    .sep { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; }
    .item-notes { font-size: 10px; padding-left: 10px; font-style: italic; }
    .total-row { font-size: 14px; font-weight: 700; margin-top: 4px; }
    .cufe { font-size: 9px; word-break: break-all; margin-top: 6px; }
    @media print {
      body { width: ${widthMm}mm; }
    }
  `;
}

export function buildThermalReceiptHtml(data: ThermalReceiptData): string {
  const widthMm = data.paperWidthMm ?? 80;
  const dt = data.date ?? new Date();
  const rowsHtml = data.items
    .map((it) => {
      const lineTotal = it.unitPrice * it.quantity;
      const notes = it.notes ? `<div class="item-notes">* ${escapeHtml(it.notes)}</div>` : '';
      return `
        <div class="row">
          <span>${it.quantity}x ${escapeHtml(it.name)}</span>
          <span>${formatMoney(lineTotal)}</span>
        </div>
        ${notes}
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(data.invoiceNumber || data.orderNumber || 'Recibo')}</title>
  <style>${baseThermalStyles(widthMm)}</style>
</head>
<body>
  <div class="center">
    <div class="title">${escapeHtml(data.restaurantName)}</div>
    ${data.nit ? `<div class="muted">NIT: ${escapeHtml(data.nit)}</div>` : ''}
    ${data.address ? `<div class="muted">${escapeHtml(data.address)}</div>` : ''}
    ${data.phone ? `<div class="muted">Tel: ${escapeHtml(data.phone)}</div>` : ''}
    ${data.resolutionText ? `<div class="muted">${escapeHtml(data.resolutionText)}</div>` : ''}
  </div>
  <div class="sep"></div>
  <div class="center bold">${data.isPreBill ? 'PRECUENTA (NO ES FACTURA)' : data.invoiceNumber ? `COMPROBANTE ${escapeHtml(data.invoiceNumber)}` : 'RECIBO DE VENTA'}</div>
  <div class="muted">Fecha: ${escapeHtml(formatDateLocal(dt))}</div>
  ${data.orderNumber ? `<div class="muted">Orden: #${escapeHtml(data.orderNumber)}</div>` : ''}
  ${data.tableLabel ? `<div class="muted">Mesa: ${escapeHtml(data.tableLabel)}</div>` : ''}
  ${data.cashierName ? `<div class="muted">Cajero: ${escapeHtml(data.cashierName)}</div>` : ''}
  ${data.customerName ? `<div class="muted">Cliente: ${escapeHtml(data.customerName)}</div>` : ''}
  <div class="sep"></div>
  ${rowsHtml}
  <div class="sep"></div>
  <div class="row"><span>Subtotal</span><span>${formatMoney(data.subtotal)}</span></div>
  ${(data.taxAmount ?? 0) > 0 ? `<div class="row"><span>${escapeHtml(data.taxLabel || 'Impuesto')}</span><span>${formatMoney(data.taxAmount ?? 0)}</span></div>` : ''}
  ${(data.tipAmount ?? 0) > 0 ? `<div class="row"><span>Propina voluntaria</span><span>${formatMoney(data.tipAmount ?? 0)}</span></div>` : ''}
  <div class="row total-row"><span>TOTAL</span><span>${formatMoney(data.total)}</span></div>
  ${data.paymentMethod ? `<div class="muted" style="margin-top:4px;">Pago: ${escapeHtml(data.paymentMethod)}</div>` : ''}
  ${data.cufe ? `<div class="cufe">CUFE/CUDE: ${escapeHtml(data.cufe)}</div>` : ''}
  <div class="sep"></div>
  <div class="center muted">¡Gracias por su visita! · RestroWizard</div>
</body>
</html>`;
}

export function buildKitchenTicketHtml(data: KitchenTicketData): string {
  const widthMm = data.paperWidthMm ?? 80;
  const dt = data.date ?? new Date();
  const rowsHtml = data.items
    .map((it) => {
      const notes = it.notes ? `<div class="item-notes">NOTA: ${escapeHtml(it.notes)}</div>` : '';
      return `
        <div class="row bold" style="font-size:14px; margin: 4px 0;">
          <span>${it.quantity}x ${escapeHtml(it.name)}</span>
        </div>
        ${notes}
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Comanda Cocina</title>
  <style>${baseThermalStyles(widthMm)}</style>
</head>
<body>
  <div class="center">
    <div class="title">${data.isReprint ? '*** REIMPRESIÓN COMANDA ***' : 'COMANDA DE COCINA'}</div>
    <div class="muted">${escapeHtml(data.restaurantName)}</div>
  </div>
  <div class="sep"></div>
  <div class="bold" style="font-size:14px;">${data.tableLabel ? `MESA: ${escapeHtml(data.tableLabel)}` : 'PARA LLEVAR / MOSTRADOR'}</div>
  <div class="muted">Hora: ${escapeHtml(formatDateLocal(dt))}</div>
  ${data.orderNumber ? `<div class="muted">Orden: #${escapeHtml(data.orderNumber)}</div>` : ''}
  ${data.waiterName ? `<div class="muted">Mesero: ${escapeHtml(data.waiterName)}</div>` : ''}
  <div class="sep"></div>
  ${rowsHtml}
  <div class="sep"></div>
</body>
</html>`;
}

export function printThermalDocument(html: string): boolean {
  if (typeof window === 'undefined') return false;
  const popup = window.open('', '_blank', 'width=360,height=640,noopener,noreferrer');
  if (!popup) return false;
  popup.document.open();
  popup.document.write(html);
  popup.document.close();
  popup.focus();
  window.setTimeout(() => {
    try {
      popup.print();
    } catch (err) {
      console.error('[posPrint] print error:', err);
    }
  }, 150);
  return true;
}
