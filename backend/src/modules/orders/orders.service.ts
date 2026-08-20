import { Prisma, type Order, type OrderStatus, type Product, type Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import {
  BadRequestError,
  ForbiddenError,
  InsufficientStockError,
  NotFoundError,
} from '../../lib/errors';
import { assertTransition, shouldRestock } from './orderStatus';
import type { CreateOrderInput, ListOrdersQuery, OrderItemInput } from './orders.schema';

/** Shared response shape — every order the API returns looks like this. */
export const orderInclude = {
  items: {
    include: {
      product: { select: { id: true, sku: true, name: true, imageUrl: true, category: true } },
    },
  },
  statusHistory: { orderBy: { createdAt: 'asc' } },
  user: { select: { id: true, name: true, email: true } },
} satisfies Prisma.OrderInclude;

export type OrderWithDetails = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export interface Actor {
  id: string;
  role: Role;
}

export interface LowStockWarning {
  productId: string;
  sku: string;
  name: string;
  remainingStock: number;
}

export interface CreateOrderResult {
  order: OrderWithDetails;
  lowStockWarnings: LowStockWarning[];
}

const ORDER_NUMBER_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I/L/O/0/1

/** Human-quotable and collision-resistant: SC-260820-K4M9QX */
export function generateOrderNumber(now: Date = new Date()): string {
  const datePart = now.toISOString().slice(2, 10).replace(/-/g, '');
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += ORDER_NUMBER_ALPHABET[Math.floor(Math.random() * ORDER_NUMBER_ALPHABET.length)];
  }
  return `SC-${datePart}-${suffix}`;
}

/**
 * Collapses duplicate lines so the same product is never ordered twice within
 * one order (order_items has a unique constraint on [orderId, productId]).
 */
export function mergeOrderItems(items: OrderItemInput[]): OrderItemInput[] {
  const byKey = new Map<string, OrderItemInput>();

  for (const item of items) {
    const key = item.productId ?? `sku:${item.sku?.toUpperCase() ?? ''}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      byKey.set(key, { ...item, sku: item.sku?.toUpperCase() });
    }
  }

  return [...byKey.values()];
}

async function resolveProducts(
  tx: Prisma.TransactionClient,
  items: OrderItemInput[],
): Promise<Map<string, Product>> {
  const ids = items.map((i) => i.productId).filter((v): v is string => Boolean(v));
  const skus = items.map((i) => i.sku?.toUpperCase()).filter((v): v is string => Boolean(v));

  const products = await tx.product.findMany({
    where: { OR: [{ id: { in: ids } }, { sku: { in: skus } }] },
  });

  const lookup = new Map<string, Product>();
  for (const product of products) {
    lookup.set(product.id, product);
    lookup.set(`sku:${product.sku}`, product);
  }
  return lookup;
}

/**
 * Creates an order and deducts stock atomically.
 *
 * Stock is decremented with a conditional `updateMany` guarded by
 * `stock >= quantity`. If two orders race for the last unit, exactly one
 * update matches a row; the loser sees `count === 0` and aborts the whole
 * transaction. A read-then-write would let both succeed and oversell.
 */
export async function createOrder(
  actor: Actor,
  input: CreateOrderInput,
  channel: 'WEB' | 'AGENT' = 'WEB',
): Promise<CreateOrderResult> {
  const items = mergeOrderItems(input.items);

  const order = await prisma.$transaction(async (tx) => {
    const lookup = await resolveProducts(tx, items);

    const lines: { product: Product; quantity: number; lineTotal: Prisma.Decimal }[] = [];
    let total = new Prisma.Decimal(0);

    for (const item of items) {
      const key = item.productId ?? `sku:${item.sku?.toUpperCase() ?? ''}`;
      const product = lookup.get(key);

      if (!product) {
        throw new NotFoundError(`Product "${item.productId ?? item.sku}"`);
      }
      if (!product.isActive) {
        throw new BadRequestError(`"${product.name}" is no longer available`);
      }
      if (product.stock < item.quantity) {
        throw new InsufficientStockError(product.name, item.quantity, product.stock);
      }

      const lineTotal = product.price.mul(item.quantity);
      total = total.add(lineTotal);
      lines.push({ product, quantity: item.quantity, lineTotal });
    }

    // Guarded decrements — the actual oversell protection.
    for (const line of lines) {
      const updated = await tx.product.updateMany({
        where: { id: line.product.id, stock: { gte: line.quantity } },
        data: { stock: { decrement: line.quantity } },
      });

      if (updated.count === 0) {
        // Someone took the stock between our read and this write.
        const fresh = await tx.product.findUnique({ where: { id: line.product.id } });
        throw new InsufficientStockError(line.product.name, line.quantity, fresh?.stock ?? 0);
      }
    }

    return tx.order.create({
      data: {
        orderNumber: generateOrderNumber(),
        userId: actor.id,
        status: 'PENDING',
        channel,
        totalAmount: total,
        shippingAddress: input.shippingAddress,
        notes: input.notes,
        items: {
          create: lines.map((line) => ({
            productId: line.product.id,
            quantity: line.quantity,
            unitPrice: line.product.price,
            lineTotal: line.lineTotal,
          })),
        },
        statusHistory: {
          create: { fromStatus: null, toStatus: 'PENDING', note: `Order placed via ${channel}` },
        },
        stockMovements: {
          create: lines.map((line) => ({
            productId: line.product.id,
            delta: -line.quantity,
            reason: 'ORDER_PLACED' as const,
          })),
        },
      },
      include: orderInclude,
    });
  });

  const lowStockWarnings = await findLowStockFor(order.items.map((item) => item.productId));

  if (lowStockWarnings.length > 0) {
    logger.warn('Low stock after order', {
      orderNumber: order.orderNumber,
      products: lowStockWarnings.map((w) => w.sku),
    });
  }

  return { order, lowStockWarnings };
}

async function findLowStockFor(productIds: string[]): Promise<LowStockWarning[]> {
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, stock: { lte: env.LOW_STOCK_THRESHOLD } },
    select: { id: true, sku: true, name: true, stock: true },
  });

  return products.map((p) => ({
    productId: p.id,
    sku: p.sku,
    name: p.name,
    remainingStock: p.stock,
  }));
}

export async function listOrders(actor: Actor, query: ListOrdersQuery) {
  const where: Prisma.OrderWhereInput = {};

  // Customers are scoped to their own orders regardless of what they ask for.
  if (actor.role === 'ADMIN') {
    if (query.userId) where.userId = query.userId;
  } else {
    where.userId = actor.id;
  }

  if (query.status) where.status = query.status;

  const skip = (query.page - 1) * query.limit;

  const [data, total] = await prisma.$transaction([
    prisma.order.findMany({
      where,
      include: orderInclude,
      orderBy: { createdAt: 'desc' },
      skip,
      take: query.limit,
    }),
    prisma.order.count({ where }),
  ]);

  return {
    data,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Accepts either a UUID or a human order number such as SC-260820-K4M9QX. */
export async function getOrder(actor: Actor, idOrNumber: string): Promise<OrderWithDetails> {
  const isUuid = UUID_PATTERN.test(idOrNumber);

  const order = await prisma.order.findFirst({
    where: isUuid ? { id: idOrNumber } : { orderNumber: idOrNumber.toUpperCase() },
    include: orderInclude,
  });

  if (!order) throw new NotFoundError('Order');

  if (actor.role !== 'ADMIN' && order.userId !== actor.id) {
    // Deliberately a 404 rather than a 403 — a customer probing ids should not
    // be able to learn that someone else's order exists.
    throw new NotFoundError('Order');
  }

  return order;
}

/**
 * Moves an order to a new status, enforcing the state machine and returning
 * stock to the shelf when the move is a cancellation.
 */
export async function updateOrderStatus(
  actor: Actor,
  idOrNumber: string,
  nextStatus: OrderStatus,
  note = '',
): Promise<OrderWithDetails> {
  const current = await getOrder(actor, idOrNumber);

  // Customers may only cancel, and only their own orders.
  if (actor.role !== 'ADMIN' && nextStatus !== 'CANCELLED') {
    throw new ForbiddenError('Only an administrator can advance an order status');
  }

  assertTransition(current.status, nextStatus);

  return prisma.$transaction(async (tx) => {
    if (shouldRestock(current.status, nextStatus)) {
      for (const item of current.items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
      }

      await tx.stockMovement.createMany({
        data: current.items.map((item) => ({
          productId: item.productId,
          orderId: current.id,
          delta: item.quantity,
          reason: 'ORDER_CANCELLED' as const,
          note: `Restocked from cancelled order ${current.orderNumber}`,
        })),
      });
    }

    return tx.order.update({
      where: { id: current.id },
      data: {
        status: nextStatus,
        ...(nextStatus === 'CANCELLED' ? { cancelledAt: new Date() } : {}),
        statusHistory: {
          create: { fromStatus: current.status, toStatus: nextStatus, note },
        },
      },
      include: orderInclude,
    });
  });
}

export async function cancelOrder(
  actor: Actor,
  idOrNumber: string,
  reason = 'Cancelled by user',
): Promise<OrderWithDetails> {
  return updateOrderStatus(actor, idOrNumber, 'CANCELLED', reason);
}

export type { Order };
