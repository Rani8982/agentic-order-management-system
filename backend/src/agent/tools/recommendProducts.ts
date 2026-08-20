import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import type { AgentTool } from '../types';

const inputSchema = z.object({
  category: z
    .string()
    .trim()
    .max(60)
    .describe("Narrow recommendations to one category. Omit to use the customer's history.")
    .optional(),
  limit: z.number().int().min(1).max(8).describe('How many products to suggest').default(4),
});

type Input = z.infer<typeof inputSchema>;

/**
 * A deliberately simple heuristic, not a recommender system:
 *   1. categories the customer has bought from before, then
 *   2. best-selling in-stock products overall.
 * Products the customer already owns are filtered out.
 */
export const recommendProducts: AgentTool<Input> = {
  name: 'recommend_products',
  description:
    'Suggest products the customer might want, based on what they have bought before. ' +
    'Use this for open-ended asks like "what should I buy?" or "anything else I need?".',
  inputSchema,
  requiresConfirmation: false,

  async execute(input, ctx) {
    const pastItems = await prisma.orderItem.findMany({
      where: { order: { userId: ctx.userId, status: { not: 'CANCELLED' } } },
      select: { productId: true, product: { select: { category: true } } },
      take: 200,
    });

    const purchasedIds = pastItems.map((item) => item.productId);

    const categoryCounts = new Map<string, number>();
    for (const item of pastItems) {
      const key = item.product.category;
      categoryCounts.set(key, (categoryCounts.get(key) ?? 0) + 1);
    }

    const preferredCategories = input.category
      ? [input.category]
      : [...categoryCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([c]) => c);

    const basis = input.category
      ? `category "${input.category}"`
      : preferredCategories.length > 0
        ? `your past purchases in ${preferredCategories.join(', ')}`
        : 'our most popular products';

    // Rank by units actually sold so "popular" means something.
    const bestSellers = await prisma.orderItem.groupBy({
      by: ['productId'],
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 50,
    });
    const salesRank = new Map(bestSellers.map((row, index) => [row.productId, index]));

    const candidates = await prisma.product.findMany({
      where: {
        isActive: true,
        stock: { gt: 0 },
        id: { notIn: purchasedIds.length > 0 ? purchasedIds : ['__none__'] },
        ...(preferredCategories.length > 0
          ? { category: { in: preferredCategories, mode: 'insensitive' } }
          : {}),
      },
      select: { sku: true, name: true, category: true, price: true, stock: true, id: true },
      take: 40,
    });

    const ranked = candidates
      .sort((a, b) => (salesRank.get(a.id) ?? 999) - (salesRank.get(b.id) ?? 999))
      .slice(0, input.limit);

    // Nothing left in their usual categories — widen rather than return empty.
    if (ranked.length === 0) {
      const fallback = await prisma.product.findMany({
        where: { isActive: true, stock: { gt: 0 } },
        orderBy: { createdAt: 'desc' },
        take: input.limit,
        select: { sku: true, name: true, category: true, price: true, stock: true },
      });

      return {
        basis: 'our newest arrivals',
        recommendations: fallback.map((p) => ({
          sku: p.sku,
          name: p.name,
          category: p.category,
          price: p.price.toNumber(),
          stock: p.stock,
        })),
      };
    }

    return {
      basis,
      recommendations: ranked.map((p) => ({
        sku: p.sku,
        name: p.name,
        category: p.category,
        price: p.price.toNumber(),
        stock: p.stock,
      })),
    };
  },
};
