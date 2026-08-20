/**
 * Response shapes returned by the SmartCart API.
 * Money always arrives as a number — the server converts DECIMAL at the edge.
 */

export type Role = 'CUSTOMER' | 'ADMIN';

export type OrderStatus =
  'PENDING' | 'CONFIRMED' | 'PACKED' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
}

export interface AuthResult {
  user: User;
  token: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  category: string;
  price: number;
  stock: number;
  imageUrl: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  pagination: Pagination;
}

export interface OrderItem {
  id: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  product: { id: string; sku: string; name: string; imageUrl: string; category: string };
}

export interface OrderStatusEvent {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string;
  createdAt: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  userId: string;
  status: OrderStatus;
  channel: 'WEB' | 'AGENT';
  totalAmount: number;
  shippingAddress: string;
  notes: string;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  statusHistory: OrderStatusEvent[];
  user: { id: string; name: string; email: string };
}

export interface LowStockItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  stock: number;
  isOutOfStock: boolean;
}

export interface InventoryStats {
  products: { total: number; active: number; lowStock: number; outOfStock: number };
  orders: { total: number; byStatus: Partial<Record<OrderStatus, number>> };
  revenue: { grossExcludingCancelled: number; currency: string };
  inventoryValue: number;
}

export interface StockMovement {
  id: string;
  productId: string;
  orderId: string | null;
  delta: number;
  reason: 'ORDER_PLACED' | 'ORDER_CANCELLED' | 'RESTOCK' | 'MANUAL_ADJUSTMENT';
  note: string;
  createdAt: string;
}

// ── Agent ────────────────────────────────────────────────────

export interface AgentStep {
  type: 'tool_call';
  tool: string;
  input: unknown;
  output: unknown;
  isError: boolean;
  durationMs: number;
}

export interface PendingAction {
  toolUseId: string;
  tool: string;
  input: unknown;
  summary: string;
}

export interface AgentReply {
  conversationId: string;
  status: 'complete' | 'confirmation_required' | 'max_steps_reached';
  message: string;
  steps: AgentStep[];
  pendingAction?: PendingAction;
  provider: string;
  degraded?: boolean;
}

export interface AgentCapabilities {
  provider: string;
  tools: { name: string; description: string; requiresConfirmation: boolean }[];
}
