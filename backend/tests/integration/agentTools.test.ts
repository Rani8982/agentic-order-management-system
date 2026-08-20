import { prisma } from '../../src/lib/prisma';
import { searchProducts } from '../../src/agent/tools/searchProducts';
import { checkStock } from '../../src/agent/tools/checkStock';
import { placeOrder } from '../../src/agent/tools/placeOrder';
import { getOrderStatus } from '../../src/agent/tools/getOrderStatus';
import { cancelOrder } from '../../src/agent/tools/cancelOrder';
import { recommendProducts } from '../../src/agent/tools/recommendProducts';
import { createOrder } from '../../src/modules/orders/orders.service';
import type { AgentContext } from '../../src/agent/types';
import { createProduct, createUser, resetDatabase, stockOf } from '../helpers/db';

/** Tools receive a context, never a raw request — they cannot widen their scope. */
function contextFor(userId: string): AgentContext {
  return { userId, role: 'CUSTOMER', conversationId: 'test-conversation' };
}

describe('agent tools', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('search_products', () => {
    it('finds a product by name and returns quotable fields', async () => {
      const user = await createUser();
      await createProduct({ name: 'Citrus Shampoo', sku: 'PC-SH-1', price: 6.49, stock: 12 });
      await createProduct({ name: 'Dish Soap', sku: 'HH-DS-1' });

      const result = (await searchProducts.execute(
        { query: 'shampoo', inStockOnly: true, limit: 5 },
        contextFor(user.id),
      )) as { count: number; products: { sku: string; price: number; stock: number }[] };

      expect(result.count).toBe(1);
      expect(result.products[0]).toMatchObject({ sku: 'PC-SH-1', price: 6.49, stock: 12 });
    });

    it('hides out-of-stock products when asked to', async () => {
      const user = await createUser();
      await createProduct({ name: 'Sold Out Widget', stock: 0 });

      const inStock = (await searchProducts.execute(
        { query: 'widget', inStockOnly: true, limit: 5 },
        contextFor(user.id),
      )) as { count: number };
      expect(inStock.count).toBe(0);

      const all = (await searchProducts.execute(
        { query: 'widget', inStockOnly: false, limit: 5 },
        contextFor(user.id),
      )) as { count: number };
      expect(all.count).toBe(1);
    });

    it('never surfaces a deactivated product', async () => {
      const user = await createUser();
      const product = await createProduct({ name: 'Retired Item' });
      await prisma.product.update({ where: { id: product.id }, data: { isActive: false } });

      const result = (await searchProducts.execute(
        { query: 'retired', inStockOnly: true, limit: 5 },
        contextFor(user.id),
      )) as { count: number };

      expect(result.count).toBe(0);
    });

    it('returns a steer instead of an empty result the model has to interpret', async () => {
      const user = await createUser();

      const result = (await searchProducts.execute(
        { query: 'nothing matches this', inStockOnly: true, limit: 5 },
        contextFor(user.id),
      )) as { count: number; hint?: string };

      expect(result.count).toBe(0);
      expect(result.hint).toMatch(/broader term/i);
    });
  });

  describe('check_stock', () => {
    it('reports levels and flags low stock', async () => {
      const user = await createUser();
      await createProduct({ sku: 'LOW-1', stock: 3 });
      await createProduct({ sku: 'FULL-1', stock: 500 });

      const result = (await checkStock.execute(
        { skus: ['low-1', 'FULL-1', 'GHOST-1'] },
        contextFor(user.id),
      )) as {
        results: { sku: string; inStock: boolean; isLowStock: boolean }[];
        notFound: string[];
      };

      expect(result.results).toHaveLength(2);
      expect(result.results.find((r) => r.sku === 'LOW-1')?.isLowStock).toBe(true);
      expect(result.results.find((r) => r.sku === 'FULL-1')?.isLowStock).toBe(false);
      expect(result.notFound).toEqual(['GHOST-1']);
    });
  });

  describe('place_order', () => {
    it('places a real order, deducts stock and marks the channel as AGENT', async () => {
      const user = await createUser();
      const product = await createProduct({ sku: 'PC-SH-1', price: 6.49, stock: 10 });

      const result = (await placeOrder.execute(
        { items: [{ sku: 'PC-SH-1', quantity: 2 }], shippingAddress: '1 Test Way' },
        contextFor(user.id),
      )) as { success: boolean; orderNumber: string; total: number };

      expect(result.success).toBe(true);
      expect(result.total).toBe(12.98);
      expect(await stockOf(product.id)).toBe(8);

      const order = await prisma.order.findUniqueOrThrow({
        where: { orderNumber: result.orderNumber },
      });
      expect(order.channel).toBe('AGENT');
      expect(order.userId).toBe(user.id);
    });

    it('returns a recoverable failure rather than throwing when stock is short', async () => {
      const user = await createUser();
      const product = await createProduct({ sku: 'PC-SH-1', stock: 1 });

      const result = (await placeOrder.execute(
        { items: [{ sku: 'PC-SH-1', quantity: 5 }], shippingAddress: '' },
        contextFor(user.id),
      )) as { success: boolean; error: { code: string }; hint: string };

      // The model needs data it can act on, not an exception.
      expect(result.success).toBe(false);
      expect(result.error.code).toBe('INSUFFICIENT_STOCK');
      expect(result.hint).toBeTruthy();
      expect(await stockOf(product.id)).toBe(1);
    });

    it('reports an unknown SKU as a failed result', async () => {
      const user = await createUser();

      const result = (await placeOrder.execute(
        { items: [{ sku: 'GHOST-1', quantity: 1 }], shippingAddress: '' },
        contextFor(user.id),
      )) as { success: boolean; error: { code: string } };

      expect(result.success).toBe(false);
      expect(result.error.code).toBe('NOT_FOUND');
    });

    it('is declared as requiring confirmation and summarises itself', () => {
      expect(placeOrder.requiresConfirmation).toBe(true);
      expect(
        placeOrder.summarize?.({ items: [{ sku: 'A', quantity: 2 }], shippingAddress: '' }),
      ).toBe('Place an order for 2 × A');
    });
  });

  describe('get_order_status', () => {
    it('falls back to the most recent order when no reference is given', async () => {
      const user = await createUser();
      const product = await createProduct({ stock: 50, price: 5 });
      const ctx = contextFor(user.id);

      await createOrder(
        { id: user.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
      );
      const second = await createOrder(
        { id: user.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 2 }], shippingAddress: '', notes: '' },
      );

      const result = (await getOrderStatus.execute({}, ctx)) as {
        found: boolean;
        orderNumber: string;
        status: string;
        canBeCancelled: boolean;
      };

      expect(result.found).toBe(true);
      expect(result.orderNumber).toBe(second.order.orderNumber);
      expect(result.status).toBe('PENDING');
      expect(result.canBeCancelled).toBe(true);
    });

    it('says so plainly when the customer has no orders', async () => {
      const user = await createUser();

      const result = (await getOrderStatus.execute({}, contextFor(user.id))) as {
        found: boolean;
        reason: string;
      };

      expect(result.found).toBe(false);
      expect(result.reason).toMatch(/not placed any orders/i);
    });

    it("refuses to read another customer's order", async () => {
      const owner = await createUser();
      const stranger = await createUser();
      const product = await createProduct({ stock: 5 });

      const { order } = await createOrder(
        { id: owner.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
      );

      const result = (await getOrderStatus.execute(
        { orderRef: order.orderNumber },
        contextFor(stranger.id),
      )) as { found: boolean; reason: string };

      expect(result.found).toBe(false);
      expect(result.reason).toMatch(/belongs to you/i);
    });
  });

  describe('cancel_order', () => {
    it('cancels and restocks', async () => {
      const user = await createUser();
      const product = await createProduct({ stock: 10 });

      const { order } = await createOrder(
        { id: user.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 4 }], shippingAddress: '', notes: '' },
      );
      expect(await stockOf(product.id)).toBe(6);

      const result = (await cancelOrder.execute(
        { orderRef: order.orderNumber, reason: 'changed my mind' },
        contextFor(user.id),
      )) as { success: boolean; status: string };

      expect(result.success).toBe(true);
      expect(result.status).toBe('CANCELLED');
      expect(await stockOf(product.id)).toBe(10);
    });

    it('explains, rather than throws, when the order already shipped', async () => {
      const user = await createUser();
      const admin = await createUser({ role: 'ADMIN' });
      const product = await createProduct({ stock: 10 });

      const { order } = await createOrder(
        { id: user.id, role: 'CUSTOMER' },
        { items: [{ sku: product.sku, quantity: 1 }], shippingAddress: '', notes: '' },
      );

      const { updateOrderStatus } = await import('../../src/modules/orders/orders.service');
      const adminActor = { id: admin.id, role: 'ADMIN' as const };
      await updateOrderStatus(adminActor, order.id, 'CONFIRMED');
      await updateOrderStatus(adminActor, order.id, 'PACKED');
      await updateOrderStatus(adminActor, order.id, 'SHIPPED');

      const result = (await cancelOrder.execute(
        { orderRef: order.orderNumber, reason: 'too late' },
        contextFor(user.id),
      )) as { success: boolean; error: { code: string }; hint: string };

      expect(result.success).toBe(false);
      expect(result.error.code).toBe('INVALID_STATUS_TRANSITION');
      expect(result.hint).toMatch(/return/i);
    });

    it('is declared as requiring confirmation', () => {
      expect(cancelOrder.requiresConfirmation).toBe(true);
    });
  });

  describe('recommend_products', () => {
    it('leans on the categories the customer already buys', async () => {
      const user = await createUser();
      const bought = await createProduct({ category: 'Beverages', name: 'Coffee', stock: 20 });
      await createProduct({ category: 'Beverages', name: 'Tea', stock: 20 });
      await createProduct({ category: 'Stationery', name: 'Notebook', stock: 20 });

      await createOrder(
        { id: user.id, role: 'CUSTOMER' },
        { items: [{ sku: bought.sku, quantity: 1 }], shippingAddress: '', notes: '' },
      );

      const result = (await recommendProducts.execute({ limit: 4 }, contextFor(user.id))) as {
        basis: string;
        recommendations: { name: string }[];
      };

      expect(result.basis).toMatch(/Beverages/);
      // Already purchased, so it should not be recommended back.
      expect(result.recommendations.map((r) => r.name)).not.toContain('Coffee');
      expect(result.recommendations.map((r) => r.name)).toContain('Tea');
    });

    it('falls back to new arrivals for a customer with no history', async () => {
      const user = await createUser();
      await createProduct({ name: 'Fresh Thing', stock: 5 });

      const result = (await recommendProducts.execute({ limit: 4 }, contextFor(user.id))) as {
        recommendations: { name: string }[];
      };

      expect(result.recommendations.length).toBeGreaterThan(0);
    });

    it('never recommends something out of stock', async () => {
      const user = await createUser();
      await createProduct({ name: 'Gone', stock: 0 });
      await createProduct({ name: 'Available', stock: 5 });

      const result = (await recommendProducts.execute({ limit: 8 }, contextFor(user.id))) as {
        recommendations: { name: string; stock: number }[];
      };

      expect(result.recommendations.every((r) => r.stock > 0)).toBe(true);
      expect(result.recommendations.map((r) => r.name)).not.toContain('Gone');
    });
  });
});
