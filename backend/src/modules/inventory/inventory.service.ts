import { Prisma, type Product, type StockMovement } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { BadRequestError, NotFoundError } from '../../lib/errors';

export interface LowStockItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  stock: number;
  isOutOfStock: boolean;
}

/** Products at or below the alert threshold, most urgent first. */
export async function getLowStock(threshold?: number): Promise<{
  threshold: number;
  items: LowStockItem[];
}> {
  const limit = threshold ?? env.LOW_STOCK_THRESHOLD;

  const products = await prisma.product.findMany({
    where: { isActive: true, stock: { lte: limit } },
    orderBy: [{ stock: 'asc' }, { name: 'asc' }],
    select: { id: true, sku: true, name: true, category: true, stock: true },
  });

  return {
    threshold: limit,
    items: products.map((p) => ({ ...p, isOutOfStock: p.stock === 0 })),
  };
}

async function requireProduct(productId: string): Promise<Product> {
  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) throw new NotFoundError('Product');
  return product;
}

/** Adds stock and records why, in one transaction. */
export async function restock(productId: string, quantity: number, note: string): Promise<Product> {
  await requireProduct(productId);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id: productId },
      data: { stock: { increment: quantity } },
    });

    await tx.stockMovement.create({
      data: { productId, delta: quantity, reason: 'RESTOCK', note },
    });

    return updated;
  });
}

/**
 * Signed correction for counts that drifted (damage, shrinkage, recounts).
 * Guarded so an adjustment can never drive stock negative.
 */
export async function adjustStock(
  productId: string,
  delta: number,
  note: string,
): Promise<Product> {
  const product = await requireProduct(productId);

  if (product.stock + delta < 0) {
    throw new BadRequestError(
      `Adjustment of ${delta} would leave "${product.name}" at ${product.stock + delta}; stock cannot go negative`,
    );
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id: productId },
      data: { stock: { increment: delta } },
    });

    await tx.stockMovement.create({
      data: { productId, delta, reason: 'MANUAL_ADJUSTMENT', note },
    });

    return updated;
  });
}

/** The audit trail behind a product's current stock number. */
export async function getMovements(productId: string, limit: number): Promise<StockMovement[]> {
  await requireProduct(productId);

  return prisma.stockMovement.findMany({
    where: { productId },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
}

export interface InventoryStats {
  products: { total: number; active: number; lowStock: number; outOfStock: number };
  orders: { total: number; byStatus: Record<string, number> };
  revenue: { grossExcludingCancelled: number; currency: string };
  inventoryValue: number;
}

/** Powers the admin dashboard's summary cards. */
export async function getStats(): Promise<InventoryStats> {
  const [total, active, lowStock, outOfStock, orderTotal, revenue, products] =
    await prisma.$transaction([
      prisma.product.count(),
      prisma.product.count({ where: { isActive: true } }),
      prisma.product.count({
        where: { isActive: true, stock: { lte: env.LOW_STOCK_THRESHOLD, gt: 0 } },
      }),
      prisma.product.count({ where: { isActive: true, stock: 0 } }),
      prisma.order.count(),
      prisma.order.aggregate({
        where: { status: { not: 'CANCELLED' } },
        _sum: { totalAmount: true },
      }),
      prisma.product.findMany({ where: { isActive: true }, select: { price: true, stock: true } }),
    ]);

  // Kept outside the $transaction tuple above: Prisma's groupBy generics do
  // not survive being nested in a transaction array and degrade to `unknown`.
  const statusGroups = await prisma.order.groupBy({
    by: ['status'],
    _count: { _all: true },
    orderBy: { status: 'asc' },
  });

  const byStatus: Record<string, number> = {};
  for (const group of statusGroups) {
    byStatus[group.status] = group._count._all;
  }

  const inventoryValue = products.reduce(
    (sum, p) => sum.add(p.price.mul(p.stock)),
    new Prisma.Decimal(0),
  );

  return {
    products: { total, active, lowStock, outOfStock },
    orders: { total: orderTotal, byStatus },
    revenue: {
      grossExcludingCancelled: (revenue._sum.totalAmount ?? new Prisma.Decimal(0)).toNumber(),
      currency: 'USD',
    },
    inventoryValue: inventoryValue.toNumber(),
  };
}
