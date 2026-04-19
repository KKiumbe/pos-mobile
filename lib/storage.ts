import AsyncStorage from "@react-native-async-storage/async-storage";

import type { OfflineSnapshot, Session, SyncQueueItem } from "./types";

const keys = {
  session: "tableflow-mobile-session",
  snapshot: "tableflow-mobile-snapshot",
  queue: "tableflow-mobile-sync-queue"
};

export async function saveSession(session: Session | null) {
  if (!session) {
    await AsyncStorage.removeItem(keys.session);
    return;
  }

  await AsyncStorage.setItem(keys.session, JSON.stringify(session));
}

export async function loadSession() {
  const raw = await AsyncStorage.getItem(keys.session);
  return raw ? (JSON.parse(raw) as Session) : null;
}

export async function saveSnapshot(snapshot: OfflineSnapshot) {
  await AsyncStorage.setItem(keys.snapshot, JSON.stringify(snapshot));
}

export async function loadSnapshot(): Promise<OfflineSnapshot> {
  const raw = await AsyncStorage.getItem(keys.snapshot);
  if (!raw) {
    return {
      dashboard: null,
      menu: [],
      tables: [],
      orders: [],
      deliveryAgents: [],
      lastSyncedAt: null
    };
  }

  const parsed = JSON.parse(raw) as OfflineSnapshot;
  return {
    ...parsed,
    deliveryAgents: parsed.deliveryAgents ?? []
  };
}

export async function loadQueue(): Promise<SyncQueueItem[]> {
  const raw = await AsyncStorage.getItem(keys.queue);
  return raw ? (JSON.parse(raw) as SyncQueueItem[]) : [];
}

export async function saveQueue(queue: SyncQueueItem[]) {
  await AsyncStorage.setItem(keys.queue, JSON.stringify(queue));
}

export async function enqueue(item: SyncQueueItem) {
  const queue = await loadQueue();
  queue.push(item);
  await saveQueue(queue);
  return queue;
}
