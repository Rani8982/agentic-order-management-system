import { z } from 'zod';

export const restockSchema = z.object({
  quantity: z
    .number()
    .int('Quantity must be a whole number')
    .min(1, 'Restock quantity must be at least 1')
    .max(10_000, 'Restock quantity may not exceed 10,000 at once'),
  note: z.string().trim().max(300).default(''),
});

export const adjustStockSchema = z.object({
  /** Signed: negative writes stock off (damage, shrinkage). */
  delta: z
    .number()
    .int('Adjustment must be a whole number')
    .refine((v) => v !== 0, { message: 'Adjustment cannot be zero' }),
  note: z.string().trim().min(1, 'An adjustment requires a note').max(300),
});

export const lowStockQuerySchema = z.object({
  threshold: z.coerce.number().int().min(0).max(1000).optional(),
});

export const movementsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const productIdParamSchema = z.object({
  productId: z.uuid('Invalid product id'),
});

export type RestockInput = z.infer<typeof restockSchema>;
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;
