import { loadDashboard, loadDeliveryAgents, loadMenu, loadOrders, loadTables, replayQueueItem } from "./api";
import { loadQueue, saveQueue, saveSnapshot } from "./storage";
import type { Session } from "./types";

export async function runSync(session: Session) {
  const queue = await loadQueue();
  const pending: typeof queue = [];

  for (const item of queue) {
    try {
      await replayQueueItem(session.token, item);
    } catch {
      pending.push(item);
    }
  }

  const [dashboard, menu, tables, orders, deliveryAgents] = await Promise.all([
    loadDashboard(session.token),
    loadMenu(session.token),
    loadTables(session.token),
    loadOrders(session.token),
    loadDeliveryAgents(session.token)
  ]);

  await saveQueue(pending);
  const snapshot = {
    dashboard,
    menu,
    tables,
    orders,
    deliveryAgents,
    lastSyncedAt: new Date().toISOString()
  };
  await saveSnapshot(snapshot);

  return {
    queueRemaining: pending.length,
    snapshot,
    dashboard,
    menu,
    tables,
    orders,
    deliveryAgents
  };
}
