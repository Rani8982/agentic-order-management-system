import { Router } from 'express';
import { validate } from '../../middleware/validate';
import { requireAuth, requireRole } from '../../middleware/auth';
import {
  cancelOrderSchema,
  createOrderSchema,
  listOrdersQuerySchema,
  orderRefParamSchema,
  updateOrderStatusSchema,
} from './orders.schema';
import * as controller from './orders.controller';

export const ordersRouter = Router();

// Every order route requires a logged-in user.
ordersRouter.use(requireAuth);

/** POST /api/orders — place an order; deducts stock atomically. */
ordersRouter.post('/', validate({ body: createOrderSchema }), controller.create);

/**
 * GET /api/orders — customers see only their own orders; admins see all and
 * may filter by ?userId=.
 */
ordersRouter.get('/', validate({ query: listOrdersQuerySchema }), controller.list);

/** GET /api/orders/:id — accepts a UUID or an order number (SC-260820-K4M9QX). */
ordersRouter.get('/:id', validate({ params: orderRefParamSchema }), controller.getById);

/** PATCH /api/orders/:id/status — admin-only lifecycle advancement. */
ordersRouter.patch(
  '/:id/status',
  requireRole('ADMIN'),
  validate({ params: orderRefParamSchema, body: updateOrderStatusSchema }),
  controller.updateStatus,
);

/** POST /api/orders/:id/cancel — the customer's own escape hatch. */
ordersRouter.post(
  '/:id/cancel',
  validate({ params: orderRefParamSchema, body: cancelOrderSchema }),
  controller.cancel,
);
