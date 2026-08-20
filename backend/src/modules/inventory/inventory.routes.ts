import { Router } from 'express';
import { validate } from '../../middleware/validate';
import { requireAuth, requireRole } from '../../middleware/auth';
import {
  adjustStockSchema,
  lowStockQuerySchema,
  movementsQuerySchema,
  productIdParamSchema,
  restockSchema,
} from './inventory.schema';
import * as controller from './inventory.controller';

export const inventoryRouter = Router();

// Inventory is back-office only.
inventoryRouter.use(requireAuth, requireRole('ADMIN'));

/** GET /api/inventory/stats — dashboard summary cards. */
inventoryRouter.get('/stats', controller.stats);

/** GET /api/inventory/low-stock?threshold=5 — restock worklist. */
inventoryRouter.get('/low-stock', validate({ query: lowStockQuerySchema }), controller.lowStock);

/** POST /api/inventory/:productId/restock */
inventoryRouter.post(
  '/:productId/restock',
  validate({ params: productIdParamSchema, body: restockSchema }),
  controller.restock,
);

/** PATCH /api/inventory/:productId/adjust — signed correction, requires a note. */
inventoryRouter.patch(
  '/:productId/adjust',
  validate({ params: productIdParamSchema, body: adjustStockSchema }),
  controller.adjust,
);

/** GET /api/inventory/:productId/movements — audit trail for one product. */
inventoryRouter.get(
  '/:productId/movements',
  validate({ params: productIdParamSchema, query: movementsQuerySchema }),
  controller.movements,
);
