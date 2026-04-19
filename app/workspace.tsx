import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";

import {
  createRecipe as apiCreateRecipe,
  createStockItem as apiCreateStockItem,
  loadInventory,
  loadMpesaTransactions,
  loadRecipes,
  loadReport,
  loadSmsMessages,
  loadStaff,
  loadTenantProfile,
  updateKitchenItemStatus,
  updateMenuItem as apiUpdateMenuItem,
  updateStockItem as apiUpdateStockItem
} from "../lib/api";
import { subscribeToConnectivity } from "../lib/connectivity";
import { queueOfflineOrder, queueOfflineOrderStatus, queueOfflinePayment } from "../lib/offline-store";
import { runSync } from "../lib/sync";
import { loadQueue, loadSession, loadSnapshot, saveSession } from "../lib/storage";
import type {
  DeliveryAgent,
  DashboardSummary,
  InventoryItem,
  MenuCategory,
  MpesaTransaction,
  MobileSyncState,
  OrderRecord,
  RecipeDefinition,
  Report,
  Session,
  SmsMessage,
  StaffMember,
  SyncQueueItem,
  TableRecord,
  TenantProfile
} from "../lib/types";

type CartEntry = { menuItemId: number; name: string; price: number; quantity: number };
type RecipeDraftItem = { stockItemId: string; quantity: string };

type WorkspaceSection =
  | "overview"
  | "cashier"
  | "orders"
  | "menu"
  | "tables"
  | "inventory"
  | "reports"
  | "restaurant"
  | "people"
  | "integrations"
  | "kitchen"
  | "delivery";

type SectionItem = {
  id: WorkspaceSection;
  label: string;
  tone?: "accent" | "neutral";
};

function localId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function paidTotal(order: OrderRecord) {
  return order.payments?.reduce((sum, payment) => sum + payment.amount, 0) ?? 0;
}

function paymentState(order: OrderRecord) {
  const paid = paidTotal(order);

  if (paid <= 0) {
    return "Unpaid";
  }

  if (paid >= order.totals.subtotal) {
    return "Paid";
  }

  return `Balance KES ${Math.max(order.totals.subtotal - paid, 0).toLocaleString()}`;
}

function canCancelOrder(status: string) {
  return !["READY", "PAID", "VOIDED"].includes(status);
}

function formatCurrency(amount: number | null | undefined) {
  return `KES ${Number(amount ?? 0).toLocaleString()}`;
}

function formatTime(iso: string | null | undefined) {
  if (!iso) {
    return "Never";
  }

  return new Date(iso).toLocaleString();
}

function normalizeSearch(value: string) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function defaultSectionForRole(role: string): WorkspaceSection {
  if (role === "KITCHEN") {
    return "kitchen";
  }

  if (role === "DELIVERY") {
    return "delivery";
  }

  return "overview";
}

export default function WorkspaceScreen() {
  const [session, setSession] = useState<Session | null>(null);
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [menu, setMenu] = useState<MenuCategory[]>([]);
  const [tables, setTables] = useState<TableRecord[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [deliveryAgents, setDeliveryAgents] = useState<DeliveryAgent[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [recipes, setRecipes] = useState<RecipeDefinition[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [smsMessages, setSmsMessages] = useState<SmsMessage[]>([]);
  const [mpesaTransactions, setMpesaTransactions] = useState<MpesaTransaction[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [tenantProfile, setTenantProfile] = useState<TenantProfile | null>(null);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>("overview");
  const [syncState, setSyncState] = useState<MobileSyncState>({
    isOnline: false,
    isSyncing: false,
    queueCount: 0,
    lastSyncedAt: null,
    statusText: "Loading offline snapshot..."
  });
  const [orderMode, setOrderMode] = useState<"DINE_IN" | "TAKEAWAY">("DINE_IN");
  const [orderCart, setOrderCart] = useState<CartEntry[]>([]);
  const [selectedMenuItemId, setSelectedMenuItemId] = useState<number | null>(null);
  const [menuSearch, setMenuSearch] = useState("");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [selectedTableId, setSelectedTableId] = useState<number | null>(null);
  const [selectedDeliveryAgentId, setSelectedDeliveryAgentId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [sendDispatchSms, setSendDispatchSms] = useState(true);
  const [paymentOrderId, setPaymentOrderId] = useState<number | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "MPESA">("CASH");
  const [stockName, setStockName] = useState("");
  const [stockUnit, setStockUnit] = useState("");
  const [stockQuantity, setStockQuantity] = useState("");
  const [stockReorderLevel, setStockReorderLevel] = useState("");
  const [stockDrafts, setStockDrafts] = useState<Record<number, { quantity: string; reorderLevel: string }>>({});
  const [recipeMenuItemId, setRecipeMenuItemId] = useState("");
  const [recipeDraftItems, setRecipeDraftItems] = useState<RecipeDraftItem[]>([{ stockItemId: "", quantity: "" }]);
  const [editingMenuItemId, setEditingMenuItemId] = useState<number | null>(null);
  const [editMenuName, setEditMenuName] = useState("");
  const [editMenuPrice, setEditMenuPrice] = useState("");
  const [editMenuDescription, setEditMenuDescription] = useState("");
  const [editMenuIsAvailable, setEditMenuIsAvailable] = useState(true);
  const [statusMessage, setStatusMessage] = useState("Opening offline workspace...");
  const [managementStatus, setManagementStatus] = useState("Management panels load when online.");

  useEffect(() => {
    Promise.all([loadSession(), loadSnapshot(), loadQueue()]).then(([savedSession, snapshot, queue]) => {
      if (!savedSession) {
        router.replace("/login");
        return;
      }

      setSession(savedSession);
      setDashboard(snapshot.dashboard);
      setMenu(snapshot.menu);
      setTables(snapshot.tables);
      setOrders(snapshot.orders);
      setDeliveryAgents(snapshot.deliveryAgents ?? []);
      setActiveSection(defaultSectionForRole(savedSession.user.role));
      setSyncState((current) => ({
        ...current,
        queueCount: queue.length,
        lastSyncedAt: snapshot.lastSyncedAt,
        statusText: snapshot.lastSyncedAt ? `Last synced ${formatTime(snapshot.lastSyncedAt)}` : "Offline snapshot loaded."
      }));
      setStatusMessage(queue.length > 0 ? `${queue.length} action(s) waiting to sync.` : "Offline snapshot loaded.");

      void sync(savedSession);
    });
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToConnectivity((isOnline) => {
      setSyncState((current) => ({
        ...current,
        isOnline,
        statusText: isOnline
          ? current.queueCount > 0
            ? "Internet restored. Syncing queued work..."
            : current.lastSyncedAt
              ? `Online. Last synced ${formatTime(current.lastSyncedAt)}`
              : "Online. Ready to sync."
          : "Offline mode active. Work will queue locally."
      }));

      if (isOnline && session) {
        void sync(session);
      }
    });

    return unsubscribe;
  }, [session]);

  const role = session?.user.role ?? "";
  const canCreateOrders = role === "MANAGER" || role === "CASHIER";
  const canTakePayments = canCreateOrders;
  const canSeeInventory = role === "MANAGER" || role === "CASHIER";
  const canSeeReports = canCreateOrders;
  const canManageRestaurant = role === "MANAGER";
  const canSeeTables = role !== "DELIVERY";
  const canRunKitchen = role === "MANAGER" || role === "KITCHEN";
  const canViewDelivery = role === "MANAGER" || role === "DELIVERY";

  const menuOptions = useMemo(
    () => menu.flatMap((category) => category.items.map((item) => ({ ...item, category: category.name }))),
    [menu]
  );
  const availableMenuOptions = useMemo(
    () => menuOptions.filter((item) => item.isAvailable !== false),
    [menuOptions]
  );
  const filteredMenuOptions = useMemo(() => {
    const q = normalizeSearch(menuSearch);
    if (!q) {
      return availableMenuOptions.slice(0, 12);
    }

    return availableMenuOptions
      .filter((item) => normalizeSearch(`${item.name} ${item.category} ${item.description ?? ""}`).includes(q))
      .sort((a, b) => {
        const aName = normalizeSearch(a.name);
        const bName = normalizeSearch(b.name);
        const aStarts = aName.startsWith(q) ? 0 : 1;
        const bStarts = bName.startsWith(q) ? 0 : 1;

        if (aStarts !== bStarts) {
          return aStarts - bStarts;
        }

        return aName.localeCompare(bName);
      })
      .slice(0, 20);
  }, [availableMenuOptions, menuSearch]);
  const selectedMenuItem = useMemo(
    () => menuOptions.find((entry) => entry.id === selectedMenuItemId) ?? null,
    [menuOptions, selectedMenuItemId]
  );
  const showMenuResults = menuSearch.trim().length > 0 && !selectedMenuItem;
  const filteredCatalog = useMemo(() => {
    const q = normalizeSearch(catalogSearch);
    if (!q) {
      return menu;
    }

    return menu
      .map((category) => ({
        ...category,
        items: category.items.filter((item) =>
          normalizeSearch(`${item.name} ${category.name} ${item.description ?? ""}`).includes(q)
        )
      }))
      .filter((category) => category.items.length > 0);
  }, [catalogSearch, menu]);
  const activeDeliveryAgents = useMemo(() => deliveryAgents.filter((agent) => agent.isActive), [deliveryAgents]);
  const activeTables = useMemo(() => tables.filter((table) => table.isActive), [tables]);
  const inactiveTables = useMemo(() => tables.filter((table) => !table.isActive), [tables]);
  const unpaidOrders = useMemo(
    () => orders.filter((order) => paidTotal(order) < order.totals.subtotal),
    [orders]
  );
  const lowStockItems = useMemo(
    () => inventory.filter((item) => item.lowStock || item.quantity <= item.reorderLevel),
    [inventory]
  );
  const kitchenOrders = useMemo(
    () => orders.filter((order) => ["OPEN", "SENT_TO_KITCHEN", "PARTIALLY_READY", "READY"].includes(order.status)),
    [orders]
  );
  const deliveryOrders = useMemo(
    () => orders.filter((order) => order.type === "TAKEAWAY" && ["READY", "PAID"].includes(order.status)),
    [orders]
  );
  const openOrders = useMemo(
    () => orders.filter((order) => !["PAID", "VOIDED"].includes(order.status)),
    [orders]
  );
  const sectionItems = useMemo<SectionItem[]>(() => {
    const items: SectionItem[] = [{ id: "overview", label: "Overview", tone: "accent" }];

    if (canCreateOrders) {
      items.push({ id: "cashier", label: "Cashier" });
    }

    items.push({ id: "orders", label: "Orders" }, { id: "menu", label: "Menu" });

    if (canSeeTables) {
      items.push({ id: "tables", label: "Tables" });
    }

    if (canSeeInventory) {
      items.push({ id: "inventory", label: "Inventory" });
    }

    if (canSeeReports) {
      items.push({ id: "reports", label: "Reports" });
    }

    if (canManageRestaurant) {
      items.push(
        { id: "restaurant", label: "Restaurant" },
        { id: "people", label: "People" },
        { id: "integrations", label: "Integrations" }
      );
    }

    if (canRunKitchen) {
      items.push({ id: "kitchen", label: "Kitchen" });
    }

    if (canViewDelivery) {
      items.push({ id: "delivery", label: "Delivery" });
    }

    return items;
  }, [canCreateOrders, canManageRestaurant, canRunKitchen, canSeeInventory, canSeeReports, canSeeTables, canViewDelivery]);

  useEffect(() => {
    if (!sectionItems.some((section) => section.id === activeSection)) {
      setActiveSection(sectionItems[0]?.id ?? "overview");
    }
  }, [activeSection, sectionItems]);

  async function loadManagementPanels(activeSession: Session) {
    const requests: Array<Promise<unknown>> = [];

    if (canSeeInventory) {
      requests.push(loadInventory(activeSession.token), loadRecipes(activeSession.token));
    } else {
      requests.push(Promise.resolve([]), Promise.resolve([]));
    }

    if (canSeeReports) {
      requests.push(loadReport(activeSession.token));
    } else {
      requests.push(Promise.resolve(null));
    }

    if (canManageRestaurant) {
      requests.push(
        loadSmsMessages(activeSession.token),
        loadMpesaTransactions(activeSession.token),
        loadStaff(activeSession.token),
        loadTenantProfile(activeSession.token)
      );
    } else {
      requests.push(Promise.resolve([]), Promise.resolve([]), Promise.resolve([]), Promise.resolve(null));
    }

    const [
      inventoryData,
      recipeData,
      reportData,
      smsData,
      mpesaData,
      staffData,
      tenantData
    ] = await Promise.all(requests);

    setInventory(inventoryData as InventoryItem[]);
    setRecipes(recipeData as RecipeDefinition[]);
    setReport(reportData as Report | null);
    setSmsMessages(smsData as SmsMessage[]);
    setMpesaTransactions(mpesaData as MpesaTransaction[]);
    setStaff(staffData as StaffMember[]);
    setTenantProfile(tenantData as TenantProfile | null);
    setManagementStatus("Management panels refreshed.");
  }

  async function sync(activeSession = session) {
    if (!activeSession) {
      return;
    }

    try {
      setSyncState((current) => ({
        ...current,
        isSyncing: true,
        statusText: "Syncing with server..."
      }));
      const result = await runSync(activeSession);
      setDashboard(result.dashboard);
      setMenu(result.menu);
      setTables(result.tables);
      setOrders(result.orders);
      setDeliveryAgents(result.deliveryAgents);

      try {
        await loadManagementPanels(activeSession);
      } catch {
        setManagementStatus("Operational data synced. Some management panels were not available.");
      }

      setSyncState((current) => ({
        ...current,
        isSyncing: false,
        queueCount: result.queueRemaining,
        lastSyncedAt: result.snapshot.lastSyncedAt,
        statusText: `Synced at ${formatTime(result.snapshot.lastSyncedAt)}`
      }));
      setStatusMessage(result.queueRemaining > 0 ? `${result.queueRemaining} action(s) still pending sync.` : "Workspace synced.");
    } catch {
      setSyncState((current) => ({
        ...current,
        isSyncing: false,
        statusText: "Offline mode active. Pending actions stay queued."
      }));
      setStatusMessage("Using offline snapshot. New actions will queue locally.");
      setManagementStatus("Management panels need an online sync.");
    }
  }

  function addToCart() {
    if (!selectedMenuItemId) {
      Alert.alert("Select item", "Tap a menu item card to select it first.");
      return;
    }

    const item = menuOptions.find((entry) => entry.id === selectedMenuItemId);
    if (!item) {
      return;
    }

    const qty = Math.max(1, Number(quantity) || 1);
    setOrderCart((prev) => {
      const existing = prev.find((entry) => entry.menuItemId === item.id);
      if (existing) {
        return prev.map((entry) => entry.menuItemId === item.id ? { ...entry, quantity: entry.quantity + qty } : entry);
      }
      return [...prev, { menuItemId: item.id, name: `${item.category} · ${item.name}`, price: item.price, quantity: qty }];
    });
    setSelectedMenuItemId(null);
    setMenuSearch("");
    setQuantity("1");
  }

  async function createOfflineOrder() {
    if (orderCart.length === 0) {
      Alert.alert("Empty cart", "Add at least one item to the cart before placing the order.");
      return;
    }

    if (orderMode === "DINE_IN" && !selectedTableId) {
      Alert.alert("Select table", "Choose a table for dine-in orders.");
      return;
    }

    const queueItem: Extract<SyncQueueItem, { type: "CREATE_ORDER" }> = {
      id: localId(),
      type: "CREATE_ORDER",
      payload: {
        type: orderMode,
        tableId: orderMode === "DINE_IN" ? selectedTableId : null,
        customerName: customerName || null,
        customerPhone: customerPhone || null,
        deliveryLocation: orderMode === "TAKEAWAY" ? deliveryLocation || null : null,
        deliveryAddress: orderMode === "TAKEAWAY" ? deliveryAddress || null : null,
        deliveryAgentId: orderMode === "TAKEAWAY" && selectedDeliveryAgentId ? selectedDeliveryAgentId : null,
        dispatchSmsRequested: orderMode === "TAKEAWAY" && selectedDeliveryAgentId ? sendDispatchSms : false,
        items: orderCart.map((entry) => ({ menuItemId: entry.menuItemId, quantity: entry.quantity }))
      },
      createdAt: new Date().toISOString()
    };

    const cartItems = orderCart.map((entry) => ({
      menuItemId: entry.menuItemId,
      name: entry.name,
      quantity: entry.quantity,
      lineTotal: entry.price * entry.quantity
    }));

    const queued = await queueOfflineOrder(queueItem, cartItems);
    setOrders(queued.orders);
    setSyncState((current) => ({
      ...current,
      queueCount: queued.queueCount,
      statusText: current.isOnline ? "Order saved locally. Sync will run automatically." : "Order saved offline and queued for sync."
    }));
    setStatusMessage(orderMode === "DINE_IN" ? "Dine-in order queued." : "Takeaway order queued.");
    setOrderCart([]);
    setSelectedMenuItemId(null);
    setSelectedTableId(null);
    setSelectedDeliveryAgentId(null);
    setMenuSearch("");
    setQuantity("1");
    setCustomerName("");
    setCustomerPhone("");
    setDeliveryLocation("");
    setDeliveryAddress("");
    setSendDispatchSms(true);

    if (session && syncState.isOnline) {
      void sync(session);
    }
  }

  function selectPaymentOrder(orderId: number) {
    setPaymentOrderId(orderId);
    const order = unpaidOrders.find((entry) => entry.id === orderId);
    if (order) {
      const balance = Math.max(order.totals.subtotal - paidTotal(order), 0);
      setPaymentAmount(String(balance));
    }
  }

  async function saveOfflinePayment() {
    if (!paymentOrderId || !paymentAmount) {
      Alert.alert("Select payment", "Choose an order and amount before saving payment.");
      return;
    }

    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      Alert.alert("Invalid amount", "Payment amount must be greater than zero.");
      return;
    }

    const queueItem: Extract<SyncQueueItem, { type: "RECORD_PAYMENT" }> = {
      id: localId(),
      type: "RECORD_PAYMENT",
      payload: {
        orderId: paymentOrderId,
        method: paymentMethod,
        amount
      },
      createdAt: new Date().toISOString()
    };

    const queued = await queueOfflinePayment(queueItem);
    const snapshot = await loadSnapshot();
    setOrders(snapshot.orders);
    setSyncState((current) => ({
      ...current,
      queueCount: queued.queueCount,
      statusText: current.isOnline ? "Payment saved locally. Sync will run automatically." : "Payment saved offline and queued for sync."
    }));
    setStatusMessage(`${paymentMethod} payment queued.`);
    setPaymentAmount("");

    if (session && syncState.isOnline) {
      void sync(session);
    }
  }

  async function saveOfflineStatus(orderId: number, status: string) {
    const queueItem: Extract<SyncQueueItem, { type: "UPDATE_ORDER_STATUS" }> = {
      id: localId(),
      type: "UPDATE_ORDER_STATUS",
      payload: {
        orderId,
        status
      },
      createdAt: new Date().toISOString()
    };

    const queued = await queueOfflineOrderStatus(queueItem);
    setOrders(queued.orders);
    setSyncState((current) => ({
      ...current,
      queueCount: queued.queueCount,
      statusText: current.isOnline ? "Status updated locally. Sync will run automatically." : "Status updated offline and queued for sync."
    }));
    setStatusMessage(`Order moved to ${status}.`);

    if (session && syncState.isOnline) {
      void sync(session);
    }
  }

  function beginMenuEdit(item: { id: number; name: string; price: number; description: string | null; isAvailable?: boolean }) {
    setEditingMenuItemId(item.id);
    setEditMenuName(item.name);
    setEditMenuPrice(String(item.price));
    setEditMenuDescription(item.description ?? "");
    setEditMenuIsAvailable(item.isAvailable !== false);
  }

  async function saveMenuItem() {
    if (!session || editingMenuItemId == null) {
      return;
    }

    if (!syncState.isOnline) {
      Alert.alert("Online only", "Menu changes currently require an online connection.");
      return;
    }

    const price = Number(editMenuPrice);
    if (!editMenuName.trim() || !Number.isFinite(price) || price <= 0) {
      Alert.alert("Invalid menu item", "Provide a name and a price greater than zero.");
      return;
    }

    try {
      await apiUpdateMenuItem(session.token, editingMenuItemId, {
        name: editMenuName.trim(),
        price,
        description: editMenuDescription.trim() || null,
        isAvailable: editMenuIsAvailable
      });
      setStatusMessage("Menu item updated.");
      setEditingMenuItemId(null);
      await sync(session);
    } catch (error) {
      Alert.alert("Unable to update menu item", error instanceof Error ? error.message : "Request failed.");
    }
  }

  function updateStockDraft(itemId: number, patch: Partial<{ quantity: string; reorderLevel: string }>) {
    setStockDrafts((current) => ({
      ...current,
      [itemId]: {
        quantity: current[itemId]?.quantity ?? "",
        reorderLevel: current[itemId]?.reorderLevel ?? "",
        ...patch
      }
    }));
  }

  async function saveStockItem(item: InventoryItem) {
    if (!session) {
      return;
    }

    if (!syncState.isOnline) {
      Alert.alert("Online only", "Stock updates currently require an online connection.");
      return;
    }

    const draft = stockDrafts[item.id] ?? {
      quantity: String(item.quantity),
      reorderLevel: String(item.reorderLevel)
    };
    const quantityValue = Number(draft.quantity);
    const reorderLevelValue = Number(draft.reorderLevel);

    if (!Number.isFinite(quantityValue) || !Number.isFinite(reorderLevelValue)) {
      Alert.alert("Invalid stock values", "Quantity and reorder level must be valid numbers.");
      return;
    }

    try {
      await apiUpdateStockItem(session.token, item.id, quantityValue, reorderLevelValue);
      setStatusMessage(`Stock updated for ${item.name}.`);
      await sync(session);
    } catch (error) {
      Alert.alert("Unable to update stock", error instanceof Error ? error.message : "Request failed.");
    }
  }

  async function createStockItem() {
    if (!session) {
      return;
    }

    if (!syncState.isOnline) {
      Alert.alert("Online only", "New stock items currently require an online connection.");
      return;
    }

    const quantityValue = Number(stockQuantity);
    const reorderLevelValue = Number(stockReorderLevel || 0);
    if (!stockName.trim() || !stockUnit.trim() || !Number.isFinite(quantityValue)) {
      Alert.alert("Invalid stock item", "Name, unit, and quantity are required.");
      return;
    }

    try {
      await apiCreateStockItem(session.token, stockName.trim(), stockUnit.trim(), quantityValue, reorderLevelValue);
      setStockName("");
      setStockUnit("");
      setStockQuantity("");
      setStockReorderLevel("");
      setStatusMessage("Stock item created.");
      await sync(session);
    } catch (error) {
      Alert.alert("Unable to create stock item", error instanceof Error ? error.message : "Request failed.");
    }
  }

  function updateRecipeDraftItem(index: number, patch: Partial<RecipeDraftItem>) {
    setRecipeDraftItems((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  }

  function addRecipeDraftItem() {
    setRecipeDraftItems((current) => [...current, { stockItemId: "", quantity: "" }]);
  }

  function removeRecipeDraftItem(index: number) {
    setRecipeDraftItems((current) => (current.length === 1 ? [{ stockItemId: "", quantity: "" }] : current.filter((_, itemIndex) => itemIndex !== index)));
  }

  async function saveRecipe() {
    if (!session) {
      return;
    }

    if (!syncState.isOnline) {
      Alert.alert("Online only", "Recipe changes currently require an online connection.");
      return;
    }

    const menuItemId = Number(recipeMenuItemId);
    const recipeItems = recipeDraftItems
      .filter((item) => item.stockItemId && item.quantity)
      .map((item) => ({
        stockItemId: Number(item.stockItemId),
        quantity: Number(item.quantity)
      }));

    if (!Number.isFinite(menuItemId) || recipeItems.length === 0 || recipeItems.some((item) => !Number.isFinite(item.stockItemId) || !Number.isFinite(item.quantity) || item.quantity <= 0)) {
      Alert.alert("Invalid recipe", "Choose a menu item and at least one valid stock item quantity.");
      return;
    }

    try {
      await apiCreateRecipe(session.token, menuItemId, recipeItems);
      setRecipeMenuItemId("");
      setRecipeDraftItems([{ stockItemId: "", quantity: "" }]);
      setStatusMessage("Recipe saved.");
      await sync(session);
    } catch (error) {
      Alert.alert("Unable to save recipe", error instanceof Error ? error.message : "Request failed.");
    }
  }

  async function saveKitchenItemStatus(orderId: number, itemId: number, status: string) {
    if (!session) {
      return;
    }

    if (!syncState.isOnline) {
      Alert.alert("Online only", "Kitchen item updates currently require an online connection.");
      return;
    }

    try {
      await updateKitchenItemStatus(session.token, orderId, itemId, status);
      setStatusMessage(`Kitchen item moved to ${status}.`);
      await sync(session);
    } catch (error) {
      Alert.alert("Unable to update kitchen item", error instanceof Error ? error.message : "Request failed.");
    }
  }

  async function signOut() {
    await saveSession(null);
    router.replace("/login");
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.heroCard}>
          <View style={styles.heroGlowPrimary} />
          <View style={styles.heroGlowSecondary} />
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.eyebrow}>{session?.tenant.name ?? "TableFlow"}</Text>
              <Text style={styles.title}>Service workspace</Text>
              <Text style={styles.copy}>
                {session?.user.firstName} {session?.user.lastName} · {role || "Offline"}
              </Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable style={styles.secondaryButton} onPress={() => void sync()}>
                <Text style={styles.secondaryButtonText}>{syncState.isSyncing ? "Syncing..." : "Sync"}</Text>
              </Pressable>
              <Pressable style={styles.secondaryButton} onPress={signOut}>
                <Text style={styles.secondaryButtonText}>Sign out</Text>
              </Pressable>
            </View>
          </View>

          <Text style={styles.syncBanner}>
            {syncState.isOnline ? "Online" : "Offline"} · {syncState.statusText}
          </Text>
          <Text style={styles.statusText}>{statusMessage}</Text>

          <View style={styles.metricGrid}>
            <MetricCard label="Open Orders" value={dashboard?.openOrders ?? openOrders.length} />
            <MetricCard label="Ready" value={dashboard?.readyOrders ?? deliveryOrders.length} />
            <MetricCard label="Queued" value={syncState.queueCount} />
            <MetricCard label="Sales" value={dashboard?.todaySales ?? 0} prefix="KES " />
            <MetricCard label="Tables" value={dashboard?.activeTables ?? activeTables.length} />
            <MetricCard label="Menu" value={dashboard?.menuItems ?? menuOptions.length} />
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sectionNavRow}>
            {sectionItems.map((section) => (
              <Pressable
                key={section.id}
                style={[
                  styles.sectionChip,
                  section.tone === "accent" ? styles.sectionChipAccent : null,
                  activeSection === section.id ? styles.sectionChipActive : null
                ]}
                onPress={() => setActiveSection(section.id)}
              >
                <Text style={[styles.sectionChipText, activeSection === section.id ? styles.sectionChipTextActive : null]}>
                  {section.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {activeSection === "overview" ? (
          <>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Operations pulse</Text>
              <Text style={styles.copy}>Mobile now mirrors the web workspace structure so supervisors can move between operations and management without context switching.</Text>
              <View style={styles.overviewGrid}>
                <InsightCard label="Takeaway queue" value={`${orders.filter((order) => order.type === "TAKEAWAY" && order.status !== "PAID").length}`} detail="Orders still in flight" />
                <InsightCard label="Kitchen watch" value={`${kitchenOrders.length}`} detail="Tickets needing line attention" />
                <InsightCard label="Low stock" value={`${lowStockItems.length}`} detail="Items below or near reorder" />
                <InsightCard label="Live sync" value={syncState.isOnline ? "Online" : "Offline"} detail={formatTime(syncState.lastSyncedAt)} />
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.sectionHeaderRow}>
                <View>
                  <Text style={styles.sectionTitle}>Priority queues</Text>
                  <Text style={styles.copy}>The fastest path to what matters right now.</Text>
                </View>
              </View>
              <QueueCard
                title="Orders awaiting payment"
                value={unpaidOrders.length}
                detail={unpaidOrders[0] ? `${unpaidOrders[0].orderNumber} · ${paymentState(unpaidOrders[0])}` : "No unpaid orders."}
              />
              <QueueCard
                title="Ready for dispatch or pickup"
                value={deliveryOrders.length}
                detail={deliveryOrders[0] ? `${deliveryOrders[0].orderNumber} · ${deliveryOrders[0].customerName ?? "Walk-in"}` : "Nothing waiting at dispatch."}
              />
              <QueueCard
                title="Management refresh"
                value={canManageRestaurant ? staff.length + deliveryAgents.length : inventory.length + tables.length}
                detail={canManageRestaurant ? managementStatus : "Role-limited view loaded."}
              />
            </View>
          </>
        ) : null}

        {activeSection === "cashier" && canCreateOrders ? (
          <>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>New order</Text>
              <Text style={styles.copy}>Build a cart, assign the guest context, and save even when the network is unstable.</Text>

              <View style={styles.stepBlock}>
                <Text style={styles.stepLabel}>1 · Order type</Text>
                <View style={styles.chipRow}>
                  {(["DINE_IN", "TAKEAWAY"] as const).map((mode) => (
                    <Pressable
                      key={mode}
                      style={[styles.modeChip, orderMode === mode ? styles.modeChipActive : null]}
                      onPress={() => {
                        setOrderMode(mode);
                        setSelectedTableId(null);
                        setSelectedDeliveryAgentId(null);
                      }}
                    >
                      <Text style={[styles.modeChipText, orderMode === mode ? styles.modeChipTextActive : null]}>
                        {mode === "DINE_IN" ? "Dine in" : "Takeaway"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.stepBlock}>
                <Text style={styles.stepLabel}>2 · {orderMode === "DINE_IN" ? "Table assignment" : "Delivery details"}</Text>
                {orderMode === "DINE_IN" ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.menuScroller}>
                    {activeTables.map((table) => (
                      <Pressable
                        key={table.id}
                        style={[styles.menuCard, selectedTableId === table.id ? styles.menuCardSelected : null]}
                        onPress={() => setSelectedTableId(table.id)}
                      >
                        <Text style={styles.menuCategory}>Table</Text>
                        <Text style={styles.menuName}>{table.label}</Text>
                        <Text style={styles.menuPrice}>{table.capacity} seats</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : (
                  <>
                    <TextInput style={styles.input} value={customerName} onChangeText={setCustomerName} placeholder="Customer name" />
                    <TextInput style={styles.input} value={customerPhone} onChangeText={setCustomerPhone} placeholder="Customer phone" keyboardType="phone-pad" />
                    <TextInput style={styles.input} value={deliveryLocation} onChangeText={setDeliveryLocation} placeholder="Delivery location" />
                    <TextInput style={styles.input} value={deliveryAddress} onChangeText={setDeliveryAddress} placeholder="Delivery address" />
                    {selectedDeliveryAgentId ? (
                      <Pressable
                        style={[styles.toggleCard, sendDispatchSms ? styles.toggleCardActive : null]}
                        onPress={() => setSendDispatchSms((current) => !current)}
                      >
                        <View style={[styles.toggleKnob, sendDispatchSms ? styles.toggleKnobActive : null]} />
                        <View style={styles.toggleCopy}>
                          <Text style={styles.catalogItemName}>Send pickup SMS</Text>
                          <Text style={styles.copy}>Match the web checkout flow for takeaway dispatch.</Text>
                        </View>
                      </Pressable>
                    ) : null}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.menuScroller}>
                      {activeDeliveryAgents.map((agent) => (
                        <Pressable
                          key={agent.id}
                          style={[styles.menuCard, selectedDeliveryAgentId === agent.id ? styles.menuCardSelected : null]}
                          onPress={() => setSelectedDeliveryAgentId(selectedDeliveryAgentId === agent.id ? null : agent.id)}
                        >
                          <Text style={styles.menuCategory}>Courier</Text>
                          <Text style={styles.menuName}>{agent.firstName} {agent.lastName}</Text>
                          <Text style={styles.menuPrice}>{agent.phone}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </>
                )}
                {orderMode === "DINE_IN" ? (
                  <>
                    <TextInput style={styles.input} value={customerName} onChangeText={setCustomerName} placeholder="Customer name (optional)" />
                    <TextInput style={styles.input} value={customerPhone} onChangeText={setCustomerPhone} placeholder="Customer phone (optional)" keyboardType="phone-pad" />
                  </>
                ) : null}
              </View>

              <View style={styles.stepBlock}>
                <Text style={styles.stepLabel}>3 · Add items</Text>
                <TextInput
                  style={styles.input}
                  value={menuSearch}
                  onChangeText={(text) => {
                    setMenuSearch(text);
                    setSelectedMenuItemId(null);
                  }}
                  placeholder="Search menu..."
                  autoCorrect={false}
                  onSubmitEditing={() => {
                    const first = filteredMenuOptions[0];
                    if (first) {
                      setSelectedMenuItemId(first.id);
                      setMenuSearch(first.name);
                    }
                  }}
                />
                {selectedMenuItem ? (
                  <View style={styles.selectedItemBanner}>
                    <View style={styles.searchResultCopy}>
                      <Text style={styles.menuCategory}>{selectedMenuItem.category}</Text>
                      <Text style={styles.catalogItemName}>{selectedMenuItem.name}</Text>
                    </View>
                    <View style={styles.selectedItemMeta}>
                      <Text style={styles.catalogPrice}>{formatCurrency(selectedMenuItem.price)}</Text>
                      <Pressable
                        style={styles.textButton}
                        onPress={() => {
                          setSelectedMenuItemId(null);
                          setMenuSearch("");
                        }}
                      >
                        <Text style={styles.textButtonText}>Change</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
                {showMenuResults && filteredMenuOptions.length === 0 ? (
                  <EmptyState title="No matching products" body="Try product name, category, or a word from the description." />
                ) : null}
                {showMenuResults ? (
                  <View style={styles.searchResultsList}>
                    {filteredMenuOptions.map((item) => (
                      <Pressable
                        key={item.id}
                        style={[styles.searchResultCard, selectedMenuItemId === item.id ? styles.menuCardSelected : null]}
                        onPress={() => {
                          setSelectedMenuItemId(item.id);
                          setMenuSearch(item.name);
                        }}
                      >
                        <View style={styles.searchResultCopy}>
                          <Text style={styles.catalogItemName}>{item.name}</Text>
                          <Text style={styles.searchItemMeta}>{item.category} · {formatCurrency(item.price)}</Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {!showMenuResults && !selectedMenuItem ? (
                  <Text style={styles.searchHint}>Type a product or category name to search and select one item at a time.</Text>
                ) : null}
                <View style={styles.addItemRow}>
                  <TextInput style={[styles.input, styles.qtyInput]} value={quantity} onChangeText={setQuantity} placeholder="Qty" keyboardType="numeric" />
                  <Pressable
                    style={[styles.addItemButton, !selectedMenuItemId ? styles.addItemButtonDisabled : null]}
                    onPress={addToCart}
                    disabled={!selectedMenuItemId}
                  >
                    <Text style={styles.addItemButtonText}>Add to cart</Text>
                  </Pressable>
                </View>
              </View>

              {orderCart.length > 0 ? (
                <View style={styles.cartBlock}>
                  {orderCart.map((entry) => (
                    <View key={entry.menuItemId} style={styles.cartRow}>
                      <View style={styles.cartRowInfo}>
                        <Text style={styles.cartItemName}>{entry.name}</Text>
                        <Text style={styles.cartItemMeta}>x {entry.quantity} · {formatCurrency(entry.price * entry.quantity)}</Text>
                      </View>
                      <Pressable style={styles.cartRemoveBtn} onPress={() => setOrderCart((prev) => prev.filter((item) => item.menuItemId !== entry.menuItemId))}>
                        <Text style={styles.cartRemoveBtnText}>Remove</Text>
                      </Pressable>
                    </View>
                  ))}
                  <View style={styles.cartSubtotalRow}>
                    <Text style={styles.cartSubtotalLabel}>Subtotal</Text>
                    <Text style={styles.cartSubtotalValue}>{formatCurrency(orderCart.reduce((sum, item) => sum + item.price * item.quantity, 0))}</Text>
                  </View>
                </View>
              ) : null}

              <Pressable style={[styles.primaryButton, orderCart.length === 0 ? styles.primaryButtonDisabled : null]} onPress={() => void createOfflineOrder()} disabled={orderCart.length === 0}>
                <Text style={styles.primaryButtonText}>Place order</Text>
              </Pressable>
            </View>

            {canTakePayments ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Payments</Text>
                <Text style={styles.copy}>Record cash or M-Pesa against the current queue with the same offline-first behavior as web operations.</Text>
                <View style={styles.chipRow}>
                  {(["CASH", "MPESA"] as const).map((method) => (
                    <Pressable key={method} style={[styles.modeChip, paymentMethod === method ? styles.modeChipActive : null]} onPress={() => setPaymentMethod(method)}>
                      <Text style={[styles.modeChipText, paymentMethod === method ? styles.modeChipTextActive : null]}>{method}</Text>
                    </Pressable>
                  ))}
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.menuScroller}>
                  {unpaidOrders.map((order) => (
                    <Pressable key={order.id} style={[styles.menuCard, paymentOrderId === order.id ? styles.menuCardSelected : null]} onPress={() => selectPaymentOrder(order.id)}>
                      <Text style={styles.menuCategory}>{order.type === "DINE_IN" ? "Dine in" : "Takeaway"}{order.table ? ` · ${order.table.label}` : ""}</Text>
                      <Text style={styles.menuName}>{order.orderNumber}</Text>
                      <Text style={styles.menuPrice}>{paymentState(order)}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <TextInput style={styles.input} value={paymentAmount} onChangeText={setPaymentAmount} placeholder="Amount (KES)" keyboardType="numeric" />
                <Pressable style={styles.primaryButton} onPress={() => void saveOfflinePayment()}>
                  <Text style={styles.primaryButtonText}>Save payment</Text>
                </Pressable>
              </View>
            ) : null}
          </>
        ) : null}

        {activeSection === "orders" ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Orders</Text>
            <Text style={styles.copy}>The web order board, adapted for touch-first scanning.</Text>
            {orders.length === 0 ? <EmptyState title="No orders yet" body="Synced and queued tickets will appear here." /> : null}
            {orders.map((order) => (
              <View key={`${order.id}-${order.orderNumber}`} style={styles.orderCard}>
                <View style={styles.orderHeader}>
                  <View style={styles.orderHeaderCopy}>
                    <Text style={styles.orderNumber}>{order.orderNumber}</Text>
                    <Text style={styles.copy}>
                      {order.type} · {order.status}
                      {order.table ? ` · ${order.table.label}` : ""}
                    </Text>
                  </View>
                  <Text style={styles.orderTotal}>{formatCurrency(order.totals.subtotal)}</Text>
                </View>
                <Text style={styles.copy}>{order.customerName ?? "Walk-in"} · {paymentState(order)}</Text>
                {order.deliveryAgent ? (
                  <Text style={styles.copy}>Courier · {order.deliveryAgent.firstName} {order.deliveryAgent.lastName}</Text>
                ) : null}
                <View style={styles.pillRow}>
                  {order.items.map((item) => (
                    <Pill key={item.id} text={`${item.quantity}x ${item.menuItem.name} · ${item.status}`} />
                  ))}
                </View>
                <View style={styles.actionRow}>
                  {canCreateOrders && order.status === "OPEN" ? (
                    <ActionButton label="Send to kitchen" onPress={() => void saveOfflineStatus(order.id, "SENT_TO_KITCHEN")} />
                  ) : null}
                  {canCreateOrders && canCancelOrder(order.status) ? (
                    <ActionButton label="Cancel order" onPress={() => void saveOfflineStatus(order.id, "VOIDED")} />
                  ) : null}
                  {canRunKitchen && ["SENT_TO_KITCHEN", "PARTIALLY_READY"].includes(order.status) ? (
                    <ActionButton label="Mark ready" onPress={() => void saveOfflineStatus(order.id, "READY")} />
                  ) : null}
                  {canViewDelivery && order.type === "TAKEAWAY" && order.status === "READY" ? (
                    <ActionButton label="Mark paid" onPress={() => void saveOfflineStatus(order.id, "PAID")} />
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {activeSection === "menu" ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Menu catalog</Text>
            <Text style={styles.copy}>All categories from the web app are available here for quick reference and order building.</Text>
            <TextInput
              style={styles.input}
              value={catalogSearch}
              onChangeText={setCatalogSearch}
              placeholder="Search products, categories, or descriptions"
              autoCorrect={false}
            />
            {filteredCatalog.length === 0 ? <EmptyState title="No matching products" body="The live server returned menu data, but nothing matched this search." /> : null}
            {filteredCatalog.map((category) => (
              <View key={category.id} style={styles.catalogBlock}>
                <View style={styles.catalogHeader}>
                  <Text style={styles.catalogTitle}>{category.name}</Text>
                  <Text style={styles.catalogCount}>{category.items.length} items</Text>
                </View>
                {category.items.map((item) => (
                  <View key={item.id} style={styles.catalogRow}>
                    <View style={styles.catalogInfo}>
                      <Text style={styles.catalogItemName}>{item.name}</Text>
                      <Text style={styles.copy}>{item.description || "No description"}</Text>
                    </View>
                    <View style={styles.catalogMeta}>
                      <Text style={styles.catalogPrice}>{formatCurrency(item.price)}</Text>
                      <Text style={styles.catalogAvailability}>{item.isAvailable === false ? "Unavailable" : "Available"}</Text>
                    </View>
                  </View>
                ))}
              </View>
            ))}
            {canManageRestaurant ? (
              <View style={styles.editorCard}>
                <Text style={styles.subsectionTitle}>Edit menu item</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.menuScroller}>
                  {menuOptions.map((item) => (
                    <Pressable
                      key={item.id}
                      style={[styles.menuCard, editingMenuItemId === item.id ? styles.menuCardSelected : null]}
                      onPress={() => beginMenuEdit(item)}
                    >
                      <Text style={styles.menuCategory}>{item.category}</Text>
                      <Text style={styles.menuName}>{item.name}</Text>
                      <Text style={styles.menuPrice}>{formatCurrency(item.price)}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                {editingMenuItemId ? (
                  <>
                    <TextInput style={styles.input} value={editMenuName} onChangeText={setEditMenuName} placeholder="Item name" />
                    <TextInput style={styles.input} value={editMenuPrice} onChangeText={setEditMenuPrice} placeholder="Price" keyboardType="numeric" />
                    <TextInput style={styles.input} value={editMenuDescription} onChangeText={setEditMenuDescription} placeholder="Description" />
                    <Pressable
                      style={[styles.toggleCard, editMenuIsAvailable ? styles.toggleCardActive : null]}
                      onPress={() => setEditMenuIsAvailable((current) => !current)}
                    >
                      <View style={[styles.toggleKnob, editMenuIsAvailable ? styles.toggleKnobActive : null]} />
                      <View style={styles.toggleCopy}>
                        <Text style={styles.catalogItemName}>Available for sale</Text>
                        <Text style={styles.copy}>Disable items without deleting them.</Text>
                      </View>
                    </Pressable>
                    <Pressable style={styles.primaryButton} onPress={() => void saveMenuItem()}>
                      <Text style={styles.primaryButtonText}>Save menu item</Text>
                    </Pressable>
                  </>
                ) : (
                  <EmptyState title="Choose an item" body="Select any menu card above to edit its price, description, or availability." />
                )}
              </View>
            ) : null}
          </View>
        ) : null}

        {activeSection === "tables" && canSeeTables ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Tables and alerts</Text>
            <Text style={styles.copy}>Capacity and availability are visible from the same mobile shell now.</Text>
            <View style={styles.overviewGrid}>
              <InsightCard label="Active tables" value={`${activeTables.length}`} detail="Ready for seating" />
              <InsightCard label="Inactive tables" value={`${inactiveTables.length}`} detail="Disabled or unavailable" />
            </View>
            {tables.map((table) => (
              <View key={table.id} style={styles.simpleRow}>
                <View>
                  <Text style={styles.catalogItemName}>{table.label}</Text>
                  <Text style={styles.copy}>{table.capacity} seats</Text>
                </View>
                <Text style={[styles.badgeTextDark, table.isActive ? styles.goodText : styles.warningText]}>
                  {table.isActive ? "Active" : "Inactive"}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {activeSection === "inventory" && canSeeInventory ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Inventory</Text>
            <Text style={styles.copy}>Low stock watch plus recipe linkage from the web management surface.</Text>
            <View style={styles.overviewGrid}>
              <InsightCard label="Stock items" value={`${inventory.length}`} detail="Tracked inventory records" />
              <InsightCard label="Recipes" value={`${recipes.length}`} detail="Menu to stock mappings" />
              <InsightCard label="Low stock" value={`${lowStockItems.length}`} detail="Needs replenishment" />
            </View>
            <Text style={styles.subsectionTitle}>Low stock</Text>
            {lowStockItems.length === 0 ? <EmptyState title="No stock alerts" body="All tracked items are above their reorder thresholds." /> : null}
            {lowStockItems.map((item) => (
              <View key={item.id} style={styles.simpleRow}>
                <View>
                  <Text style={styles.catalogItemName}>{item.name}</Text>
                  <Text style={styles.copy}>{item.quantity} {item.unit} on hand · reorder at {item.reorderLevel}</Text>
                </View>
                <Text style={styles.warningText}>Low</Text>
              </View>
            ))}
            <Text style={styles.subsectionTitle}>Recipe coverage</Text>
            {recipes.map((recipe) => (
              <View key={recipe.id} style={styles.recipeCard}>
                <Text style={styles.catalogItemName}>{recipe.menuItem.name}</Text>
                <View style={styles.pillRow}>
                  {recipe.items.map((item) => (
                    <Pill key={item.id} text={`${item.stockItem.name} · ${item.quantity} ${item.stockItem.unit}`} />
                  ))}
                </View>
              </View>
            ))}
            {canManageRestaurant ? (
              <>
                <View style={styles.editorCard}>
                  <Text style={styles.subsectionTitle}>Add stock item</Text>
                  <TextInput style={styles.input} value={stockName} onChangeText={setStockName} placeholder="Stock item name" />
                  <TextInput style={styles.input} value={stockUnit} onChangeText={setStockUnit} placeholder="Unit e.g. kg, pcs, ltr" />
                  <View style={styles.addItemRow}>
                    <TextInput style={[styles.input, styles.flexInput]} value={stockQuantity} onChangeText={setStockQuantity} placeholder="Quantity" keyboardType="numeric" />
                    <TextInput style={[styles.input, styles.flexInput]} value={stockReorderLevel} onChangeText={setStockReorderLevel} placeholder="Reorder level" keyboardType="numeric" />
                  </View>
                  <Pressable style={styles.primaryButton} onPress={() => void createStockItem()}>
                    <Text style={styles.primaryButtonText}>Create stock item</Text>
                  </Pressable>
                </View>

                <View style={styles.editorCard}>
                  <Text style={styles.subsectionTitle}>Update stock levels</Text>
                  {inventory.map((item) => {
                    const draft = stockDrafts[item.id] ?? {
                      quantity: String(item.quantity),
                      reorderLevel: String(item.reorderLevel)
                    };

                    return (
                      <View key={item.id} style={styles.inventoryEditorRow}>
                        <View style={styles.catalogInfo}>
                          <Text style={styles.catalogItemName}>{item.name}</Text>
                          <Text style={styles.copy}>{item.unit}</Text>
                        </View>
                        <TextInput
                          style={[styles.input, styles.smallInput]}
                          value={draft.quantity}
                          onChangeText={(text) => updateStockDraft(item.id, { quantity: text })}
                          placeholder="Qty"
                          keyboardType="numeric"
                        />
                        <TextInput
                          style={[styles.input, styles.smallInput]}
                          value={draft.reorderLevel}
                          onChangeText={(text) => updateStockDraft(item.id, { reorderLevel: text })}
                          placeholder="Reorder"
                          keyboardType="numeric"
                        />
                        <Pressable style={styles.inlineActionButton} onPress={() => void saveStockItem(item)}>
                          <Text style={styles.inlineActionButtonText}>Save</Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>

                <View style={styles.editorCard}>
                  <Text style={styles.subsectionTitle}>Recipe setup</Text>
                  <TextInput style={styles.input} value={recipeMenuItemId} onChangeText={setRecipeMenuItemId} placeholder="Menu item ID" keyboardType="numeric" />
                  {recipeDraftItems.map((entry, index) => (
                    <View key={`${index}-${entry.stockItemId}`} style={styles.recipeDraftRow}>
                      <TextInput
                        style={[styles.input, styles.flexInput]}
                        value={entry.stockItemId}
                        onChangeText={(text) => updateRecipeDraftItem(index, { stockItemId: text })}
                        placeholder="Stock item ID"
                        keyboardType="numeric"
                      />
                      <TextInput
                        style={[styles.input, styles.flexInput]}
                        value={entry.quantity}
                        onChangeText={(text) => updateRecipeDraftItem(index, { quantity: text })}
                        placeholder="Quantity"
                        keyboardType="numeric"
                      />
                      <Pressable style={styles.textButton} onPress={() => removeRecipeDraftItem(index)}>
                        <Text style={styles.textButtonText}>Remove</Text>
                      </Pressable>
                    </View>
                  ))}
                  <View style={styles.actionRow}>
                    <ActionButton label="Add recipe line" onPress={addRecipeDraftItem} />
                    <ActionButton label="Save recipe" onPress={() => void saveRecipe()} />
                  </View>
                </View>
              </>
            ) : null}
          </View>
        ) : null}

        {activeSection === "reports" && canSeeReports ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Reports</Text>
            <Text style={styles.copy}>Daily performance metrics, consistent with the web reporting panel.</Text>
            {report ? (
              <>
                <View style={styles.overviewGrid}>
                  <InsightCard label="Sales" value={formatCurrency(report.salesTotal)} detail={report.date} />
                  <InsightCard label="Payments" value={`${report.paymentCount}`} detail="Transactions recorded" />
                  <InsightCard label="Orders" value={`${report.ordersCount}`} detail="Tickets processed" />
                  <InsightCard label="Items sold" value={`${report.itemsSold}`} detail="Line items served" />
                </View>
                <Text style={styles.subsectionTitle}>Low stock from report</Text>
                {report.lowStockItems.map((item) => (
                  <View key={item.id} style={styles.simpleRow}>
                    <View>
                      <Text style={styles.catalogItemName}>{item.name}</Text>
                      <Text style={styles.copy}>{item.quantity} {item.unit} remaining</Text>
                    </View>
                    <Text style={styles.warningText}>Reorder {item.reorderLevel}</Text>
                  </View>
                ))}
              </>
            ) : (
              <EmptyState title="Report unavailable" body={managementStatus} />
            )}
          </View>
        ) : null}

        {activeSection === "restaurant" && canManageRestaurant ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Restaurant profile</Text>
            <Text style={styles.copy}>Operational identity and brand metadata from tenant management.</Text>
            {tenantProfile ? (
              <>
                <View style={styles.profileBanner}>
                  <View style={[styles.brandSwatch, { backgroundColor: tenantProfile.brandColor || "#a64b2a" }]} />
                  <View style={styles.profileCopy}>
                    <Text style={styles.catalogTitle}>{tenantProfile.name}</Text>
                    <Text style={styles.copy}>{tenantProfile.slug}</Text>
                  </View>
                </View>
                <InfoRow label="Address" value={tenantProfile.address || "Not set"} />
                <InfoRow label="Phone" value={tenantProfile.phone || "Not set"} />
                <InfoRow label="Email" value={tenantProfile.contactEmail || "Not set"} />
                <InfoRow label="Logo URL" value={tenantProfile.logoUrl || "Not set"} />
              </>
            ) : (
              <EmptyState title="Profile unavailable" body={managementStatus} />
            )}
          </View>
        ) : null}

        {activeSection === "people" && canManageRestaurant ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>People</Text>
            <Text style={styles.copy}>Staff accounts and delivery profiles in one mobile section.</Text>
            <Text style={styles.subsectionTitle}>Staff</Text>
            {staff.map((member) => (
              <View key={member.id} style={styles.simpleRow}>
                <View>
                  <Text style={styles.catalogItemName}>{member.firstName} {member.lastName}</Text>
                  <Text style={styles.copy}>{member.email} · {member.role}</Text>
                </View>
                <Text style={[styles.badgeTextDark, member.isActive ? styles.goodText : styles.warningText]}>
                  {member.isActive ? "Active" : "Inactive"}
                </Text>
              </View>
            ))}
            <Text style={styles.subsectionTitle}>Delivery profiles</Text>
            {deliveryAgents.map((agent) => (
              <View key={agent.id} style={styles.simpleRow}>
                <View>
                  <Text style={styles.catalogItemName}>{agent.firstName} {agent.lastName}</Text>
                  <Text style={styles.copy}>{agent.phone}{agent.notes ? ` · ${agent.notes}` : ""}</Text>
                </View>
                <Text style={[styles.badgeTextDark, agent.isActive ? styles.goodText : styles.warningText]}>
                  {agent.isActive ? "Active" : "Inactive"}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {activeSection === "integrations" && canManageRestaurant ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Integrations</Text>
            <Text style={styles.copy}>SMS and M-Pesa visibility, aligned with the web admin workspace.</Text>
            <Text style={styles.subsectionTitle}>SMS activity</Text>
            {smsMessages.length === 0 ? <EmptyState title="No SMS history yet" body={managementStatus} /> : null}
            {smsMessages.slice(0, 8).map((message) => (
              <View key={message.id} style={styles.integrationCard}>
                <Text style={styles.catalogItemName}>{message.recipient}</Text>
                <Text style={styles.copy}>{message.message}</Text>
                <Text style={styles.integrationMeta}>{message.status} · {formatTime(message.createdAt)}</Text>
              </View>
            ))}
            <Text style={styles.subsectionTitle}>M-Pesa activity</Text>
            {mpesaTransactions.length === 0 ? <EmptyState title="No M-Pesa transactions yet" body="Latest transaction records will appear here when live activity is available." /> : null}
            {mpesaTransactions.slice(0, 8).map((transaction) => (
              <View key={transaction.id} style={styles.integrationCard}>
                <Text style={styles.catalogItemName}>{transaction.phoneNumber}</Text>
                <Text style={styles.copy}>{formatCurrency(transaction.amount)} · {transaction.reference || "No reference"}</Text>
                <Text style={styles.integrationMeta}>{transaction.status} · {formatTime(transaction.createdAt)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {activeSection === "kitchen" && canRunKitchen ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Kitchen queue</Text>
            <Text style={styles.copy}>Move tickets from open to ready without leaving the line view.</Text>
            {kitchenOrders.map((order) => (
              <View key={order.id} style={styles.orderCard}>
                <View style={styles.orderHeader}>
                  <View style={styles.orderHeaderCopy}>
                    <Text style={styles.orderNumber}>{order.orderNumber}</Text>
                    <Text style={styles.copy}>
                      {order.type} · {order.status}
                      {order.table ? ` · ${order.table.label}` : ""}
                    </Text>
                  </View>
                  <Text style={styles.orderTotal}>{formatCurrency(order.totals.subtotal)}</Text>
                </View>
                {order.items.map((item) => (
                  <View key={item.id} style={styles.kitchenItemRow}>
                    <Text style={styles.copy}>{item.quantity} x {item.menuItem.name} · {item.status}</Text>
                    <View style={styles.actionRow}>
                      <ActionButton label="Prep" onPress={() => void saveKitchenItemStatus(order.id, item.id, "PREPARING")} />
                      <ActionButton label="Ready" onPress={() => void saveKitchenItemStatus(order.id, item.id, "READY")} />
                    </View>
                  </View>
                ))}
                <View style={styles.actionRow}>
                  {order.status === "OPEN" ? <ActionButton label="Send to kitchen" onPress={() => void saveOfflineStatus(order.id, "SENT_TO_KITCHEN")} /> : null}
                  {["SENT_TO_KITCHEN", "PARTIALLY_READY"].includes(order.status) ? <ActionButton label="Mark ready" onPress={() => void saveOfflineStatus(order.id, "READY")} /> : null}
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {activeSection === "delivery" && canViewDelivery ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Dispatch board</Text>
            <Text style={styles.copy}>Delivery staff can focus on takeaway orders that are ready or already paid.</Text>
            {deliveryOrders.map((order) => (
              <View key={order.id} style={styles.orderCard}>
                <View style={styles.orderHeader}>
                  <View style={styles.orderHeaderCopy}>
                    <Text style={styles.orderNumber}>{order.orderNumber}</Text>
                    <Text style={styles.copy}>{order.customerName ?? "Walk-in"} · {order.status}</Text>
                  </View>
                  <Text style={styles.orderTotal}>{paymentState(order)}</Text>
                </View>
                <Text style={styles.copy}>{order.deliveryLocation ?? "No delivery location"} · {order.deliveryAddress ?? "-"}</Text>
                <Text style={styles.copy}>{order.customerPhone ?? "No phone captured"}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function MetricCard({ label, value, prefix = "" }: { label: string; value: number; prefix?: string }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>
        {prefix}
        {Number(value).toLocaleString()}
      </Text>
    </View>
  );
}

function InsightCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <View style={styles.insightCard}>
      <Text style={styles.insightLabel}>{label}</Text>
      <Text style={styles.insightValue}>{value}</Text>
      <Text style={styles.insightDetail}>{detail}</Text>
    </View>
  );
}

function QueueCard({ title, value, detail }: { title: string; value: number; detail: string }) {
  return (
    <View style={styles.queueCard}>
      <View>
        <Text style={styles.catalogItemName}>{title}</Text>
        <Text style={styles.copy}>{detail}</Text>
      </View>
      <Text style={styles.queueValue}>{value}</Text>
    </View>
  );
}

function ActionButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.inlineActionButton} onPress={onPress}>
      <Text style={styles.inlineActionButtonText}>{label}</Text>
    </Pressable>
  );
}

function Pill({ text }: { text: string }) {
  return (
    <View style={styles.pill}>
      <Text style={styles.pillText}>{text}</Text>
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.emptyState}>
      <Text style={styles.catalogItemName}>{title}</Text>
      <Text style={styles.copy}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#f4efe7"
  },
  content: {
    padding: 20,
    gap: 18
  },
  heroCard: {
    position: "relative",
    overflow: "hidden",
    backgroundColor: "rgba(255, 251, 245, 0.92)",
    borderRadius: 24,
    padding: 22,
    gap: 16,
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.14)",
    shadowColor: "#271e12",
    shadowOpacity: 0.08,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6
  },
  heroGlowPrimary: {
    position: "absolute",
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: "rgba(166, 75, 42, 0.08)",
    top: -60,
    right: -40
  },
  heroGlowSecondary: {
    position: "absolute",
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: "rgba(47, 107, 61, 0.06)",
    bottom: -40,
    left: -30
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12
  },
  headerCopy: {
    flex: 1,
    gap: 4
  },
  headerActions: {
    gap: 10
  },
  eyebrow: {
    color: "#a64b2a",
    letterSpacing: 2.5,
    textTransform: "uppercase",
    fontSize: 12
  },
  title: {
    fontSize: 32,
    lineHeight: 34,
    fontWeight: "800",
    color: "#1f1a16"
  },
  copy: {
    color: "#6e6257",
    lineHeight: 20
  },
  syncBanner: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: "rgba(255, 250, 242, 0.92)",
    color: "#6e6257",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.14)"
  },
  statusText: {
    color: "#7f351d",
    fontWeight: "700"
  },
  metricGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  metricCard: {
    width: "31%",
    minWidth: 96,
    padding: 14,
    borderRadius: 18,
    backgroundColor: "#fffaf2",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.14)"
  },
  metricLabel: {
    color: "#6e6257",
    fontSize: 12
  },
  metricValue: {
    marginTop: 6,
    fontSize: 22,
    fontWeight: "800",
    color: "#1f1a16"
  },
  sectionNavRow: {
    gap: 10,
    paddingTop: 4
  },
  sectionChip: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: "#fffaf2",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.14)"
  },
  sectionChipAccent: {
    backgroundColor: "rgba(166, 75, 42, 0.08)"
  },
  sectionChipActive: {
    backgroundColor: "#a64b2a",
    borderColor: "#a64b2a"
  },
  sectionChipText: {
    color: "#7f351d",
    fontWeight: "700"
  },
  sectionChipTextActive: {
    color: "#fffaf2"
  },
  card: {
    backgroundColor: "rgba(255, 251, 245, 0.92)",
    borderRadius: 22,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.14)",
    shadowColor: "#271e12",
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: "800",
    color: "#201814"
  },
  sectionHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12
  },
  overviewGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  insightCard: {
    width: "48%",
    minWidth: 150,
    borderRadius: 20,
    padding: 14,
    backgroundColor: "#fffaf2",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.12)"
  },
  insightLabel: {
    color: "#8b4a2d",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    fontSize: 12
  },
  insightValue: {
    marginTop: 8,
    color: "#1c1a17",
    fontSize: 22,
    fontWeight: "800"
  },
  insightDetail: {
    marginTop: 6,
    color: "#6b6259",
    lineHeight: 18
  },
  queueCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderRadius: 18,
    padding: 14,
    backgroundColor: "#fffaf2",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.12)"
  },
  queueValue: {
    fontSize: 28,
    fontWeight: "800",
    color: "#7f351d"
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  modeChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#fffaf2",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.14)"
  },
  modeChipActive: {
    backgroundColor: "#a64b2a",
    borderColor: "#a64b2a"
  },
  modeChipText: {
    color: "#6e6257",
    fontWeight: "700"
  },
  modeChipTextActive: {
    color: "#fffaf2"
  },
  input: {
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.14)",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: "#fffdf9"
  },
  flexInput: {
    flex: 1
  },
  smallInput: {
    width: 84,
    textAlign: "center"
  },
  menuScroller: {
    gap: 12,
    paddingVertical: 2
  },
  menuCard: {
    width: 180,
    borderRadius: 18,
    padding: 16,
    backgroundColor: "#fffaf2",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.12)"
  },
  menuCardSelected: {
    borderColor: "#a64b2a",
    backgroundColor: "rgba(166,75,42,0.08)"
  },
  menuCategory: {
    color: "#8b4a2d",
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 1
  },
  menuName: {
    marginTop: 6,
    fontSize: 18,
    fontWeight: "800",
    color: "#201814"
  },
  menuPrice: {
    marginTop: 8,
    color: "#6b6157"
  },
  stepBlock: {
    gap: 10
  },
  searchResultsList: {
    gap: 10
  },
  selectedItemBanner: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: "rgba(166,75,42,0.08)",
    borderWidth: 1,
    borderColor: "#a64b2a"
  },
  selectedItemMeta: {
    alignItems: "flex-end",
    gap: 2
  },
  searchResultCard: {
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: "#fffaf2",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.12)"
  },
  searchResultCopy: {
    flex: 1,
    gap: 4
  },
  searchItemMeta: {
    color: "#6e6257",
    fontSize: 13
  },
  searchHint: {
    color: "#6e6257",
    fontSize: 13
  },
  toggleCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: "#f7f2ea",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.1)"
  },
  toggleCardActive: {
    borderColor: "#a64b2a",
    backgroundColor: "rgba(166,75,42,0.08)"
  },
  toggleKnob: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#d0c3b2"
  },
  toggleKnobActive: {
    backgroundColor: "#a64b2a"
  },
  toggleCopy: {
    flex: 1,
    gap: 2
  },
  stepLabel: {
    fontWeight: "800",
    color: "#8b4a2d",
    fontSize: 13,
    textTransform: "uppercase",
    letterSpacing: 1
  },
  addItemRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center"
  },
  qtyInput: {
    width: 74,
    textAlign: "center"
  },
  addItemButton: {
    flex: 1,
    backgroundColor: "#a64b2a",
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: "center"
  },
  addItemButtonDisabled: {
    backgroundColor: "#c4b8ae"
  },
  addItemButtonText: {
    color: "#fff8f2",
    fontWeight: "800"
  },
  cartBlock: {
    borderRadius: 16,
    backgroundColor: "#fffaf2",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.12)",
    overflow: "hidden"
  },
  cartRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(89,69,47,0.08)"
  },
  cartRowInfo: {
    flex: 1,
    gap: 2
  },
  cartItemName: {
    fontWeight: "700",
    color: "#201814",
    fontSize: 14
  },
  cartItemMeta: {
    color: "#6b6157",
    fontSize: 13
  },
  cartRemoveBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  cartRemoveBtnText: {
    color: "#8b4a2d",
    fontWeight: "700"
  },
  cartSubtotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  cartSubtotalLabel: {
    color: "#6b6157",
    fontWeight: "700"
  },
  cartSubtotalValue: {
    fontWeight: "800",
    color: "#201814"
  },
  editorCard: {
    marginTop: 10,
    gap: 10,
    padding: 14,
    borderRadius: 18,
    backgroundColor: "#f7f2ea"
  },
  primaryButton: {
    backgroundColor: "#a64b2a",
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center"
  },
  primaryButtonDisabled: {
    backgroundColor: "#c4b8ae"
  },
  primaryButtonText: {
    color: "#fff8f2",
    fontWeight: "800"
  },
  secondaryButton: {
    backgroundColor: "#fffaf2",
    borderWidth: 1,
    borderColor: "rgba(89,69,47,0.14)",
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: "center"
  },
  secondaryButtonText: {
    color: "#7f351d",
    fontWeight: "800"
  },
  orderCard: {
    gap: 8,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "rgba(89,69,47,0.1)"
  },
  orderHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12
  },
  orderHeaderCopy: {
    flex: 1
  },
  orderNumber: {
    fontWeight: "800",
    color: "#201814"
  },
  orderTotal: {
    fontWeight: "800",
    color: "#7f351d"
  },
  kitchenItemRow: {
    gap: 8,
    padding: 12,
    borderRadius: 16,
    backgroundColor: "#f7f2ea"
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  inlineActionButton: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "#a64b2a"
  },
  inlineActionButtonText: {
    color: "#fff8f2",
    fontWeight: "800"
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#efe7db"
  },
  pillText: {
    color: "#5f5347",
    fontSize: 12,
    fontWeight: "700"
  },
  catalogBlock: {
    gap: 10,
    paddingTop: 6
  },
  catalogHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  catalogTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#201814"
  },
  catalogCount: {
    color: "#8b4a2d",
    fontWeight: "700"
  },
  catalogRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: "#f7f2ea"
  },
  catalogInfo: {
    flex: 1,
    gap: 4
  },
  catalogItemName: {
    color: "#201814",
    fontWeight: "800",
    fontSize: 15
  },
  catalogMeta: {
    alignItems: "flex-end",
    gap: 4
  },
  catalogPrice: {
    color: "#7f351d",
    fontWeight: "800"
  },
  catalogAvailability: {
    color: "#6b6259",
    fontSize: 12
  },
  simpleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "rgba(89,69,47,0.08)"
  },
  badgeTextDark: {
    fontWeight: "800"
  },
  goodText: {
    color: "#1f6b4f"
  },
  warningText: {
    color: "#9b5a24"
  },
  subsectionTitle: {
    marginTop: 8,
    fontSize: 16,
    fontWeight: "800",
    color: "#201814"
  },
  recipeCard: {
    gap: 10,
    borderRadius: 18,
    padding: 14,
    backgroundColor: "#f7f2ea"
  },
  inventoryEditorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  recipeDraftRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  profileBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 14,
    borderRadius: 20,
    backgroundColor: "#f7f2ea"
  },
  brandSwatch: {
    width: 44,
    height: 44,
    borderRadius: 14
  },
  profileCopy: {
    flex: 1
  },
  infoRow: {
    gap: 4,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "rgba(89,69,47,0.08)"
  },
  infoLabel: {
    color: "#8b4a2d",
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 1
  },
  infoValue: {
    color: "#201814",
    fontWeight: "700"
  },
  integrationCard: {
    gap: 6,
    padding: 14,
    borderRadius: 18,
    backgroundColor: "#f7f2ea"
  },
  integrationMeta: {
    color: "#8b4a2d",
    fontSize: 12,
    fontWeight: "700"
  },
  textButton: {
    paddingHorizontal: 10,
    paddingVertical: 12
  },
  textButtonText: {
    color: "#8b4a2d",
    fontWeight: "800"
  },
  emptyState: {
    padding: 14,
    borderRadius: 18,
    backgroundColor: "#f7f2ea",
    gap: 4
  }
});
