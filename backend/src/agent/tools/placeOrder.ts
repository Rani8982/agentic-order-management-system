import { z } from 'zod';
import { createOrder } from '../../modules/orders/orders.service';
import { AppError } from '../../lib/errors';
import type { AgentTool } from '../types';

const inputSchema = z.object({
  items: z
    .array(
      z.object({
        sku: z.string().trim().min(1).max(32).describe('Exact SKU from search_products'),
        quantity: z.number().int().min(1).max(100).describe('Units to order'),
      }),
    )
    .min(1)
    .max(20)
    .describe('Lines to order'),
  shippingAddress: z
    .string()
    .trim()
    .max(400)
    .describe('Delivery address if the customer gave one')
    .default(''),
});

type Input = z.infer<typeof inputSchema>;

export const placeOrder: AgentTool<Input> = {
  name: 'place_order',
  description:
    'Place a real order for the current customer. This charges them and deducts stock, so ' +
    'only call it once you know the exact SKUs and quantities. The system will ask the ' +
    'customer to confirm before it actually runs — you do not need to ask separately.',
  inputSchema,
  // Guardrail: spends the customer's money. Never auto-executed.
  requiresConfirmation: true,

  summarize(input) {
    const lines = input.items.map((i) => `${i.quantity} × ${i.sku}`).join(', ');
    return `Place an order for ${lines}`;
  },

  async execute(input, ctx) {
    try {
      const { order, lowStockWarnings } = await createOrder(
        { id: ctx.userId, role: ctx.role },
        {
          items: input.items.map((item) => ({ sku: item.sku, quantity: item.quantity })),
          shippingAddress: input.shippingAddress,
          notes: 'Placed by the SmartCart assistant',
        },
        'AGENT',
      );

      return {
        success: true,
        orderNumber: order.orderNumber,
        status: order.status,
        total: order.totalAmount.toNumber(),
        items: order.items.map((item) => ({
          sku: item.product.sku,
          name: item.product.name,
          quantity: item.quantity,
          lineTotal: item.lineTotal.toNumber(),
        })),
        lowStockWarnings,
      };
    } catch (err) {
      // Expected business failures come back as data so the model can offer an
      // alternative instead of the turn blowing up. Unexpected errors propagate.
      if (err instanceof AppError && err.statusCode < 500) {
        return {
          success: false,
          error: { code: err.code, message: err.message, details: err.details },
          hint: 'Tell the customer what went wrong and suggest a fix, such as a smaller quantity or a similar product.',
        };
      }
      throw err;
    }
  },
};
