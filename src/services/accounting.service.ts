import { supabase } from '@/integrations/supabase/client';
import type { AccountingExpenseRow, AccountingOrderRow } from '@/lib/accountingExport';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const accountingService = {
  async fetchJournalPeriod(
    ownerId: string,
    days = 30,
  ): Promise<{ orders: AccountingOrderRow[]; expenses: AccountingExpenseRow[] }> {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const sinceDate = since.slice(0, 10);

    const [{ data: orders, error: oErr }, { data: expenses, error: eErr }] = await Promise.all([
      db
        .from('restaurant_orders')
        .select('created_at, order_number, customer_name, payment_method, subtotal, tax, tip_amount, total, status')
        .eq('user_id', ownerId)
        .gte('created_at', since)
        .order('created_at', { ascending: true })
        .limit(2000),
      db
        .from('finance_expenses')
        .select('expense_date, created_at, category, description, vendor_name, amount, status')
        .eq('user_id', ownerId)
        .gte('expense_date', sinceDate)
        .order('expense_date', { ascending: true })
        .limit(2000),
    ]);

    if (oErr) throw oErr;
    if (eErr) throw eErr;

    return {
      orders: (orders ?? []) as AccountingOrderRow[],
      expenses: (expenses ?? []) as AccountingExpenseRow[],
    };
  },
};
