import { enqueue, loadQueue, loadSnapshot, saveSnapshot } from "./storage";
import type { OrderRecord, SyncQueueItem } from "./types";

type CartItem = { menuItemId: number; name: string; quantity: number; lineTotal: number };

function createOptimisticOrder(queueLength: number, payload: Extract<SyncQueueItem, { type: "CREATE_ORDER" }>["payload"], cartItems: CartItem[]): OrderRecord {
  const subtotal = cartItems.reduce((sum, entry) => sum + entry.lineTotal, 0);
  return {
    id: -Date.now(),
    orderNumber: `OFF-${queueLength}`,
    type: payload.type,
    status: "QUEUED_OFFLINE",
    inventoryDeducted: false,
    table: null,
    tableId: payload.tableId ?? null,
    customerName: payload.customerName ?? null,
    customerPhone: payload.customerPhone ?? null,
    deliveryLocation: payload.deliveryLocation ?? null,
    deliveryAddress: payload.deliveryAddress ?? null,
    payments: [],
    items: cartItems.map((entry, index) => ({
      id: -(index + 1),
      quantity: entry.quantity,
      status: "PENDING",
      lineTotal: entry.lineTotal,
      menuItem: {
        id: entry.menuItemId,
        name: entry.name
      }
    })),
    totals: {
      subtotal
    }
  };
}

export async function queueOfflineOrder(
  item: Extract<SyncQueueItem, { type: "CREATE_ORDER" }>,
  cartItems: CartItem[]
) {
  const queue = await enqueue(item);
  const snapshot = await loadSnapshot();
  const optimisticOrder = createOptimisticOrder(queue.length, item.payload, cartItems);
  const nextOrders = [optimisticOrder, ...snapshot.orders];

  await saveSnapshot({
    ...snapshot,
    orders: nextOrders
  });

  return {
    queueCount: queue.length,
    orders: nextOrders
  };
}

export async function queueOfflinePayment(item: Extract<SyncQueueItem, { type: "RECORD_PAYMENT" }>) {
  const queue = await enqueue(item);
  const snapshot = await loadSnapshot();
  const nextOrders = snapshot.orders.map((order) => {
    if (order.id !== item.payload.orderId) {
      return order;
    }

    const existingPaid = order.payments?.reduce((sum, payment) => sum + payment.amount, 0) ?? 0;
    const nextPaid = existingPaid + item.payload.amount;

    return {
      ...order,
      status: nextPaid >= order.totals.subtotal ? "PAID" : "PARTIALLY_PAID",
      payments: [
        ...(order.payments ?? []),
        {
          id: -Date.now(),
          method: item.payload.method,
          amount: item.payload.amount,
          status: "QUEUED_OFFLINE",
          reference: null,
          paidAt: new Date().toISOString()
        }
      ]
    };
  });

  await saveSnapshot({
    ...snapshot,
    orders: nextOrders
  });

  return {
    queueCount: queue.length
  };
}

export async function queueOfflineOrderStatus(item: Extract<SyncQueueItem, { type: "UPDATE_ORDER_STATUS" }>) {
  const queue = await enqueue(item);
  const snapshot = await loadSnapshot();
  const nextOrders = snapshot.orders.map((order) =>
    order.id === item.payload.orderId
      ? {
          ...order,
          status: item.payload.status
        }
      : order
  );

  await saveSnapshot({
    ...snapshot,
    orders: nextOrders
  });

  return {
    queueCount: queue.length,
    orders: nextOrders
  };
}
