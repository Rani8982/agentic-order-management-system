import { Link } from 'react-router-dom';
import { ordersApi } from '../api/endpoints';
import { useAsync } from '../lib/useAsync';
import { formatCurrency, formatRelative } from '../lib/format';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Alert, EmptyState, LoadingBlock } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';

export function Orders() {
  const orders = useAsync(() => ordersApi.list({ limit: 50 }), []);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">My orders</h1>
        <p className="mt-1 text-sm text-slate-600">
          Everything you have ordered, whether through the site or the assistant.
        </p>
      </header>

      {orders.loading && <LoadingBlock label="Loading your orders…" />}

      {orders.error && (
        <Alert tone="error" title="Could not load your orders" onRetry={orders.refetch}>
          {orders.error}
        </Alert>
      )}

      {orders.data?.data.length === 0 && (
        <EmptyState
          title="No orders yet"
          description="Once you place an order it will show up here with live status tracking."
          action={
            <Link to="/">
              <Button>Browse the catalog</Button>
            </Link>
          }
        />
      )}

      {orders.data && orders.data.data.length > 0 && (
        <ul className="space-y-3">
          {orders.data.data.map((order) => (
            <li key={order.id}>
              <Link
                to={`/orders/${order.orderNumber}`}
                className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-brand-300 hover:shadow-sm sm:flex-row sm:items-center"
              >
                <div className="flex -space-x-2">
                  {order.items.slice(0, 3).map((item) => (
                    <img
                      key={item.id}
                      src={item.product.imageUrl}
                      alt=""
                      loading="lazy"
                      className="size-11 rounded-lg border-2 border-white bg-slate-100 object-cover"
                    />
                  ))}
                  {order.items.length > 3 && (
                    <span className="grid size-11 place-items-center rounded-lg border-2 border-white bg-slate-100 text-xs font-medium text-slate-600">
                      +{order.items.length - 3}
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      {order.orderNumber}
                    </span>
                    <StatusBadge status={order.status} />
                    {order.channel === 'AGENT' && (
                      <span className="inline-flex items-center rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 ring-1 ring-inset ring-brand-200">
                        via assistant
                      </span>
                    )}
                  </div>

                  <p className="mt-1 truncate text-sm text-slate-600">
                    {order.items
                      .map((item) => `${item.quantity} × ${item.product.name}`)
                      .join(', ')}
                  </p>

                  <p className="mt-0.5 text-xs text-slate-400">{formatRelative(order.createdAt)}</p>
                </div>

                <p className="shrink-0 text-lg font-bold text-slate-900">
                  {formatCurrency(order.totalAmount)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
