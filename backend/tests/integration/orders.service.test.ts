import { Prisma } from '@prisma/client';
import {
  cancelOrder,
  createOrder,
  generateOrderNumber,
  getOrder,
  listOrders,
  mergeOrderItems,
  updateOrderStatus,
} from '../../src/modules/orders/orders.service';
import {
  ForbiddenError,
  InsufficientStockError,
  InvalidStatusTransitionError,
  NotFoundError,
} from '../../src/lib/errors';
import { prisma } from '../../src/lib/prisma';
import { createProduct, createUser, resetDatabase, stockOf } from '../helpers/db';

describe('order service', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('generateOrderNumber', () => {
    it('produces a readable, prefixed order number', () => {
      expect(generateOrderNumber(new Date('2026-08-20T10:00:00Z'))).toMatch(
        /^SC-260820-[A-Z2-9]{6}$/,
      );
    });

    it('avoids visually ambiguous characters', () => {
      for (let i = 0; i < 50; i += 1) {
        expect(generateOrderNumber().split('-')[2]).not.toMatch(/[ILO01]/);
      }
    });
  });

  describe('mergeOrderItems', () => {
    it('collapses repeated SKUs into one line', () => {
      const merged = mergeOrderItems([
        { sku: 'abc', quantity: 2 },
        { sku: 'ABC', quantity: 3 },
      ]);

      expect(merged).toHaveLength(1);
      expect(merged[0]?.quantity).toBe(5);
    });

    it('keeps distinct products separate', () => {
      expect(
        mergeOrderItems([
          { sku: 'A', quantity: 1 },
          { sku: 'B', quantity: 1 },
        ]),
      ).toHaveLength(2);
    });
  });

  describe('createOrder', () => {
    it('deducts stock, totals the lines and opens the audit trail', async () => {
      const user = await createUser();
      const product = await createProduct({ price: 12.5, stock: 10 });

      const { order } = await createOrder(
        { id: user.id, role: user.role },
        { items: [{ sku: product.sku, quantity: 2 }], shippingAddress: '1 Test Way', notes: '' },
      );

      expect(order.status).toBe('PENDING');
      expect(order.totalAmount.toNumber()).toBe(25);
      expect(await stockOf(product.id)).toBe(8);

      // Line prices are snapshots, not live lookups.
      expect(order.items[0]?.unitPrice.toNumber()).toBe(12.5);
      expect(order.items[0]?.lineTotal.toNumber()).toBe(25);

      expect(order.statusHistory).toHaveLength(1);
      expect(order.statusHistory[0]?.toStatus).toBe('PENDING');

      const movements = await prisma.stockMovement.findMany({ where: { orderId: order.id } });
      expect(movements).toHaveLength(1);
      expect(movements[0]?.delta).toBe(-2);
      expect(movements[0]?.reason).toBe('ORDER_PLACED');
    });

    it('totals mixed lines without floating-point drift', async () => {
      const user = await createUser();
      const a = await createProduct({ price: 0.1, stock: 100 });
      const b = await createProduct({ price: 0.2, stock: 100 });

      const { order } = await createOrder(
        { id: user.id, role: user.role },
        {
          items: [
            { sku: a.sku, quantity: 3 },
            { sku: b.sku, quantity: 3 },
          ],
          shippingAddress: '',
          notes: '',
        },
      );

      // 0.1*3 + 0.2*3 — in float arithmetic this lands on 0.8999999999999999.
      expect(order.totalAmount.equals(new Prisma.Decimal('0.90'))).toBe(true);
    });

    it('accepts a product id as well as a SKU', async () => {
      const user = await createUser();
      const product = await createProduct({ stock: 5 });

      const { order } = await createOrder(
        { id: user.id, role: user.role },
        { items: [{ productId: product.id, quantity: 1 }], shippingAddress: '', notes: '' },
      );

      expect(order.items).toHaveLength(1);
    });

    it('refuses to oversell and leaves stock untouched', async () => {
      const user = await createUser();
      const product = await createProduct({ stock: 3 });

      await expect(
        createOrder(
          { id: user.id, role: user.role },
          { items: [{ sku: product.sku, quantity: 5 }], shippingAddress: '', notes: '' },
        ),
      ).rejects.toThrow(InsufficientStockError);

      expect(await stockOf(product.id)).toBe(3);
      expect(await prisma.order.count()).toBe(0);
    });

    it('rolls the whole order back when any single line fails', async () => {
      const user = await createUser();
      const ok = await createProduct({ stock: 10 });
      const short = await createProduct({ stock: 1 });

      await expect(
        createOrder(
          { id: user.id, role: user.role },
          {
            items: [
              { sku: ok.sku, quantity: 2 },
              { sku: short.sku, quantity: 5 },
            ],
            shippingAddress: '',
            notes: '',
          },
        ),
      ).rejects.toThrow(InsufficientStockError);

      // The first line must not have been silently deducted.
      expect(await stockOf(ok.id)).toBe(10);
      expect(await prisma.order.count()).toBe(0);
    });

    it('rejects an unknown product', async () => {
      const user = await createUser();

      await expect(
        createOrder(
          { id: user.id, role: user.role },
          { items: [{ sku: 'NOPE-123', quantity: 1 }], shippingAddress: '', notes: '' },
        ),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects a deactivated product', async () => {
      const user = await createUser();
      const product = await createProduct({ stock: 5 });
      await prisma.product.update({ where: { id: product.id }, data: { isActive: false } });

      await expect(
        createOrder(
          { id: user.id, role: user.role },
          { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
        ),
      ).rejects.toThrow(/no longer available/);
    });

    it('does not oversell when two orders race for the last unit', async () => {
      const [a, b] = await Promise.all([createUser(), createUser()]);
      const product = await createProduct({ stock: 1 });

      const attempt = (userId: string) =>
        createOrder(
          { id: userId, role: 'CUSTOMER' },
          { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
        );

      const results = await Promise.allSettled([attempt(a.id), attempt(b.id)]);
      const fulfilled = results.filter((r) => r.status === 'fulfilled');

      expect(fulfilled).toHaveLength(1);
      expect(await stockOf(product.id)).toBe(0);
      expect(await prisma.order.count()).toBe(1);
    });
  });

  describe('status transitions', () => {
    async function placedOrder() {
      const customer = await createUser();
      const admin = await createUser({ role: 'ADMIN' });
      const product = await createProduct({ stock: 10, price: 5 });

      const { order } = await createOrder(
        { id: customer.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 3 }], shippingAddress: '', notes: '' },
      );

      return { customer, admin, product, order };
    }

    it('lets an admin walk the happy path and logs each step', async () => {
      const { admin, order } = await placedOrder();
      const actor = { id: admin.id, role: 'ADMIN' as const };

      await updateOrderStatus(actor, order.id, 'CONFIRMED', 'payment cleared');
      await updateOrderStatus(actor, order.id, 'PACKED');
      const shipped = await updateOrderStatus(actor, order.id, 'SHIPPED');

      expect(shipped.status).toBe('SHIPPED');
      expect(shipped.statusHistory).toHaveLength(4);
      expect(shipped.statusHistory[1]?.note).toBe('payment cleared');
    });

    it('blocks an illegal jump', async () => {
      const { admin, order } = await placedOrder();

      await expect(
        updateOrderStatus({ id: admin.id, role: 'ADMIN' }, order.id, 'DELIVERED'),
      ).rejects.toThrow(InvalidStatusTransitionError);
    });

    it('stops a customer advancing their own order', async () => {
      const { customer, order } = await placedOrder();

      await expect(
        updateOrderStatus({ id: customer.id, role: 'CUSTOMER' }, order.id, 'CONFIRMED'),
      ).rejects.toThrow(ForbiddenError);
    });

    it('returns stock to the shelf on cancellation', async () => {
      const { customer, product, order } = await placedOrder();
      expect(await stockOf(product.id)).toBe(7);

      const cancelled = await cancelOrder({ id: customer.id, role: 'CUSTOMER' }, order.orderNumber);

      expect(cancelled.status).toBe('CANCELLED');
      expect(cancelled.cancelledAt).not.toBeNull();
      expect(await stockOf(product.id)).toBe(10);

      const restock = await prisma.stockMovement.findFirst({
        where: { orderId: order.id, reason: 'ORDER_CANCELLED' },
      });
      expect(restock?.delta).toBe(3);
    });

    it('refuses to cancel a shipped order', async () => {
      const { admin, customer, order } = await placedOrder();
      const adminActor = { id: admin.id, role: 'ADMIN' as const };

      await updateOrderStatus(adminActor, order.id, 'CONFIRMED');
      await updateOrderStatus(adminActor, order.id, 'PACKED');
      await updateOrderStatus(adminActor, order.id, 'SHIPPED');

      await expect(cancelOrder({ id: customer.id, role: 'CUSTOMER' }, order.id)).rejects.toThrow(
        InvalidStatusTransitionError,
      );
    });

    it('does not restock twice when cancelled again', async () => {
      const { customer, product, order } = await placedOrder();
      const actor = { id: customer.id, role: 'CUSTOMER' as const };

      await cancelOrder(actor, order.id);
      await expect(cancelOrder(actor, order.id)).rejects.toThrow(InvalidStatusTransitionError);

      expect(await stockOf(product.id)).toBe(10);
    });
  });

  describe('access scoping', () => {
    it("hides another customer's order behind a 404", async () => {
      const customer = await createUser();
      const product = await createProduct({ stock: 5 });
      const { order } = await createOrder(
        { id: customer.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
      );

      const stranger = await createUser();

      await expect(getOrder({ id: stranger.id, role: 'CUSTOMER' }, order.id)).rejects.toThrow(
        NotFoundError,
      );
      await expect(getOrder({ id: customer.id, role: 'CUSTOMER' }, order.id)).resolves.toBeTruthy();
    });

    it('lets an admin read any order', async () => {
      const customer = await createUser();
      const admin = await createUser({ role: 'ADMIN' });
      const product = await createProduct({ stock: 5 });

      const { order } = await createOrder(
        { id: customer.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
      );

      await expect(
        getOrder({ id: admin.id, role: 'ADMIN' }, order.orderNumber),
      ).resolves.toBeTruthy();
    });

    it('scopes list results to the calling customer', async () => {
      const a = await createUser();
      const b = await createUser();
      const product = await createProduct({ stock: 50 });

      await createOrder(
        { id: a.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
      );
      await createOrder(
        { id: b.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
      );

      const mine = await listOrders({ id: a.id, role: 'CUSTOMER' }, { page: 1, limit: 20 });
      expect(mine.pagination.total).toBe(1);

      const all = await listOrders({ id: a.id, role: 'ADMIN' }, { page: 1, limit: 20 });
      expect(all.pagination.total).toBe(2);
    });
  });

  describe('low stock warnings', () => {
    it('flags a product that drops to the threshold', async () => {
      const user = await createUser();
      const product = await createProduct({ stock: 11 });

      const { lowStockWarnings } = await createOrder(
        { id: user.id, role: user.role },
        { items: [{ sku: product.sku, quantity: 2 }], shippingAddress: '', notes: '' },
      );

      expect(lowStockWarnings).toHaveLength(1);
      expect(lowStockWarnings[0]?.remainingStock).toBe(9);
    });

    it('stays quiet when stock is comfortable', async () => {
      const user = await createUser();
      const product = await createProduct({ stock: 100 });

      const { lowStockWarnings } = await createOrder(
        { id: user.id, role: user.role },
        { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
      );

      expect(lowStockWarnings).toHaveLength(0);
    });
  });
});
