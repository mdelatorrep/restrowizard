import { useState, useEffect } from 'react';
import { usePOSSession } from '@/hooks/usePOSSession';
import { usePOSCart } from '@/hooks/usePOSCart';
import { usePOSTables } from '@/hooks/usePOSTables';
import { usePOSPayment, PaymentSplit } from '@/hooks/usePOSPayment';
import { usePOSDiscounts } from '@/hooks/usePOSDiscounts';
import { useMenuItemsData } from '@/hooks/useMenuItemsData';
import { useLoyaltyData } from '@/hooks/useLoyaltyData';
import { useInventoryDeduction } from '@/hooks/useInventoryDeduction';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { OpenSessionDialog } from '@/components/pos/OpenSessionDialog';
import { CloseSessionDialog } from '@/components/pos/CloseSessionDialog';
import { PaymentDialog } from '@/components/pos/PaymentDialog';
import { MenuGrid } from '@/components/pos/MenuGrid';
import { CartPanel } from '@/components/pos/CartPanel';
import { POSHeader } from '@/components/pos/POSHeader';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { useOwnerScopedUser } from '@/hooks/useOwnerScopedUser';
import { useBusinessTaxConfig } from '@/hooks/useBusinessTaxConfig';
import { useMenuAvailability } from '@/hooks/useMenuAvailability';
import { principalPaymentMethod } from '@/lib/paymentMethods';
import { buildThermalReceiptHtml, printThermalDocument } from '@/lib/posPrint';
import { dianService } from '@/services/dian.service';
import { toast as sonnerToast } from 'sonner';
import type { TablesInsert } from '@/integrations/supabase/types';

interface SelectedCustomer {
  id: string;
  customer_name?: string | null;
  name?: string | null;
  customer_email?: string | null;
  email?: string | null;
  phone?: string | null;
  lifetime_points?: number | null;
  total_points?: number | null;
}

interface MenuItemPick {
  id: string;
  name: string;
  price: number | string;
}

// MenuGrid / CartPanel / POSHeader / Dialog components extracted to src/components/pos/

// Main POS Component
const POS = () => {
  const user = useOwnerScopedUser(); // datos del negocio: id del dueño
  const { toast } = useToast();
  const { taxConfig, allowOversell } = useBusinessTaxConfig();
  const { outOfStockIds } = useMenuAvailability();
  const taxRatePct = Math.round((taxConfig.rate || 0) * 100);
  const { currentSession, hasOpenSession, openSession, closeSession, loading: sessionLoading } = usePOSSession();
  const { cart, items, addItem, removeItem, updateItemQuantity, clearCart, total, subtotal, taxAmount } = usePOSCart(taxRatePct, !!taxConfig.included_in_price);
  const { tables, updateTableStatus, releaseTable } = usePOSTables();
  const { processPayment } = usePOSPayment();
  const { discounts, applyDiscount: validateDiscount } = usePOSDiscounts();
  const { menuItems, loading: menuLoading } = useMenuItemsData();
  const { customers, awardPoints } = useLoyaltyData();
  const { deductInventoryForOrder } = useInventoryDeduction();
  
  // Offline sync
  const {
    isOnline,
    isSyncing,
    pendingCount,
    lastSyncAt,
    syncErrors,
    saveSaleOffline,
    syncPendingSales,
    retryFailedSales,
    getPendingSales,
    clearPendingSales,
    cacheProductsForOffline
  } = useOfflineSync();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [openSessionDialog, setOpenSessionDialog] = useState(false);
  const [closeSessionDialog, setCloseSessionDialog] = useState(false);
  const [paymentDialog, setPaymentDialog] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<SelectedCustomer | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');

  // Cache products for offline use when they load
  useEffect(() => {
    if (menuItems.length > 0) {
      cacheProductsForOffline(menuItems);
    }
  }, [menuItems, cacheProductsForOffline]);

  // Get unique categories
  const categories = [...new Set(menuItems.filter(i => i.category).map(i => i.category))];

  // Filter menu items
  const filteredItems = menuItems.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = !selectedCategory || item.category === selectedCategory;
    return matchesSearch && matchesCategory && item.is_available;
  });

  const handleAddToCart = (item: MenuItemPick) => {
    // BL-07: avisar/bloquear cuando algún ingrediente está en stock 0
    if (outOfStockIds.has(item.id)) {
      if (!allowOversell) {
        toast({
          title: 'Producto agotado',
          description: `${item.name} no tiene ingredientes suficientes en inventario.`,
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: 'Sin stock suficiente',
        description: `${item.name} no tiene ingredientes en inventario. Se permite la venta porque "permitir vender sin stock" está activado.`,
      });
    }
    addItem({
      menu_item_id: item.id,
      name: item.name,
      price: Number(item.price)
    });
  };

  const handleOpenSession = async (name: string, amount: number) => {
    await openSession(name, amount);
  };

  const handleCloseSession = async (amount: number, notes?: string) => {
    await closeSession(amount, notes);
  };

  const handlePayment = async (payments: PaymentSplit[], tipAmount: number) => {
    if (!user?.id || items.length === 0) return;

    const saleId = `sale-${Date.now()}-${Math.random().toString(36).substring(7)}`;
    const offlineTableObj = selectedTable ? tables.find(t => t.id === selectedTable) : null;
    const snapshotItems = items.map(i => ({
      name: i.name,
      quantity: i.quantity,
      unitPrice: i.price,
      notes: i.notes,
    }));

    const saleData = {
      id: saleId,
      tableId: selectedTable,
      tableName: offlineTableObj?.table_number?.toString(),
      sessionId: currentSession?.id ?? null,
      guestsCount: Math.max(1, Number(offlineTableObj?.capacity) || 1),
      orderType: selectedTable ? 'dine_in' : 'takeout',
      items: items.map(i => ({
        id: i.menu_item_id,
        name: i.name,
        price: i.price,
        quantity: i.quantity
      })),
      subtotal: subtotal,
      discountAmount: 0,
      taxAmount: taxAmount,
      tipAmount: tipAmount,
      total: total + tipAmount,
      payments: payments.map(p => ({
        methodId: p.method_id,
        methodName: p.method_name,
        amount: p.amount,
        reference: p.reference,
      })),
      customerName: selectedCustomer?.customer_name ?? undefined,
      createdAt: new Date().toISOString()
    };

    // If offline, save locally
    if (!isOnline) {
      const saved = await saveSaleOffline(saleData);
      if (saved) {
        clearCart();
        setSelectedCustomer(null);
        if (selectedTable) {
          setSelectedTable(null);
        }
        toast({
          title: "Venta guardada offline",
          description: "Se sincronizará cuando haya conexión"
        });
      }
      return;
    }

    try {
      const paymentMethod = principalPaymentMethod(payments);
      const tableObj = selectedTable ? tables.find(t => t.id === selectedTable) : null;
      const guestsCount = Math.max(1, Number(tableObj?.capacity) || 1);

      const orderPayload = {
        user_id: user.id,
        session_id: currentSession?.id,
        table_id: selectedTable,
        items: items.map(i => ({
          menu_item_id: i.menu_item_id,
          name: i.name,
          price: i.price,
          quantity: i.quantity
        })),
        subtotal: subtotal,
        tax_amount: taxAmount,
        tip_amount: tipAmount,
        total: total + tipAmount,
        status: 'completed',
        order_type: selectedTable ? 'dine_in' : 'takeout',
        sales_channel: 'pos',
        is_pos_order: true,
        guests_count: guestsCount,
        payment_method: paymentMethod,
        payment_status: 'paid',
      } as unknown as TablesInsert<'restaurant_orders'>;

      const { data: order, error: orderError } = await supabase
        .from('restaurant_orders')
        .insert(orderPayload)
        .select()
        .single();

      if (orderError) throw orderError;

      await processPayment(order.id, payments, tipAmount);

      if (selectedCustomer) {
        const pointsToAward = Math.floor(total / 1000);
        if (pointsToAward > 0) {
          await awardPoints(selectedCustomer.id, pointsToAward, 'Compra en POS');
        }
      }

      // Emisión DIAN automática (no bloqueante) si está habilitada
      const dianRes = await dianService.maybeAutoEmitForOrder({
        ownerId: user.id,
        orderId: order.id,
        customerName: selectedCustomer?.customer_name ?? undefined,
        customerEmail: selectedCustomer?.customer_email ?? selectedCustomer?.email ?? undefined,
        subtotal,
        taxAmount,
        tipAmount,
        total: total + tipAmount,
        items: snapshotItems.map(i => ({ name: i.name, quantity: i.quantity, price: i.unitPrice })),
      });

      const receiptHtml = buildThermalReceiptHtml({
        restaurantName: 'RestroWizard POS',
        orderNumber: order.order_number != null ? String(order.order_number) : null,
        invoiceNumber: dianRes.invoice?.invoice_number ?? null,
        cufe: dianRes.invoice?.cufe ?? null,
        tableLabel: tableObj?.table_number != null ? String(tableObj.table_number) : null,
        cashierName: currentSession?.cashier_name ?? null,
        customerName: selectedCustomer?.customer_name ?? null,
        items: snapshotItems,
        subtotal,
        taxLabel: taxConfig.label,
        taxAmount,
        tipAmount,
        total: total + tipAmount,
        paymentMethod,
      });

      if (selectedTable) {
        await releaseTable(selectedTable);
        setSelectedTable(null);
      }

      clearCart();
      setSelectedCustomer(null);

      sonnerToast.success(
        dianRes.emitted && dianRes.invoice
          ? `¡Venta completada! #${order.order_number} · DIAN ${dianRes.invoice.invoice_number}`
          : `¡Venta completada! Orden #${order.order_number}`,
        {
          action: {
            label: 'Imprimir recibo 80mm',
            onClick: () => printThermalDocument(receiptHtml),
          },
        },
      );

    } catch (error: unknown) {
      console.error('Error completing sale:', error);
      const errMsg = error instanceof Error ? error.message : String(error);

      // If network error, save offline
      if (errMsg.includes('Failed to fetch') || errMsg.includes('NetworkError') || !navigator.onLine) {
        const saved = await saveSaleOffline(saleData);
        if (saved) {
          clearCart();
          setSelectedCustomer(null);
          if (selectedTable) {
            setSelectedTable(null);
          }
          toast({
            title: "Guardado offline",
            description: "La venta se sincronizará cuando haya conexión"
          });
          return;
        }
      }

      toast({
        title: "Error al completar venta",
        description: errMsg,
        variant: "destructive"
      });
    }
  };

  // Auto-open session dialog if no session
  useEffect(() => {
    if (!sessionLoading && !hasOpenSession) {
      setOpenSessionDialog(true);
    }
  }, [sessionLoading, hasOpenSession]);

  if (sessionLoading || menuLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col">
      <POSHeader
        hasOpenSession={hasOpenSession}
        currentSession={currentSession}
        isOnline={isOnline}
        pendingCount={pendingCount}
        onOpenSession={() => setOpenSessionDialog(true)}
        onCloseSession={() => setCloseSessionDialog(true)}
      />

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        <MenuGrid
          items={filteredItems}
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onAddToCart={handleAddToCart}
          disabled={!hasOpenSession}
          outOfStockIds={outOfStockIds}
        />

        <CartPanel
          items={items}
          subtotal={subtotal}
          taxAmount={taxAmount}
          taxLabel={taxConfig.label || (taxConfig.type === 'impoconsumo' ? 'Impoconsumo' : taxConfig.type === 'iva' ? 'IVA' : 'Impuesto')}
          total={total}
          hasOpenSession={hasOpenSession}
          tables={tables}
          selectedTable={selectedTable}
          onSelectTable={setSelectedTable}
          customers={customers}
          customerSearch={customerSearch}
          onCustomerSearchChange={setCustomerSearch}
          selectedCustomer={selectedCustomer}
          onSelectCustomer={setSelectedCustomer}
          onUpdateQty={updateItemQuantity}
          onRemove={removeItem}
          onClear={clearCart}
          onCheckout={() => setPaymentDialog(true)}
          isOnline={isOnline}
          isSyncing={isSyncing}
          pendingCount={pendingCount}
          lastSyncAt={lastSyncAt}
          syncErrors={syncErrors}
          onSync={syncPendingSales}
          onRetryFailed={retryFailedSales}
          onClearPending={clearPendingSales}
          getPendingSales={getPendingSales}
        />
      </div>

      {/* Dialogs */}
      <OpenSessionDialog
        open={openSessionDialog}
        onOpenChange={setOpenSessionDialog}
        onOpen={handleOpenSession}
      />

      <CloseSessionDialog
        open={closeSessionDialog}
        onOpenChange={setCloseSessionDialog}
        session={currentSession}
        onClose={handleCloseSession}
      />

      <PaymentDialog
        open={paymentDialog}
        onOpenChange={setPaymentDialog}
        total={total}
        onComplete={handlePayment}
      />
    </div>
  );
};

export default POS;
