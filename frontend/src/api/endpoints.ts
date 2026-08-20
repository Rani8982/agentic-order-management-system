import { apiFetch, toQuery } from './client';
import type {
  AgentCapabilities,
  AgentReply,
  AuthResult,
  InventoryStats,
  LowStockItem,
  Order,
  OrderStatus,
  Paginated,
  Product,
  StockMovement,
  User,
} from './types';

// ── Auth ─────────────────────────────────────────────────────

export const authApi = {
  register: (body: { email: string; password: string; name: string }) =>
    apiFetch<AuthResult>('/api/auth/register', { method: 'POST', body, anonymous: true }),

  login: (body: { email: string; password: string }) =>
    apiFetch<AuthResult>('/api/auth/login', { method: 'POST', body, anonymous: true }),

  me: () => apiFetch<{ user: User }>('/api/auth/me'),
};

// ── Products ─────────────────────────────────────────────────

export interface ProductQuery {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  includeInactive?: boolean;
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'name_asc';
}

export const productsApi = {
  list: (query: ProductQuery = {}, signal?: AbortSignal) =>
    apiFetch<Paginated<Product>>(`/api/products${toQuery({ ...query })}`, { signal }),

  categories: () => apiFetch<{ data: string[] }>('/api/products/categories'),

  get: (id: string) => apiFetch<{ data: Product }>(`/api/products/${id}`),

  create: (body: Partial<Product>) =>
    apiFetch<{ data: Product }>('/api/products', { method: 'POST', body }),

  update: (id: string, body: Partial<Product>) =>
    apiFetch<{ data: Product }>(`/api/products/${id}`, { method: 'PATCH', body }),

  deactivate: (id: string) =>
    apiFetch<{ data: Product }>(`/api/products/${id}`, { method: 'DELETE' }),
};

// ── Orders ───────────────────────────────────────────────────

export interface OrderLineInput {
  productId?: string;
  sku?: string;
  quantity: number;
}

export interface LowStockWarning {
  productId: string;
  sku: string;
  name: string;
  remainingStock: number;
}

export const ordersApi = {
  list: (query: { page?: number; limit?: number; status?: OrderStatus; userId?: string } = {}) =>
    apiFetch<Paginated<Order>>(`/api/orders${toQuery({ ...query })}`),

  get: (idOrNumber: string) =>
    apiFetch<{ data: Order; allowedTransitions: OrderStatus[] }>(`/api/orders/${idOrNumber}`),

  create: (body: { items: OrderLineInput[]; shippingAddress?: string; notes?: string }) =>
    apiFetch<{ data: Order; lowStockWarnings: LowStockWarning[] }>('/api/orders', {
      method: 'POST',
      body,
    }),

  updateStatus: (idOrNumber: string, status: OrderStatus, note = '') =>
    apiFetch<{ data: Order; allowedTransitions: OrderStatus[] }>(
      `/api/orders/${idOrNumber}/status`,
      { method: 'PATCH', body: { status, note } },
    ),

  cancel: (idOrNumber: string, reason = 'Cancelled by customer') =>
    apiFetch<{ data: Order }>(`/api/orders/${idOrNumber}/cancel`, {
      method: 'POST',
      body: { reason },
    }),
};

// ── Inventory (admin only) ───────────────────────────────────

export const inventoryApi = {
  stats: () => apiFetch<{ data: InventoryStats }>('/api/inventory/stats'),

  lowStock: (threshold?: number) =>
    apiFetch<{ threshold: number; items: LowStockItem[] }>(
      `/api/inventory/low-stock${toQuery({ threshold })}`,
    ),

  restock: (productId: string, quantity: number, note = '') =>
    apiFetch<{ data: Product }>(`/api/inventory/${productId}/restock`, {
      method: 'POST',
      body: { quantity, note },
    }),

  adjust: (productId: string, delta: number, note: string) =>
    apiFetch<{ data: Product }>(`/api/inventory/${productId}/adjust`, {
      method: 'PATCH',
      body: { delta, note },
    }),

  movements: (productId: string, limit = 50) =>
    apiFetch<{ data: StockMovement[] }>(
      `/api/inventory/${productId}/movements${toQuery({ limit })}`,
    ),
};

// ── Agent ────────────────────────────────────────────────────

export interface ConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export const agentApi = {
  capabilities: () => apiFetch<AgentCapabilities>('/api/agent/capabilities'),

  chat: (body: {
    conversationId?: string;
    message?: string;
    confirm?: { toolUseId: string; approved: boolean };
  }) => apiFetch<AgentReply>('/api/agent/chat', { method: 'POST', body }),

  conversations: () => apiFetch<{ data: ConversationSummary[] }>('/api/agent/conversations'),

  deleteConversation: (id: string) =>
    apiFetch<void>(`/api/agent/conversations/${id}`, { method: 'DELETE' }),
};
