import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import type { AgentTool } from '../types';

const inputSchema = z.object({
  skus: z
    .array(z.string().trim().min(1).max(32))
    .min(1)
    .max(10)
    .describe('One or more product SKUs, exactly as returned by search_products'),
});

type Input = z.infer<typeof inputSchema>;

export const checkStock: AgentTool<Input> = {
  name: 'check_stock',
  description:
    'Check live stock levels for one or more SKUs. Call this before promising availability, ' +
    'and before placing an order with a large quantity.',
  inputSchema,
  requiresConfirmation: false,

  async execute(input) {
    const skus = input.skus.map((sku) => sku.toUpperCase());

    const products = await prisma.product.findMany({
      where: { sku: { in: skus } },
      select: { sku: true, name: true, stock: true, isActive: true },
    });

    const found = new Set(products.map((p) => p.sku));

    return {
      results: products.map((p) => ({
        sku: p.sku,
        name: p.name,
        stock: p.stock,
        inStock: p.stock > 0 && p.isActive,
        isLowStock: p.stock > 0 && p.stock <= env.LOW_STOCK_THRESHOLD,
        available: p.isActive,
      })),
      notFound: skus.filter((sku) => !found.has(sku)),
    };
  },
};
