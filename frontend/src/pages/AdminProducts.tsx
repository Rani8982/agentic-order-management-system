import { useState } from 'react';
import { productsApi } from '../api/endpoints';
import { ApiError } from '../api/client';
import { useAsync } from '../lib/useAsync';
import { formatCurrency } from '../lib/format';
import { Alert, Card, LoadingBlock } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';
import { Input, Textarea } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { StockBadge } from '../components/ui/StatusBadge';
import type { Product } from '../api/types';

interface FormState {
  sku: string;
  name: string;
  category: string;
  price: string;
  stock: string;
  description: string;
  imageUrl: string;
}

const EMPTY_FORM: FormState = {
  sku: '',
  name: '',
  category: '',
  price: '',
  stock: '0',
  description: '',
  imageUrl: '',
};

export function AdminProducts() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const products = useAsync(
    (signal) =>
      productsApi.list(
        { page, limit: 20, search: search || undefined, includeInactive: true, sort: 'name_asc' },
        signal,
      ),
    [page, search],
  );

  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function openCreate() {
    setForm(EMPTY_FORM);
    setEditing(null);
    setCreating(true);
    setError(null);
    setFieldErrors({});
  }

  function openEdit(product: Product) {
    setForm({
      sku: product.sku,
      name: product.name,
      category: product.category,
      price: String(product.price),
      stock: String(product.stock),
      description: product.description,
      imageUrl: product.imageUrl,
    });
    setEditing(product);
    setCreating(false);
    setError(null);
    setFieldErrors({});
  }

  function closeModal() {
    setEditing(null);
    setCreating(false);
  }

  async function save() {
    setWorking(true);
    setError(null);
    setFieldErrors({});

    const payload = {
      sku: form.sku,
      name: form.name,
      category: form.category,
      price: Number(form.price),
      stock: Number(form.stock),
      description: form.description,
      imageUrl: form.imageUrl,
    };

    try {
      if (editing) {
        // SKU is the natural key other records point at — leave it alone.
        const { sku: _sku, ...updatable } = payload;
        await productsApi.update(editing.id, updatable);
      } else {
        await productsApi.create(payload);
      }

      closeModal();
      products.refetch();
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors.length > 0) {
        const mapped: Record<string, string> = {};
        for (const issue of err.fieldErrors) {
          mapped[issue.field.replace('body.', '')] = issue.message;
        }
        setFieldErrors(mapped);
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not save the product');
      }
    } finally {
      setWorking(false);
    }
  }

  async function deactivate(product: Product) {
    setWorking(true);
    setError(null);

    try {
      await productsApi.deactivate(product.id);
      products.refetch();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not deactivate the product');
    } finally {
      setWorking(false);
    }
  }

  const pagination = products.data?.pagination;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Products</h1>
          <p className="mt-1 text-sm text-slate-600">
            Create, edit and retire catalog items. Deactivating hides a product without touching
            past orders.
          </p>
        </div>
        <Button onClick={openCreate}>New product</Button>
      </header>

      <div className="max-w-sm">
        <Input
          label="Search"
          placeholder="Name, SKU or category"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
        />
      </div>

      {error && (
        <Alert tone="error" title="Something went wrong">
          {error}
        </Alert>
      )}

      {products.loading && <LoadingBlock label="Loading products…" />}

      {products.error && (
        <Alert tone="error" title="Could not load products" onRetry={products.refetch}>
          {products.error}
        </Alert>
      )}

      {products.data && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Product</th>
                  <th className="px-4 py-3 font-medium">SKU</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 text-right font-medium">Price</th>
                  <th className="px-4 py-3 text-right font-medium">Stock</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {products.data.data.map((product) => (
                  <tr key={product.id} className={product.isActive ? '' : 'bg-slate-50/70'}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={product.imageUrl}
                          alt=""
                          loading="lazy"
                          className="size-10 rounded-lg bg-slate-100 object-cover"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{product.name}</p>
                          {!product.isActive && (
                            <span className="text-xs text-slate-500">Deactivated</span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{product.sku}</td>
                    <td className="px-4 py-3 text-slate-600">{product.category}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                      {formatCurrency(product.price)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <span className="tabular-nums text-slate-700">{product.stock}</span>
                        <StockBadge stock={product.stock} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="secondary" onClick={() => openEdit(product)}>
                          Edit
                        </Button>
                        {product.isActive && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={working}
                            onClick={() => void deactivate(product)}
                          >
                            Deactivate
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3">
              <span className="text-sm text-slate-600">
                Page {pagination.page} of {pagination.totalPages} · {pagination.total} products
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

      <Modal
        open={creating || editing !== null}
        title={editing ? `Edit ${editing.name}` : 'New product'}
        onClose={closeModal}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={closeModal}>
              Cancel
            </Button>
            <Button size="sm" loading={working} onClick={() => void save()}>
              {editing ? 'Save changes' : 'Create product'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="SKU"
            value={form.sku}
            disabled={editing !== null}
            hint={
              editing ? 'SKUs are permanent once a product exists.' : 'Letters, numbers, hyphens.'
            }
            error={fieldErrors.sku}
            onChange={(event) => setForm({ ...form, sku: event.target.value })}
          />
          <Input
            label="Name"
            value={form.name}
            error={fieldErrors.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label="Category"
            value={form.category}
            error={fieldErrors.category}
            onChange={(event) => setForm({ ...form, category: event.target.value })}
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Price"
              type="number"
              step="0.01"
              min="0.01"
              value={form.price}
              error={fieldErrors.price}
              onChange={(event) => setForm({ ...form, price: event.target.value })}
            />
            <Input
              label="Stock"
              type="number"
              min="0"
              value={form.stock}
              error={fieldErrors.stock}
              onChange={(event) => setForm({ ...form, stock: event.target.value })}
            />
          </div>

          <Input
            label="Image URL"
            value={form.imageUrl}
            error={fieldErrors.imageUrl}
            placeholder="https://…"
            onChange={(event) => setForm({ ...form, imageUrl: event.target.value })}
          />

          <Textarea
            label="Description"
            rows={3}
            value={form.description}
            error={fieldErrors.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
          />

          {error && <Alert tone="error">{error}</Alert>}
        </div>
      </Modal>
    </div>
  );
}
