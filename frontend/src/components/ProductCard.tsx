import { useState } from 'react';
import type { Product } from '../api/types';
import { formatCurrency } from '../lib/format';
import { useCart } from '../context/CartContext';
import { Button } from './ui/Button';
import { StockBadge } from './ui/StatusBadge';

export function ProductCard({ product }: { product: Product }) {
  const { add } = useCart();
  const [added, setAdded] = useState(false);
  const outOfStock = product.stock === 0;

  function handleAdd() {
    add(product, 1);
    setAdded(true);
    // Brief acknowledgement, then back to the normal label.
    window.setTimeout(() => setAdded(false), 1200);
  }

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition hover:shadow-md">
      <div className="aspect-square overflow-hidden bg-slate-100">
        <img
          src={product.imageUrl}
          alt={product.name}
          loading="lazy"
          className="size-full object-cover transition duration-300 group-hover:scale-105"
        />
      </div>

      <div className="flex flex-1 flex-col p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-brand-600">
          {product.category}
        </p>

        <h3 className="mt-1 line-clamp-2 text-sm font-semibold text-slate-900">{product.name}</h3>

        <p className="mt-1 line-clamp-2 text-xs text-slate-500">{product.description}</p>

        <div className="mt-3 flex items-center justify-between">
          <span className="text-lg font-bold text-slate-900">{formatCurrency(product.price)}</span>
          <StockBadge stock={product.stock} />
        </div>

        <p className="mt-1 font-mono text-[11px] text-slate-400">{product.sku}</p>

        <Button
          className="mt-4 w-full"
          size="sm"
          disabled={outOfStock}
          variant={added ? 'secondary' : 'primary'}
          onClick={handleAdd}
        >
          {outOfStock ? 'Out of stock' : added ? 'Added ✓' : 'Add to cart'}
        </Button>
      </div>
    </article>
  );
}
