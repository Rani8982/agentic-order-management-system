import { z } from 'zod';
import { OrderStatus } from '@prisma/client';

/**
 * A line may identify its product by id or by SKU. The agent works in SKUs
 * (they appear in search results and are human-readable), the web UI works in
 * ids — supporting both keeps one code path for orders.
 */
export const orderItemInputSchema = z
  .object({
    productId: z.uuid().optional(),
    sku: z.string().trim().min(1).max(32).optional(),
    quantity: z
      .number()
      .int('Quantity must be a whole number')
      .min(1, 'Quantity must be at least 1')
      .max(100, 'Quantity may not exceed 100 per line'),
  })
  .refine((item) => Boolean(item.productId) || Boolean(item.sku), {
    message: 'Each item needs either productId or sku',
  });

export const createOrderSchema = z.object({
  items: z
    .array(orderItemInputSchema)
    .min(1, 'An order needs at least one item')
    .max(50, 'An order may not exceed 50 lines'),
  shippingAddress: z.string().trim().max(400).default(''),
  notes: z.string().trim().max(500).default(''),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(OrderStatus),
  note: z.string().trim().max(300).default(''),
});

export const listOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(OrderStatus).optional(),
  /** Admin-only: narrow to a single customer. */
  userId: z.uuid().optional(),
});

export const orderIdParamSchema = z.object({
  id: z.uuid('Invalid order id'),
});

export type OrderItemInput = z.infer<typeof orderItemInputSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;

/**
 * Orders can be addressed by UUID or by their human order number, so this
 * param is validated by shape rather than as a strict UUID.
 */
export const orderRefParamSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, 'Order reference is required')
    .max(64)
    .regex(/^[A-Za-z0-9-]+$/, 'Invalid order reference'),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().max(300).default('Cancelled by customer'),
});
