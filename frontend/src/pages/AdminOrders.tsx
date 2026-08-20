import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ordersApi } from '../api/endpoints';
import { ApiError } from '../api/client';
import { useAsync } from '../lib/useAsync';
import { formatCurrency, formatRelative } from '../lib/format';
import { StatusBadge, STATUS_LABELS } from '../components/ui/StatusBadge';
import { Alert, Card, EmptyState, LoadingBlock } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Input';
import type { Order, OrderStatus } from '../api/types';

const FILTERS: (OrderStatus | 'ALL')[] = [
  'ALL',
  'PENDING',
  'CONFIRMED',
  'PACKED',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
];

/** Mirrors the server's state machine so the row can offer the next step. */
const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  PENDING: 'CONFIRMED',
  CONFIRMED: 'PACKED',
  PACKED: 'SHIPPED',
  SHIPPED: 'DELIVERED',
};

export function AdminOrders() {
  const [filter, setFilter] = useState<OrderStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const orders = useAsync(
    () => ordersApi.list({ page, limit: 25, status: filter === 'ALL' ? undefined : filter }),
    [filter, page],
  );

  async function advance(order: Order) {
    const next = NEXT_STATUS[order.status];
    if (!next) return;

    setWorking(order.id);
    setError(null);

    try {
      await ordersApi.updateStatus(order.orderNumber, next);
      orders.refetch();
    } catch (err) {
      // The server is authoritative: it may reject a transition this UI thought
      // was fine (for example if someone else already advanced the order).
      setError(err instanceof ApiError ? err.message : 'Could not update the order');
    } finally {
      setWorking(null);
    }
  }

  const pagination = orders.data?.pagination;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">All orders</h1>
        <p className="mt-1 text-sm text-slate-600">
          Move orders through the fulfilment pipeline. Only legal transitions are offered.
        </p>
      </header>

      <div className="max-w-xs">
        <Select
          label="Filter by status"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value as OrderStatus | 'ALL');
            setPage(1);
          }}
        >
          {FILTERS.map((status) => (
            <option key={status} value={status}>
              {status === 'ALL' ? 'All statuses' : STATUS_LABELS[status]}
            </option>
          ))}
        </Select>
      </div>

      {error && (
        <Alert tone="error" title="That transition was rejected">
          {error}
        </Alert>
      )}

      {orders.loading && <LoadingBlock label="Loading orders…" />}

      {orders.error && (
        <Alert tone="error" title="Could not load orders" onRetry={orders.refetch}>
          {orders.error}
        </Alert>
      )}

      {orders.data?.data.length === 0 && (
        <EmptyState
          title="No orders match that filter"
          description="Try a different status, or place an order from the catalog to see it here."
        />
      )}

      {orders.data && orders.data.data.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Items</th>
                  <th className="px-4 py-3 text-right font-medium">Total</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {orders.data.data.map((order) => {
                  const next = NEXT_STATUS[order.status];

                  return (
                    <tr key={order.id}>
                      <td className="px-4 py-3">
                        <Link
                          to={`/orders/${order.orderNumber}`}
                          className="font-mono text-xs font-semibold text-brand-600 underline underline-offset-2"
                        >
                          {order.orderNumber}
                        </Link>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {formatRelative(order.createdAt)}
                        </p>
                        {order.channel === 'AGENT' && (
                          <span className="mt-1 inline-flex rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700">
                            assistant
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <p className="text-slate-800">{order.user.name}</p>
                        <p className="text-xs text-slate-500">{order.user.email}</p>
                      </td>

                      <td className="max-w-xs px-4 py-3">
                        <p className="truncate text-slate-600">
                          {order.items
                            .map((item) => `${item.quantity} × ${item.product.name}`)
                            .join(', ')}
                        </p>
                      </td>

                      <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                        {formatCurrency(order.totalAmount)}
                      </td>

                      <td className="px-4 py-3">
                        <StatusBadge status={order.status} />
                      </td>

                      <td className="px-4 py-3 text-right">
                        {next ? (
                          <Button
                            size="sm"
                            loading={working === order.id}
                            onClick={() => void advance(order)}
                          >
                            Mark {STATUS_LABELS[next].toLowerCase()}
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">No further action</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3">
              <span className="text-sm text-slate-600">
                Page {pagination.page} of {pagination.totalPages} · {pagination.total} orders
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
