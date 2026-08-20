import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { ordersApi, type LowStockWarning } from '../api/endpoints';
import { ApiError } from '../api/client';
import { formatCurrency } from '../lib/format';
import { Button } from './ui/Button';
import { Textarea } from './ui/Input';
import { Alert } from './ui/Feedback';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function CartDrawer({ open, onClose }: CartDrawerProps) {
  const { lines, subtotal, setQuantity, remove, clear } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [address, setAddress] = useState('');
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<LowStockWarning[]>([]);

  async function placeOrder() {
    setPlacing(true);
    setError(null);
    setWarnings([]);

    try {
      const result = await ordersApi.create({
        items: lines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
        shippingAddress: address,
      });

      clear();
      setAddress('');

      if (result.lowStockWarnings.length > 0) {
        setWarnings(result.lowStockWarnings);
      }

      onClose();
      navigate(`/orders/${result.data.orderNumber}`);
    } catch (err) {
      // Stock can vanish between browsing and checkout, so this is expected.
      setError(err instanceof ApiError ? err.message : 'Could not place the order');
    } finally {
      setPlacing(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-label="Shopping cart">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden="true" />

      <aside className="relative flex h-full w-full max-w-md flex-col bg-white shadow-xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Your cart</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="size-5">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>
        </header>

        <div className="scrollbar-slim flex-1 overflow-y-auto px-5 py-4">
          {lines.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">
              Your cart is empty. Add something from the catalog — or ask the assistant to do it for
              you.
            </p>
          ) : (
            <ul className="space-y-4">
              {lines.map((line) => (
                <li key={line.productId} className="flex gap-3">
                  <img
                    src={line.imageUrl}
                    alt=""
                    className="size-16 shrink-0 rounded-lg bg-slate-100 object-cover"
                    loading="lazy"
                  />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">{line.name}</p>
                    <p className="text-xs text-slate-500">{line.sku}</p>

                    <div className="mt-2 flex items-center gap-2">
                      <label className="sr-only" htmlFor={`qty-${line.productId}`}>
                        Quantity for {line.name}
                      </label>
                      <input
                        id={`qty-${line.productId}`}
                        type="number"
                        min={1}
                        max={line.availableStock}
                        value={line.quantity}
                        onChange={(event) =>
                          setQuantity(line.productId, Number(event.target.value))
                        }
                        className="w-16 rounded-md border border-slate-300 px-2 py-1 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => remove(line.productId)}
                        className="text-xs text-slate-500 underline underline-offset-2 hover:text-red-600"
                      >
                        Remove
                      </button>
                    </div>
                  </div>

                  <p className="shrink-0 text-sm font-semibold text-slate-800">
                    {formatCurrency(line.price * line.quantity)}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {error && (
            <div className="mt-4">
              <Alert tone="error" title="Could not place the order">
                {error}
              </Alert>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="mt-4">
              <Alert tone="warning" title="Running low">
                {warnings.map((w) => `${w.name} (${w.remainingStock} left)`).join(', ')}
              </Alert>
            </div>
          )}
        </div>

        {lines.length > 0 && (
          <footer className="space-y-3 border-t border-slate-200 px-5 py-4">
            <Textarea
              label="Shipping address"
              rows={2}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="42 Maple Street, Springfield, IL 62704"
            />

            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Subtotal</span>
              <span className="text-lg font-semibold text-slate-900">
                {formatCurrency(subtotal)}
              </span>
            </div>

            {user ? (
              <Button className="w-full" loading={placing} onClick={() => void placeOrder()}>
                Place order
              </Button>
            ) : (
              <Button
                className="w-full"
                onClick={() => {
                  onClose();
                  navigate('/login');
                }}
              >
                Sign in to check out
              </Button>
            )}

            <button
              type="button"
              onClick={clear}
              className="w-full text-center text-xs text-slate-500 underline underline-offset-2"
            >
              Clear cart
            </button>
          </footer>
        )}
      </aside>
    </div>
  );
}
