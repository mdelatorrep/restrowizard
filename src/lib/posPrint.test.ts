import { describe, expect, it } from 'vitest';
import {
  buildKitchenTicketHtml,
  buildThermalReceiptHtml,
  escapeHtml,
} from './posPrint';

describe('posPrint', () => {
  it('escapes HTML special characters to prevent XSS', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
  });

  it('builds 80mm thermal receipt HTML with NIT, items, tax, tip and CUFE', () => {
    const html = buildThermalReceiptHtml({
      restaurantName: 'Clutch & Grill <VIP>',
      nit: '900123456-7',
      invoiceNumber: 'FE-102',
      cufe: 'abc123cufe',
      tableLabel: 'Mesa 4',
      items: [
        { name: 'Hamburguesa Clásica', quantity: 2, unitPrice: 30000, notes: 'Sin cebolla' },
      ],
      subtotal: 60000,
      taxLabel: 'Impoconsumo 8%',
      taxAmount: 4800,
      tipAmount: 6000,
      total: 70800,
      paymentMethod: 'Tarjeta',
    });

    expect(html).toContain('Clutch &amp; Grill &lt;VIP&gt;');
    expect(html).toContain('NIT: 900123456-7');
    expect(html).toContain('COMPROBANTE FE-102');
    expect(html).toContain('2x Hamburguesa Clásica');
    expect(html).toContain('* Sin cebolla');
    expect(html).toContain('CUFE/CUDE: abc123cufe');
    expect(html).toContain('width: 80mm');
  });

  it('builds kitchen comanda ticket marking reprints', () => {
    const html = buildKitchenTicketHtml({
      restaurantName: 'Mi Restaurante',
      tableLabel: 'Terraza 2',
      orderNumber: 'ORD-55',
      isReprint: true,
      items: [{ name: 'Churrasco 300g', quantity: 1, unitPrice: 48000, notes: 'Término medio' }],
    });

    expect(html).toContain('REIMPRESIÓN COMANDA');
    expect(html).toContain('MESA: Terraza 2');
    expect(html).toContain('1x Churrasco 300g');
    expect(html).toContain('NOTA: Término medio');
  });
});
