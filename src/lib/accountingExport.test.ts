import { describe, expect, it } from 'vitest';
import { buildAccountingJournalCsv, sanitizeCsvCell } from './accountingExport';

describe('accountingExport', () => {
  it('neutralizes formula injection characters in CSV cells', () => {
    expect(sanitizeCsvCell('=CMD|"/C calc"!A0')).toBe('"\'=CMD|""/C calc""!A0"');
    expect(sanitizeCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(sanitizeCsvCell('@evil')).toBe("'@evil");
  });

  it('builds balanced double-entry journal rows with PUC codes and skips cancelled orders', () => {
    const csv = buildAccountingJournalCsv(
      [
        {
          created_at: '2026-11-20T18:30:00Z',
          order_number: 'ORD-10',
          customer_name: 'Ana Pérez',
          payment_method: 'Efectivo',
          subtotal: 100000,
          tax: 8000,
          tip_amount: 10000,
          total: 118000,
          status: 'completed',
        },
        {
          created_at: '2026-11-20T19:00:00Z',
          order_number: 'ORD-11',
          total: 50000,
          status: 'cancelled',
        },
      ],
      [
        {
          expense_date: '2026-11-20',
          category: 'Insumos y alimentos',
          vendor_name: 'Carnes del Valle',
          description: 'Compra lomo',
          amount: 250000,
          status: 'paid',
        },
      ],
      'siigo',
    );

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('ORD-10');
    expect(csv).not.toContain('ORD-11');
    // Caja (110505), Ventas (414005), Impoconsumo (240805), Propinas (281505)
    expect(csv).toContain(',110505,');
    expect(csv).toContain(',414005,');
    expect(csv).toContain(',240805,');
    expect(csv).toContain(',281505,');
    // Compra insumos (614005) y CxP (220505)
    expect(csv).toContain(',614005,');
    expect(csv).toContain(',220505,');
  });
});
