export type Session = {
  token: string;
  user: {
    id: number;
    firstName: string;
    lastName: string;
    email: string;
    role: string;
  };
  tenant: {
    id: number;
    name: string;
    slug: string;
    currency: string;
    timezone: string;
    logoUrl?: string | null;
    brandColor?: string | null;
  };
};

export type DashboardSummary = {
  openOrders: number;
  readyOrders: number;
  lowStockItems: number;
  todaySales: number | null;
  activeTables: number;
  menuItems: number;
};

export type TableRecord = {
  id: number;
  label: string;
  capacity: number;
  isActive: boolean;
};

export type MenuCategory = {
  id: number;
  name: string;
  items: Array<{
    id: number;
    name: string;
    description: string | null;
    photoUrl?: string | null;
    price: number;
    isAvailable?: boolean;
  }>;
};

export type OrderRecord = {
  id: number;
  orderNumber: string;
  type: "DINE_IN" | "TAKEAWAY";
  status: string;
  inventoryDeducted?: boolean;
  table: { id: number; label: string } | null;
  tableId?: number | null;
  customerName: string | null;
  customerPhone?: string | null;
  deliveryAgentId?: number | null;
  deliveryAgent?: DeliveryAgent | null;
  dispatchSmsRequested?: boolean;
  dispatchSmsSentAt?: string | null;
  deliveryLocation?: string | null;
  deliveryAddress?: string | null;
  payments?: Array<{
    id: number;
    method: "CASH" | "MPESA";
    amount: number;
    status: string;
    reference: string | null;
    paidAt: string;
  }>;
  items: Array<{
    id: number;
    quantity: number;
    status: string;
    lineTotal: number;
    menuItem: {
      id: number;
      name: string;
    };
  }>;
  totals: {
    subtotal: number;
    itemCount?: number;
  };
};

export type DeliveryAgent = {
  id: number;
  firstName: string;
  lastName: string;
  phone: string;
  notes: string | null;
  isActive: boolean;
};

export type InventoryItem = {
  id: number;
  name: string;
  unit: string;
  quantity: number;
  reorderLevel: number;
  lowStock: boolean;
};

export type RecipeDefinition = {
  id: number;
  menuItem: {
    id: number;
    name: string;
  };
  items: Array<{
    id: number;
    quantity: number;
    stockItem: {
      id: number;
      name: string;
      unit: string;
    };
  }>;
};

export type Report = {
  date: string;
  salesTotal: number;
  paymentCount: number;
  ordersCount: number;
  itemsSold: number;
  lowStockItems: Array<{
    id: number;
    name: string;
    quantity: number;
    reorderLevel: number;
    unit: string;
  }>;
};

export type SmsMessage = {
  id: number;
  recipient: string;
  message: string;
  status: string;
  createdAt: string;
};

export type MpesaTransaction = {
  id: number;
  checkoutRequestId: string;
  phoneNumber: string;
  amount: number;
  reference: string | null;
  status: string;
  createdAt: string;
};

export type StaffMember = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  isActive: boolean;
};

export type TenantProfile = {
  id: number;
  name: string;
  slug: string;
  address: string | null;
  phone: string | null;
  contactEmail: string | null;
  logoUrl?: string | null;
  brandColor?: string | null;
};

export type SyncQueueItem =
  | {
      id: string;
      type: "CREATE_ORDER";
      payload: {
        type: "DINE_IN" | "TAKEAWAY";
        tableId?: number | null;
        customerName?: string | null;
      customerPhone?: string | null;
      deliveryLocation?: string | null;
      deliveryAddress?: string | null;
      deliveryAgentId?: number | null;
      dispatchSmsRequested?: boolean;
      items: Array<{ menuItemId: number; quantity: number }>;
    };
      createdAt: string;
    }
  | {
      id: string;
      type: "UPDATE_ORDER_STATUS";
      payload: {
        orderId: number;
        status: string;
      };
      createdAt: string;
    }
  | {
      id: string;
      type: "RECORD_PAYMENT";
      payload: {
        orderId: number;
        method: "CASH" | "MPESA";
        amount: number;
      };
      createdAt: string;
    };

export type OfflineSnapshot = {
  dashboard: DashboardSummary | null;
  menu: MenuCategory[];
  tables: TableRecord[];
  orders: OrderRecord[];
  deliveryAgents: DeliveryAgent[];
  lastSyncedAt: string | null;
};

export type MobileSyncState = {
  isOnline: boolean;
  isSyncing: boolean;
  queueCount: number;
  lastSyncedAt: string | null;
  statusText: string;
};
