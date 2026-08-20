import { useState } from 'react';
import { Link } from 'react-router-dom';
import { inventoryApi } from '../api/endpoints';
import { ApiError } from '../api/client';
import { useAsync } from '../lib/useAsync';
import { formatCurrency } from '../lib/format';
import { Alert, Card, LoadingBlock } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { Input } from '../components/ui/Input';
import type { OrderStatus } from '../api/types';

const STATUS_ORDER: OrderStatus[] = [
  'PENDING',
  'CONFIRMED',
  'PACKED',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
];

function StatTile({
  label,
  value,
  tone = 'default',
  hint,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'warning' | 'danger';
  hint?: string;
}) {
  const valueTone =
    tone === 'danger' ? 'text-red-600' : tone === 'warning' ? 'text-amber-600' : 'text-slate-900';

  return (
    <Card className="p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-2 text-3xl font-bold tabular-nums ${valueTone}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  );
}

export function AdminDashboard() {
  const stats = useAsync(() => inventoryApi.stats(), []);
  const lowStock = useAsync(() => inventoryApi.lowStock(), []);

  const [restockTarget, setRestockTarget] = useState<{ id: string; name: string } | null>(null);
  const [quantity, setQuantity] = useState('20');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function restock() {
    if (!restockTarget) return;

    setWorking(true);
    setError(null);

    try {
      await inventoryApi.restock(restockTarget.id, Number(quantity), 'Restocked from dashboard');
      setRestockTarget(null);
      setQuantity('20');
      lowStock.refetch();
      stats.refetch();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not restock');
    } finally {
      setWorking(false);
    }
  }

  if (stats.loading) return <LoadingBlock label="Loading dashboard…" />;

  if (stats.error || !stats.data) {
    return (
      <Alert tone="error" title="Could not load the dashboard" onRetry={stats.refetch}>
        {stats.error ?? 'No data returned.'}
      </Alert>
    );
  }

  const { data } = stats.data;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Dashboard</h1>
        <p className="mt-1 text-sm text-slate-600">Store health at a glance.</p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Revenue"
          value={formatCurrency(data.revenue.grossExcludingCancelled)}
          hint="Excludes cancelled orders"
        />
        <StatTile label="Orders" value={String(data.orders.total)} hint="All time" />
        <StatTile
          label="Low stock"
          value={String(data.products.lowStock)}
          tone={data.products.lowStock > 0 ? 'warning' : 'default'}
          hint="At or below threshold"
        />
        <StatTile
          label="Out of stock"
          value={String(data.products.outOfStock)}
          tone={data.products.outOfStock > 0 ? 'danger' : 'default'}
          hint={`${data.products.active} active products`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
            Orders by status
          </h2>

          <ul className="divide-y divide-slate-100">
            {STATUS_ORDER.map((status) => {
              const count = data.orders.byStatus[status] ?? 0;
              const share = data.orders.total > 0 ? (count / data.orders.total) * 100 : 0;

              return (
                <li key={status} className="flex items-center gap-3 px-5 py-2.5">
                  <span className="w-24 text-sm text-slate-600">{status}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-brand-500"
                      style={{ width: `${share}%` }}
                    />
                  </div>
                  <span className="w-8 text-right text-sm font-medium tabular-nums text-slate-900">
                    {count}
                  </span>
                </li>
              );
            })}
          </ul>

          <div className="border-t border-slate-200 px-5 py-3">
            <Link
              to="/admin/orders"
              className="text-sm font-medium text-brand-600 underline underline-offset-2"
            >
              Manage all orders →
            </Link>
          </div>
        </Card>

        <Card>
          <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
            Needs restocking
            {lowStock.data && (
              <span className="ml-2 font-normal text-slate-500">
                (≤ {lowStock.data.threshold} units)
              </span>
            )}
          </h2>

          {lowStock.loading && <LoadingBlock label="Checking stock…" />}

          {lowStock.data?.items.length === 0 && (
            <p className="px-5 py-8 text-center text-sm text-slate-500">
              Everything is comfortably stocked.
            </p>
          )}

          {lowStock.data && lowStock.data.items.length > 0 && (
            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {lowStock.data.items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">{item.name}</p>
                    <p className="font-mono text-xs text-slate-500">{item.sku}</p>
                  </div>

                  <span
                    className={
                      item.isOutOfStock
                        ? 'rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700'
                        : 'rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800'
                    }
                  >
                    {item.stock} left
                  </span>

                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setRestockTarget({ id: item.id, name: item.name })}
                  >
                    Restock
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="p-5">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Inventory value at retail
        </p>
        <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
          {formatCurrency(data.inventoryValue)}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Sum of price × stock across {data.products.active} active products.
        </p>
      </Card>

      <Modal
        open={restockTarget !== null}
        title={`Restock ${restockTarget?.name ?? ''}`}
        onClose={() => setRestockTarget(null)}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setRestockTarget(null)}>
              Cancel
            </Button>
            <Button size="sm" loading={working} onClick={() => void restock()}>
              Add stock
            </Button>
          </>
        }
      >
        <Input
          label="Units to add"
          type="number"
          min={1}
          max={10000}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
        />
        {error && (
          <div className="mt-3">
            <Alert tone="error">{error}</Alert>
          </div>
        )}
      </Modal>
    </div>
  );
}
