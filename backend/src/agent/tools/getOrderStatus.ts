import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { getOrder } from '../../modules/orders/orders.service';
import { nextStatuses } from '../../modules/orders/orderStatus';
import { AppError } from '../../lib/errors';
import type { AgentTool } from '../types';

const inputSchema = z.object({
  orderRef: z
    .string()
    .trim()
    .max(64)
    .describe("Order number such as SC-260820-K4M9QX. Omit to get the customer's latest order.")
    .optional(),
});

type Input = z.infer<typeof inputSchema>;

export const getOrderStatus: AgentTool<Input> = {
  name: 'get_order_status',
  description:
    "Look up one of the current customer's orders and its full status history. " +
    'Omit orderRef to fetch their most recent order (use this for "where is my order?").',
  inputSchema,
  requiresConfirmation: false,

  async execute(input, ctx) {
    let ref = input.orderRef;

    if (!ref) {
      const latest = await prisma.order.findFirst({
        where: { userId: ctx.userId },
        orderBy: { createdAt: 'desc' },
        select: { orderNumber: true },
      });

      if (!latest) {
        return { found: false, reason: 'You have not placed any orders yet.' };
      }
      ref = latest.orderNumber;
    }

    try {
      // Scoped to the caller — a customer can never read another user's order.
      const order = await getOrder({ id: ctx.userId, role: ctx.role }, ref);

      return {
        found: true,
        orderNumber: order.orderNumber,
        status: order.status,
        placedAt: order.createdAt.toISOString(),
        total: order.totalAmount.toNumber(),
        canBeCancelled: nextStatuses(order.status).includes('CANCELLED'),
        items: order.items.map((item) => ({
          sku: item.product.sku,
          name: item.product.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice.toNumber(),
        })),
        history: order.statusHistory.map((event) => ({
          status: event.toStatus,
          at: event.createdAt.toISOString(),
          note: event.note,
        })),
      };
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 404) {
        return { found: false, reason: `No order matching "${ref}" belongs to you.` };
      }
      throw err;
    }
  },
};
