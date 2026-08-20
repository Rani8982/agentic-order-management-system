import { z } from 'zod';

/** Money arrives as a number but must be representable in DECIMAL(10,2). */
const priceSchema = z
  .number()
  .positive('Price must be greater than 0')
  .max(99_999_999.99, 'Price is too large')
  .refine(
    (v) => Number.isInteger(Math.round(v * 100)) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6,
    {
      message: 'Price may have at most 2 decimal places',
    },
  );

export const createProductSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(3, 'SKU must be at least 3 characters')
    .max(32)
    .regex(/^[A-Za-z0-9-]+$/, 'SKU may contain only letters, numbers and hyphens')
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(1, 'Name is required').max(160),
  description: z.string().trim().max(2000).default(''),
  category: z.string().trim().min(1, 'Category is required').max(60),
  price: priceSchema,
  stock: z.number().int('Stock must be a whole number').min(0).default(0),
  imageUrl: z.union([z.url('Must be a valid URL'), z.literal('')]).default(''),
  isActive: z.boolean().default(true),
});

/** Every field optional, but at least one must be present. */
export const updateProductSchema = createProductSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export const listProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  category: z.string().trim().max(60).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  /** When true, hides out-of-stock products. */
  inStock: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  /** Admins can list soft-deleted products; customers never see them. */
  includeInactive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default(false),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'name_asc']).default('newest'),
});

export const productIdParamSchema = z.object({
  id: z.uuid('Invalid product id'),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
