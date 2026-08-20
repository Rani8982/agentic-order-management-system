import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/lib/prisma';

/**
 * Empties every table between tests. TRUNCATE ... CASCADE is far faster than
 * deleting row by row and sidesteps foreign-key ordering entirely.
 */
export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "agent_messages",
      "conversations",
      "stock_movements",
      "order_status_events",
      "order_items",
      "orders",
      "products",
      "users"
    RESTART IDENTITY CASCADE;
  `);
}

export async function createUser(
  overrides: Partial<{
    email: string;
    name: string;
    role: 'CUSTOMER' | 'ADMIN';
    password: string;
  }> = {},
) {
  const email = overrides.email ?? `user-${Math.random().toString(36).slice(2, 10)}@test.dev`;

  return prisma.user.create({
    data: {
      email,
      name: overrides.name ?? 'Test User',
      role: overrides.role ?? 'CUSTOMER',
      passwordHash: await bcrypt.hash(overrides.password ?? 'Passw0rd!', 4),
    },
  });
}

export async function createProduct(
  overrides: Partial<{
    sku: string;
    name: string;
    category: string;
    price: number;
    stock: number;
  }> = {},
) {
  const sku = overrides.sku ?? `TST-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

  return prisma.product.create({
    data: {
      sku,
      name: overrides.name ?? 'Test Product',
      category: overrides.category ?? 'Test',
      price: new Prisma.Decimal(overrides.price ?? 10),
      stock: overrides.stock ?? 100,
      description: 'A product used in tests',
    },
  });
}

export async function stockOf(productId: string): Promise<number> {
  const product = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
  return product.stock;
}
