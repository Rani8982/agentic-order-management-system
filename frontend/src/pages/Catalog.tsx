import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { productsApi, type ProductQuery } from '../api/endpoints';
import { useAsync } from '../lib/useAsync';
import { ProductCard } from '../components/ProductCard';
import { Input, Select } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Alert, EmptyState, LoadingBlock } from '../components/ui/Feedback';

const SORT_OPTIONS: { value: NonNullable<ProductQuery['sort']>; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'name_asc', label: 'Name: A–Z' },
];

export function Catalog() {
  // The URL is the source of truth, so a filtered view can be shared or reloaded.
  const [params, setParams] = useSearchParams();

  const search = params.get('search') ?? '';
  const category = params.get('category') ?? '';
  const sort = (params.get('sort') as ProductQuery['sort']) ?? 'newest';
  const inStock = params.get('inStock') === 'true';
  const page = Number(params.get('page') ?? '1');

  const [searchDraft, setSearchDraft] = useState(search);

  // Debounce typing so every keystroke is not a request.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchDraft === search) return;

      setParams((current) => {
        const next = new URLSearchParams(current);
        if (searchDraft) next.set('search', searchDraft);
        else next.delete('search');
        next.delete('page');
        return next;
      });
    }, 300);

    return () => window.clearTimeout(timer);
  }, [searchDraft, search, setParams]);

  const query = useMemo<ProductQuery>(
    () => ({
      page,
      limit: 12,
      search: search || undefined,
      category: category || undefined,
      sort,
      inStock: inStock || undefined,
    }),
    [page, search, category, sort, inStock],
  );

  const products = useAsync(
    (signal) => productsApi.list(query, signal),
    [page, search, category, sort, inStock],
  );

  const categories = useAsync(() => productsApi.categories(), []);

  function update(key: string, value: string | null) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    });
  }

  const hasFilters = Boolean(search || category || inStock || sort !== 'newest');
  const pagination = products.data?.pagination;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Catalog</h1>
        <p className="mt-1 text-sm text-slate-600">
          Everyday essentials. Add to your cart, or ask the assistant to order for you.
        </p>
      </header>

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          label="Search"
          placeholder="Shampoo, coffee, SKU…"
          value={searchDraft}
          onChange={(event) => setSearchDraft(event.target.value)}
        />

        <Select
          label="Category"
          value={category}
          onChange={(event) => update('category', event.target.value || null)}
        >
          <option value="">All categories</option>
          {categories.data?.data.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>

        <Select
          label="Sort by"
          value={sort}
          onChange={(event) => update('sort', event.target.value)}
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>

        <div className="flex items-end justify-between gap-2">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={inStock}
              onChange={(event) => update('inStock', event.target.checked ? 'true' : null)}
              className="size-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            In stock only
          </label>

          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchDraft('');
                setParams(new URLSearchParams());
              }}
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {products.loading && <LoadingBlock label="Loading products…" />}

      {products.error && (
        <Alert tone="error" title="Could not load the catalog" onRetry={products.refetch}>
          {products.error}
        </Alert>
      )}

      {products.data && products.data.data.length === 0 && (
        <EmptyState
          title="No products match those filters"
          description="Try a broader search term, or clear the filters to see everything."
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setSearchDraft('');
                setParams(new URLSearchParams());
              }}
            >
              Clear filters
            </Button>
          }
        />
      )}

      {products.data && products.data.data.length > 0 && (
        <>
          <p className="text-sm text-slate-600">
            {pagination?.total} product{pagination?.total === 1 ? '' : 's'}
            {search && ` matching “${search}”`}
          </p>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {products.data.data.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <nav className="flex items-center justify-center gap-3 pt-4" aria-label="Pagination">
              <Button
                variant="secondary"
                size="sm"
                disabled={pagination.page <= 1}
                onClick={() => update('page', String(pagination.page - 1))}
              >
                Previous
              </Button>
              <span className="text-sm text-slate-600">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => update('page', String(pagination.page + 1))}
              >
                Next
              </Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
