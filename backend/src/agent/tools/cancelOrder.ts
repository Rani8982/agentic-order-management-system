import { z } from 'zod';
import { cancelOrder as cancelOrderService } from '../../modules/orders/orders.service';
import { AppError } from '../../lib/errors';
import type { AgentTool } from '../types';

const inputSchema = z.object({
  orderRef: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .describe('The order number to cancel, e.g. SC-260820-K4M9QX'),
  reason: z
    .string()
    .trim()
    .max(300)
    .describe('Why the customer wants to cancel')
    .default('Cancelled via the SmartCart assistant'),
});

type Input = z.infer<typeof inputSchema>;

export const cancelOrder: AgentTool<Input> = {
  name: 'cancel_order',
  description:
    "Cancel one of the current customer's orders and return the stock to inventory. " +
    'Only orders that have not shipped yet can be cancelled. The system will ask the ' +
    'customer to confirm before it actually runs.',
  inputSchema,
  // Guardrail: destructive and hard to undo.
  requiresConfirmation: true,

  summarize(input) {
    return `Cancel order ${input.orderRef.toUpperCase()}`;
  },

  async execute(input, ctx) {
    try {
      const order = await cancelOrderService(
        { id: ctx.userId, role: ctx.role },
        input.orderRef,
        input.reason,
      );

      return {
        success: true,
        orderNumber: order.orderNumber,
        status: order.status,
        cancelledAt: order.cancelledAt?.toISOString(),
        refundTotal: order.totalAmount.toNumber(),
      };
    } catch (err) {
      if (err instanceof AppError && err.statusCode < 500) {
        return {
          success: false,
          error: { code: err.code, message: err.message },
          hint:
            err.code === 'INVALID_STATUS_TRANSITION'
              ? 'Explain that the order has already shipped and offer to help with a return instead.'
              : 'Explain the problem to the customer in plain language.',
        };
      }
      throw err;
    }
  },
};
