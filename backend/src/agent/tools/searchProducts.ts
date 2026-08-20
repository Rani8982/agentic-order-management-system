import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { buildProductWhere } from '../../modules/products/products.service';
import type { AgentTool } from '../types';

const inputSchema = z.object({
  query: z
    .string()
    .trim()
    .max(120)
    .describe('Free-text search over product name, description, SKU and category')
    .optional(),
  category: z.string().trim().max(60).describe('Exact category to filter by').optional(),
  maxPrice: z
    .number()
    .positive()
    .describe('Only return products at or below this price')
    .optional(),
  inStockOnly: z.boolean().describe('Exclude products with zero stock').default(true),
  limit: z.number().int().min(1).max(10).describe('How many products to return').default(5),
});

type Input = z.infer<typeof inputSchema>;

export const searchProducts: AgentTool<Input> = {
  name: 'search_products',
  description:
    'Search the SmartCart catalog for products. Use this whenever the customer mentions a ' +
    'product by name, type, or category, so you can quote real SKUs, prices and stock levels. ' +
    'Always search before placing an order — never guess a SKU.',
  inputSchema,
  requiresConfirmation: false,

  async execute(input) {
    const where = buildProductWhere({
      page: 1,
      limit: input.limit,
      search: input.query,
      category: input.category,
      maxPrice: input.maxPrice,
      inStock: input.inStockOnly,
      includeInactive: false,
      sort: 'newest',
    });

    const products = await prisma.product.findMany({
      where,
      take: input.limit,
      orderBy: { name: 'asc' },
      select: {
        sku: true,
        name: true,
        description: true,
        category: true,
        price: true,
        stock: true,
      },
    });

    return {
      count: products.length,
      products: products.map((p) => ({
        sku: p.sku,
        name: p.name,
        category: p.category,
        price: p.price.toNumber(),
        stock: p.stock,
        inStock: p.stock > 0,
        description: p.description.slice(0, 160),
      })),
      // Steer the model instead of letting it invent an apology.
      hint:
        products.length === 0
          ? 'No matches. Suggest the customer try a broader term, or call search_products with just a category.'
          : undefined,
    };
  },
};
