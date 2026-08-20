import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ordersApi } from '../api/endpoints';
import { ApiError } from '../api/client';
import { useAsync } from '../lib/useAsync';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateTime } from '../lib/format';
import { StatusBadge, STATUS_LABELS } from '../components/ui/StatusBadge';
import { Alert, Card, LoadingBlock } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import type { OrderStatus } from '../api/types';

export function OrderDetail() {
  const { orderRef = '' } = useParams();
  const { isAdmin } = useAuth();

  const order = useAsync(() => ordersApi.get(orderRef), [orderRef]);

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function advanceTo(status: OrderStatus) {
    setWorking(true);
    setActionError(null);

    try {
      await ordersApi.updateStatus(orderRef, status);
      order.refetch();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not update the order');
    } finally {
      setWorking(false);
    }
  }

  async function cancel() {
    setWorking(true);
    setActionError(null);

    try {
      await ordersApi.cancel(orderRef);
      setConfirmCancel(false);
      order.refetch();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not cancel the order');
    } finally {
      setWorking(false);
    }
  }

  if (order.loading) return <LoadingBlock label="Loading order…" />;

  if (order.error || !order.data) {
    return (
      <div className="space-y-4">
        <Alert tone="error" title="Could not load that order" onRetry={order.refetch}>
          {order.error ?? 'Order not found.'}
        </Alert>
        <Link to="/orders" className="text-sm text-brand-600 underline underline-offset-2">
          Back to my orders
        </Link>
      </div>
    );
  }

  const { data, allowedTransitions } = order.data;
  const canCancel = allowedTransitions.includes('CANCELLED');
  // Customers only ever get the cancel action; admins drive the lifecycle.
  const adminTransitions = allowedTransitions.filter((status) => status !== 'CANCELLED');

  return (
    <div className="space-y-6">
      <div>
        <Link
          to={isAdmin ? '/admin/orders' : '/orders'}
          className="text-sm text-slate-500 underline underline-offset-2 hover:text-slate-700"
        >
          ← Back to orders
        </Link>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-xl font-bold text-slate-900">{data.orderNumber}</h1>
            <StatusBadge status={data.status} />
            {data.channel === 'AGENT' && (
              <span className="inline-flex items-center rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 ring-1 ring-inset ring-brand-200">
                Placed by the assistant
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">Placed {formatDateTime(data.createdAt)}</p>
          {isAdmin && (
            <p className="text-sm text-slate-500">
              Customer: {data.user.name} ({data.user.email})
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {isAdmin &&
            adminTransitions.map((status) => (
              <Button
                key={status}
                size="sm"
                loading={working}
                onClick={() => void advanceTo(status)}
              >
                Mark {STATUS_LABELS[status].toLowerCase()}
              </Button>
            ))}

          {canCancel && (
            <Button
              size="sm"
              variant="danger"
              disabled={working}
              onClick={() => setConfirmCancel(true)}
            >
              Cancel order
            </Button>
          )}
        </div>
      </header>

      {actionError && (
        <Alert tone="error" title="That did not work">
          {actionError}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
            Items
          </h2>

          <ul className="divide-y divide-slate-100">
            {data.items.map((item) => (
              <li key={item.id} className="flex items-center gap-4 px-5 py-4">
                <img
                  src={item.product.imageUrl}
                  alt=""
                  loading="lazy"
                  className="size-14 rounded-lg bg-slate-100 object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{item.product.name}</p>
                  <p className="font-mono text-xs text-slate-500">{item.product.sku}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {item.quantity} × {formatCurrency(item.unitPrice)}
                  </p>
                </div>
                <p className="text-sm font-semibold text-slate-900">
                  {formatCurrency(item.lineTotal)}
                </p>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between border-t border-slate-200 px-5 py-4">
            <span className="text-sm font-medium text-slate-700">Total</span>
            <span className="text-xl font-bold text-slate-900">
              {formatCurrency(data.totalAmount)}
            </span>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
              Progress
            </h2>

            <ol className="space-y-4 px-5 py-4">
              {data.statusHistory.map((event, index) => {
                const isLatest = index === data.statusHistory.length - 1;

                return (
                  <li key={event.id} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span
                        aria-hidden="true"
                        className={
                          isLatest
                            ? 'mt-1 size-2.5 rounded-full bg-brand-600 ring-4 ring-brand-100'
                            : 'mt-1 size-2.5 rounded-full bg-slate-300'
                        }
                      />
                      {index < data.statusHistory.length - 1 && (
                        <span aria-hidden="true" className="mt-1 w-px flex-1 bg-slate-200" />
                      )}
                    </div>

                    <div className="pb-1">
                      <p className="text-sm font-medium text-slate-800">
                        {STATUS_LABELS[event.toStatus]}
                      </p>
                      <p className="text-xs text-slate-500">{formatDateTime(event.createdAt)}</p>
                      {event.note && <p className="mt-0.5 text-xs text-slate-500">{event.note}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>

          {data.shippingAddress && (
            <Card>
              <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
                Shipping to
              </h2>
              <p className="whitespace-pre-wrap px-5 py-4 text-sm text-slate-700">
                {data.shippingAddress}
              </p>
            </Card>
          )}
        </div>
      </div>

      <Modal
        open={confirmCancel}
        title="Cancel this order?"
        onClose={() => setConfirmCancel(false)}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setConfirmCancel(false)}>
              Keep it
            </Button>
            <Button variant="danger" size="sm" loading={working} onClick={() => void cancel()}>
              Yes, cancel
            </Button>
          </>
        }
      >
        <p>
          Order <span className="font-mono font-semibold">{data.orderNumber}</span> will be
          cancelled and the {data.items.length} item{data.items.length === 1 ? '' : 's'} will go
          back into stock. This cannot be undone.
        </p>
      </Modal>
    </div>
  );
}
