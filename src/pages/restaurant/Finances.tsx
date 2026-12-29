import React, { Suspense, lazy, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DollarSign, PieChart, Receipt, CalendarClock, Waves, Scale, Loader2, Download } from 'lucide-react';
import AdvancedFinancesDashboard from '@/components/finances/AdvancedFinancesDashboard';
import { ModulePageLayout, PageHeader, ResponsiveTabs, TabsContent } from '@/components/layout';
import { Button } from '@/components/ui/button';
import { useOwnerScopedUser } from '@/hooks/useOwnerScopedUser';
import { useToast } from '@/hooks/use-toast';
import { buildAccountingJournalCsv, downloadCsvFile } from '@/lib/accountingExport';
import { accountingService } from '@/services/accounting.service';

// Pestañas de finanzas integrales: se cargan al abrirlas.
const ExpensesPanel = lazy(() => import('@/components/finances/integral/ExpensesPanel'));
const PayablesPanel = lazy(() => import('@/components/finances/integral/PayablesPanel'));
const CashFlowPanel = lazy(() => import('@/components/finances/integral/CashFlowPanel'));
const ReconciliationPanel = lazy(() => import('@/components/finances/integral/ReconciliationPanel'));

const TABS = [
  { value: 'pnl', label: 'Rentabilidad', icon: PieChart },
  { value: 'expenses', label: 'Gastos', icon: Receipt },
  { value: 'payables', label: 'Cuentas por pagar', icon: CalendarClock },
  { value: 'cashflow', label: 'Flujo de caja', icon: Waves },
  { value: 'reconciliation', label: 'Conciliación', icon: Scale },
];

const Loading = () => (
  <div className="flex min-h-[30vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
);

const Finances: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const owner = useOwnerScopedUser();
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);
  const tab = TABS.some(t => t.value === searchParams.get('tab')) ? (searchParams.get('tab') as string) : 'pnl';

  const handleExportAccounting = async () => {
    if (!owner?.id) return;
    setExporting(true);
    try {
      const { orders, expenses } = await accountingService.fetchJournalPeriod(owner.id, 30);
      const csv = buildAccountingJournalCsv(orders, expenses, 'siigo');
      const today = new Date().toISOString().slice(0, 10);
      downloadCsvFile(`restrowizard-contabilidad-siigo-${today}.csv`, csv);
      toast({
        title: 'Exportación contable lista',
        description: `Se exportaron ${orders.length} ventas y ${expenses.length} gastos con cuentas PUC (Siigo / Alegra).`,
      });
    } catch (err) {
      toast({
        title: 'Error al exportar contabilidad',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
        variant: 'destructive',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <ModulePageLayout>
      <PageHeader
        title="Centro Financiero"
        description="Rentabilidad, gastos, pagos, caja y conciliación del negocio en un solo lugar"
        icon={DollarSign}
        actions={
          <Button variant="outline" size="sm" onClick={() => void handleExportAccounting()} disabled={exporting}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Download className="h-4 w-4 mr-2" />}
            Exportar Siigo / Alegra (CSV)
          </Button>
        }
      />
      <ResponsiveTabs tabs={TABS} value={tab} onValueChange={v => setSearchParams({ tab: v })}>
        <TabsContent value="pnl"><AdvancedFinancesDashboard /></TabsContent>
        <TabsContent value="expenses"><Suspense fallback={<Loading />}><ExpensesPanel /></Suspense></TabsContent>
        <TabsContent value="payables"><Suspense fallback={<Loading />}><PayablesPanel /></Suspense></TabsContent>
        <TabsContent value="cashflow"><Suspense fallback={<Loading />}><CashFlowPanel /></Suspense></TabsContent>
        <TabsContent value="reconciliation"><Suspense fallback={<Loading />}><ReconciliationPanel /></Suspense></TabsContent>
      </ResponsiveTabs>
    </ModulePageLayout>
  );
};

export default Finances;
