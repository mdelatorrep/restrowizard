import { describe, expect, it, vi, beforeEach } from 'vitest';

const { maybeSingleMock, invokeMock } = vi.hoisted(() => ({
  maybeSingleMock: vi.fn(),
  invokeMock: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: maybeSingleMock,
          order: vi.fn(() => ({ limit: vi.fn(async () => ({ data: [], error: null })) })),
        })),
      })),
    })),
    functions: {
      invoke: invokeMock,
    },
  },
}));

import { dianService } from './dian.service';

describe('dianService.maybeAutoEmitForOrder', () => {
  beforeEach(() => {
    maybeSingleMock.mockReset();
    invokeMock.mockReset();
  });

  it('skips emission when restaurant has no DIAN config or auto_emit_on_pos_payment is false', async () => {
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: null });
    const res1 = await dianService.maybeAutoEmitForOrder({
      ownerId: 'owner-1',
      orderId: 'ord-1',
      subtotal: 50000,
      taxAmount: 4000,
      total: 54000,
    });
    expect(res1.emitted).toBe(false);
    expect(invokeMock).not.toHaveBeenCalled();

    maybeSingleMock.mockResolvedValueOnce({
      data: { id: 'cfg-1', auto_emit_on_pos_payment: false },
      error: null,
    });
    const res2 = await dianService.maybeAutoEmitForOrder({
      ownerId: 'owner-1',
      orderId: 'ord-2',
      subtotal: 50000,
      taxAmount: 4000,
      total: 54000,
    });
    expect(res2.emitted).toBe(false);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('emits automatically via dian-invoice-emitter when auto_emit_on_pos_payment is true', async () => {
    maybeSingleMock.mockResolvedValueOnce({
      data: { id: 'cfg-1', nit: '900123456', legal_name: 'Resto SAS', auto_emit_on_pos_payment: true },
      error: null,
    });
    invokeMock.mockResolvedValueOnce({
      data: {
        ok: true,
        invoice: { id: 'inv-1', invoice_number: 'FE-10', cufe: 'cufe123', status: 'sandbox' },
      },
      error: null,
    });

    const res = await dianService.maybeAutoEmitForOrder({
      ownerId: 'owner-1',
      orderId: 'ord-3',
      subtotal: 80000,
      taxAmount: 6400,
      total: 86400,
    });

    expect(res.emitted).toBe(true);
    expect(res.invoice?.invoice_number).toBe('FE-10');
    expect(invokeMock).toHaveBeenCalledWith(
      'dian-invoice-emitter',
      expect.objectContaining({
        body: expect.objectContaining({
          action: 'emit',
          owner_id: 'owner-1',
          order_id: 'ord-3',
          total: 86400,
        }),
      }),
    );
  });
});
