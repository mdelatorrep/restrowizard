import { useState } from "react";
import { Receipt, Send, CreditCard, Split, ArrowRightLeft, GitMerge, Printer, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OrderItemRow } from "./OrderItemRow";
import { PaymentDialogV2 } from "./PaymentDialogV2";
import { SplitBillDialog } from "./SplitBillDialog";
import { TransferTableDialog } from "./TransferTableDialog";
import { MergeTablesDialog } from "./MergeTablesDialog";
import { SupervisorPINDialog, type SupervisorAuth } from "./SupervisorPINDialog";
import { AISuggestPanel } from "./AISuggestPanel";
import { usePOSOrder } from "@/hooks/usePOSOrder";
import { usePOSPayment } from "@/hooks/usePOSPayment";
import { usePOSAudit } from "@/hooks/usePOSAudit";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  buildKitchenTicketHtml,
  buildThermalReceiptHtml,
  printThermalDocument,
} from "@/lib/posPrint";
import { dianService } from "@/services/dian.service";
import type { PendingSale } from "@/lib/offlineStorage";
import type { RestaurantTable } from "@/hooks/usePOSTables";
import type { ActiveOrderSummary } from "@/hooks/usePOSLiveMap";

interface Props {
  table: RestaurantTable;
  restaurantUserId: string;
  restaurantName?: string;
  sessionId?: string | null;
  waiterName: string | null;
  allTables: RestaurantTable[];
  activeOrders: ActiveOrderSummary[];
  isOnline?: boolean;
  onSaveOffline?: (saleData: Omit<PendingSale, "syncStatus" | "retryCount">) => Promise<boolean>;
}

export function OrderPanel({
  table,
  restaurantUserId,
  restaurantName = "RestroWizard",
  sessionId = null,
  waiterName,
  allTables,
  activeOrders,
  isOnline = true,
  onSaveOffline,
}: Props) {
  const o = usePOSOrder(restaurantUserId, table.id);
  const { processPayment } = usePOSPayment();
  const audit = usePOSAudit();
  const [payOpen, setPayOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pendingAuth, setPendingAuth] = useState<null | {
    reasonCode: string;
    reasonText: string;
    amount?: number;
    entityId?: string;
    onAuthorized: (auth: SupervisorAuth) => void | Promise<void>;
  }>(null);

  const requestSupervisor = (req: NonNullable<typeof pendingAuth>) => {
    setPendingAuth(req);
    setPinOpen(true);
  };

  const order = o.order;
  const hasItems = !!order && order.items.length > 0;
  const hasPending = !!order && order.items.some((i) => i.status === "pending");

  const handleStart = async () => {
    await o.ensureOrder({ tableId: table.id, waiterName, guests: 1 });
  };

  const handlePrintKitchen = () => {
    if (!order || !hasItems) return;
    const html = buildKitchenTicketHtml({
      restaurantName,
      orderNumber: order.id.slice(0, 8).toUpperCase(),
      tableLabel: table.table_number,
      waiterName,
      isReprint: !hasPending,
      items: order.items.map((it) => ({
        name: it.name,
        quantity: it.quantity,
        unitPrice: it.unit_price,
        notes: it.notes,
      })),
    });
    if (!printThermalDocument(html)) {
      toast.error("Permite ventanas emergentes para imprimir la comanda térmica");
    }
  };

  const handlePrintPreBill = () => {
    if (!order || !hasItems) return;
    const html = buildThermalReceiptHtml({
      restaurantName,
      orderNumber: order.id.slice(0, 8).toUpperCase(),
      tableLabel: table.table_number,
      cashierName: waiterName,
      isPreBill: true,
      items: order.items.map((it) => ({
        name: it.name,
        quantity: it.quantity,
        unitPrice: it.unit_price,
        notes: it.notes,
      })),
      subtotal: order.subtotal ?? order.total,
      taxAmount: order.tax_amount ?? 0,
      total: order.total,
    });
    if (!printThermalDocument(html)) {
      toast.error("Permite ventanas emergentes para imprimir la precuenta térmica");
    }
  };

  const handlePay = async (
    payments: { method_id: string; method_name: string; amount: number; reference?: string }[],
    tipAmount: number,
    tipBreakdown: { method_id: string; amount: number }[],
  ) => {
    if (!order) return;
    const total = payments.reduce((s, p) => s + p.amount, 0);

    // Respaldo offline en POS standalone cuando no hay conexión
    if (!isOnline && onSaveOffline) {
      const saved = await onSaveOffline({
        id: `pos-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        orderId: order.id,
        sessionId: sessionId ?? undefined,
        items: order.items.map((it) => ({
          id: it.menu_item_id || it.line_id,
          name: it.name,
          price: it.unit_price,
          quantity: it.quantity,
          notes: it.notes ?? undefined,
        })),
        subtotal: order.subtotal ?? order.total,
        discountAmount: order.discount_amount ?? 0,
        taxAmount: order.tax_amount ?? 0,
        total,
        payments: payments.map((p) => ({
          methodId: p.method_id,
          methodName: p.method_name,
          amount: p.amount,
          reference: p.reference,
        })),
        tipAmount,
        tableId: table.id,
        orderType: "dine_in",
        createdAt: new Date().toISOString(),
      });
      if (saved) {
        setPayOpen(false);
      }
      return;
    }

    const result = await processPayment(order.id, payments, tipAmount);
    if (!result) return;
    // B-01/B-02: persistir el método de pago dominante para el cuadre de caja
    const primaryMethod = [...payments].sort((a, b) => b.amount - a.amount)[0]?.method_name ?? "Efectivo";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabase as any;
    await sb
      .from("restaurant_orders")
      .update({
        payment_status: "paid",
        status: "completed",
        completed_at: new Date().toISOString(),
        payment_method: primaryMethod,
        tip_amount: tipAmount,
        tip_breakdown: tipBreakdown,
        total,
      })
      .eq("id", order.id);
    await sb.from("restaurant_tables").update({ status: "available" }).eq("id", table.id);

    // Emisión DIAN automática (no bloqueante) si el restaurante la tiene activada
    const dianRes = await dianService.maybeAutoEmitForOrder({
      ownerId: restaurantUserId,
      orderId: order.id,
      subtotal: order.subtotal ?? total,
      taxAmount: order.tax_amount ?? 0,
      tipAmount,
      total,
      items: order.items.map((it) => ({
        name: it.name,
        quantity: it.quantity,
        price: it.unit_price,
      })),
    });

    const receiptHtml = buildThermalReceiptHtml({
      restaurantName,
      orderNumber: order.id.slice(0, 8).toUpperCase(),
      invoiceNumber: dianRes.invoice?.invoice_number ?? null,
      cufe: dianRes.invoice?.cufe ?? null,
      tableLabel: table.table_number,
      cashierName: waiterName,
      items: order.items.map((it) => ({
        name: it.name,
        quantity: it.quantity,
        unitPrice: it.unit_price,
        notes: it.notes,
      })),
      subtotal: order.subtotal ?? total,
      taxAmount: order.tax_amount ?? 0,
      tipAmount,
      total,
      paymentMethod: primaryMethod,
    });

    toast.success(
      dianRes.emitted && dianRes.invoice
        ? `Pago registrado · Comprobante ${dianRes.invoice.invoice_number}`
        : "Pago registrado, mesa liberada",
      {
        action: {
          label: "Imprimir recibo",
          onClick: () => printThermalDocument(receiptHtml),
        },
      },
    );
    o.refresh();
  };

  const availableTables = allTables.filter(
    (t) => t.id !== table.id && t.status === "available",
  );

  if (!order) {
    return (
      <div className="h-full flex flex-col bg-zinc-900/40">
        <div className="p-4 border-b border-zinc-800/80">
          <div className="text-xs uppercase tracking-wider text-zinc-500">Mesa</div>
          <h2 className="text-2xl font-semibold">{table.table_number}</h2>
          <div className="text-xs text-zinc-500 mt-0.5">Capacidad {table.capacity}</div>
        </div>
        <div className="flex-1 grid place-items-center p-6 text-center">
          <div>
            <Receipt className="h-10 w-10 mx-auto mb-3 opacity-40" />
            <p className="text-sm text-zinc-400 mb-4">Sin comanda activa</p>
            <Button
              onClick={handleStart}
              className="bg-[var(--pos-accent)] text-zinc-900 hover:opacity-90"
              disabled={o.loading}
            >
              Abrir comanda
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-zinc-900/40">
      <div className="p-3 border-b border-zinc-800/80">
        <div className="flex items-center justify-between">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Mesa</div>
            <h2 className="text-xl font-semibold">{table.table_number}</h2>
          </div>
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Total</div>
            <div className="text-xl font-bold text-[var(--pos-accent)]">
              ${Math.round(order.total).toLocaleString("es-CO")}
            </div>
          </div>
        </div>
        <div className="flex gap-1 mt-2 flex-wrap">
          <ActionBtn icon={Split} label="Dividir" onClick={() => setSplitOpen(true)} disabled={!hasItems} />
          <ActionBtn icon={GitMerge} label="Fusionar" onClick={() => setMergeOpen(true)} />
          <ActionBtn icon={ArrowRightLeft} label="Transferir" onClick={() => setTransferOpen(true)} />
          <ActionBtn icon={Printer} label="Comanda" onClick={handlePrintKitchen} disabled={!hasItems} />
          <ActionBtn icon={FileText} label="Precuenta" onClick={handlePrintPreBill} disabled={!hasItems} />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {order.items.length === 0 ? (
          <div className="h-full grid place-items-center text-zinc-500 text-sm py-12">
            Toca un producto para agregarlo
          </div>
        ) : (
          order.items.map((line) => (
            <OrderItemRow
              key={line.line_id}
              line={line}
              onInc={() => o.updateQuantity(line.line_id, line.quantity + 1)}
              onDec={() => o.updateQuantity(line.line_id, line.quantity - 1)}
              onRemove={() => {
                const sensitive = line.status !== "pending";
                const lineTotal = (line.unit_price || 0) * (line.quantity || 1);
                const doRemove = (sup?: SupervisorAuth) => {
                  o.removeItem(line.line_id);
                  audit.log({
                    userId: restaurantUserId,
                    entity: "order_line",
                    entityId: order.id,
                    action: sensitive ? "void_line" : "remove_line",
                    amount: lineTotal,
                    reason: sensitive ? "Anulación de item enviado a cocina" : "Quita de comanda",
                    before: { name: line.name, qty: line.quantity, status: line.status },
                    supervisorStaffId: sup?.supervisor_staff_id ?? null,
                    supervisorName: sup?.supervisor_name ?? null,
                    authorizationId: sup?.authorization_id ?? null,
                  });
                };
                if (sensitive) {
                  requestSupervisor({
                    reasonCode: "void_sent_item",
                    reasonText: `Anular "${line.name}" ya enviado a cocina`,
                    amount: lineTotal,
                    entityId: order.id,
                    onAuthorized: (sup) => doRemove(sup),
                  });
                } else {
                  doRemove();
                }
              }}
            />
          ))
        )}
      </div>

      {hasItems && (
        <AISuggestPanel
          userId={restaurantUserId}
          currentItems={order.items.map((it) => ({
            menu_item_id: it.menu_item_id,
            name: it.name,
            quantity: it.quantity,
            price: it.unit_price,
          }))}
          onAdd={(s) => o.addItem({ menu_item_id: s.menu_item_id, name: s.name, unit_price: 0, quantity: 1 })}
        />
      )}

      <div className="border-t border-zinc-800/80 p-3 space-y-2 bg-zinc-950/60">
        <Row label="Subtotal" value={order.subtotal} />
        {order.discount_amount > 0 && <Row label="Descuento" value={-order.discount_amount} />}
        {order.tax_amount > 0 && <Row label="Impuestos" value={order.tax_amount} />}
        <Row label="Total" value={order.total} strong />
        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button
            onClick={() => o.sendToKitchen()}
            disabled={!hasPending}
            className="bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 border border-amber-500/30"
          >
            <Send className="h-4 w-4 mr-1.5" /> A cocina
          </Button>
          <Button
            onClick={() => setPayOpen(true)}
            disabled={!hasItems}
            className="bg-[var(--pos-accent)] text-zinc-900 hover:opacity-90"
          >
            <CreditCard className="h-4 w-4 mr-1.5" /> Cobrar
          </Button>
        </div>
      </div>

      <PaymentDialogV2
        open={payOpen}
        onOpenChange={setPayOpen}
        total={order.total}
        onComplete={handlePay}
      />
      {order && (
        <>
          <SplitBillDialog open={splitOpen} onOpenChange={setSplitOpen} order={order} onSplit={o.refresh} />
          <TransferTableDialog
            open={transferOpen}
            onOpenChange={setTransferOpen}
            order={order}
            fromTable={table}
            availableTables={availableTables}
            onDone={o.refresh}
          />
          <MergeTablesDialog
            open={mergeOpen}
            onOpenChange={setMergeOpen}
            order={order}
            tables={allTables}
            otherOrders={activeOrders}
            onDone={o.refresh}
          />
        </>
      )}

      <SupervisorPINDialog
        open={pinOpen}
        onOpenChange={(v) => {
          setPinOpen(v);
          if (!v) setPendingAuth(null);
        }}
        restaurantUserId={restaurantUserId}
        reasonCode={pendingAuth?.reasonCode ?? "generic"}
        reasonText={pendingAuth?.reasonText}
        amount={pendingAuth?.amount}
        entity="restaurant_order"
        entityId={pendingAuth?.entityId}
        requesterName={waiterName ?? undefined}
        terminalId={audit.terminalId}
        onAuthorized={async (sup) => {
          const cb = pendingAuth?.onAuthorized;
          setPendingAuth(null);
          if (cb) await cb(sup);
        }}
      />
    </div>
  );
}

function ActionBtn({
  icon: Icon,
  label,
  onClick,
  disabled,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex-1 flex flex-col items-center gap-0.5 py-1.5 rounded-md bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-300 hover:border-[var(--pos-accent)] disabled:opacity-40 disabled:cursor-not-allowed"
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between text-sm ${strong ? "text-zinc-100 font-bold text-base" : "text-zinc-400"}`}>
      <span>{label}</span>
      <span className={strong ? "text-[var(--pos-accent)]" : ""}>
        ${Math.round(value).toLocaleString("es-CO")}
      </span>
    </div>
  );
}

export { OrderPanel as default };
