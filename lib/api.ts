import Constants from "expo-constants";

import type {
  DeliveryAgent,
  DashboardSummary,
  InventoryItem,
  MenuCategory,
  MpesaTransaction,
  OrderRecord,
  RecipeDefinition,
  Report,
  Session,
  SmsMessage,
  StaffMember,
  SyncQueueItem,
  TableRecord,
  TenantProfile
} from "./types";

const apiBaseUrl =
  process.env.EXPO_PUBLIC_API_BASE_URL ??
  Constants.expoConfig?.extra?.apiBaseUrl ??
  "http://localhost:4000";

export async function request<T>(path: string, options: RequestInit = {}, token?: string) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {})
    }
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({ message: "Request failed." }));
    throw new Error(payload.message ?? "Request failed.");
  }

  return response.json() as Promise<T>;
}

export async function login(email: string, password: string) {
  return request<Session>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password })
  });
}

export async function loadDashboard(token: string) {
  return request<DashboardSummary>("/dashboard/summary", {}, token);
}

export async function loadMenu(token: string) {
  return request<MenuCategory[]>("/menu/categories", {}, token);
}

export async function loadOrders(token: string) {
  return request<OrderRecord[]>("/orders", {}, token);
}

export async function loadTables(token: string) {
  return request<TableRecord[]>("/tables", {}, token);
}

export async function loadDeliveryAgents(token: string) {
  return request<DeliveryAgent[]>("/delivery-agents", {}, token);
}

export async function loadActiveDeliveryAgents(token: string) {
  return request<DeliveryAgent[]>("/delivery-agents?activeOnly=true", {}, token);
}

export async function loadInventory(token: string) {
  return request<InventoryItem[]>("/inventory/items", {}, token);
}

export async function loadRecipes(token: string) {
  return request<RecipeDefinition[]>("/inventory/recipes", {}, token);
}

export async function loadReport(token: string) {
  return request<Report>("/reports/daily", {}, token);
}

export async function loadSmsMessages(token: string) {
  return request<SmsMessage[]>("/integrations/sms/messages", {}, token);
}

export async function loadMpesaTransactions(token: string) {
  return request<MpesaTransaction[]>("/integrations/mpesa/transactions", {}, token);
}

export async function loadStaff(token: string) {
  return request<StaffMember[]>("/staff", {}, token);
}

export async function loadTenantProfile(token: string) {
  return request<TenantProfile>("/tenant/profile", {}, token);
}

export async function updateOrderStatus(token: string, orderId: number, status: string) {
  return request<OrderRecord>(
    `/orders/${orderId}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status })
    },
    token
  );
}

export async function updateStockItem(token: string, itemId: number, quantity: number, reorderLevel: number) {
  return request<InventoryItem>(`/inventory/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify({ quantity, reorderLevel })
  }, token);
}

export async function createStockItem(token: string, name: string, unit: string, quantity: number, reorderLevel: number) {
  return request<InventoryItem>("/inventory/items", {
    method: "POST",
    body: JSON.stringify({ name, unit, quantity, reorderLevel })
  }, token);
}

export async function createRecipe(token: string, menuItemId: number, items: Array<{ stockItemId: number; quantity: number }>) {
  return request("/inventory/recipes", {
    method: "POST",
    body: JSON.stringify({ menuItemId, items })
  }, token);
}

export async function updateMenuItem(token: string, itemId: number, data: { name: string; price: number; description: string | null; isAvailable: boolean }) {
  return request(`/menu/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify(data)
  }, token);
}

export async function updateKitchenItemStatus(token: string, orderId: number, itemId: number, status: string) {
  return request(`/orders/${orderId}/items/${itemId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status })
  }, token);
}

export async function replayQueueItem(token: string, item: SyncQueueItem) {
  if (item.type === "CREATE_ORDER") {
    await request("/orders", {
      method: "POST",
      body: JSON.stringify(item.payload)
    }, token);
    return;
  }

  if (item.type === "UPDATE_ORDER_STATUS") {
    await request(`/orders/${item.payload.orderId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: item.payload.status })
    }, token);
    return;
  }

  await request("/payments", {
    method: "POST",
    body: JSON.stringify(item.payload)
  }, token);
}
