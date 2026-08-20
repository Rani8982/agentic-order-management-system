import { Router } from 'express';
import { validate } from '../../middleware/validate';
import { optionalAuth, requireAuth, requireRole } from '../../middleware/auth';
import {
  createProductSchema,
  listProductsQuerySchema,
  productIdParamSchema,
  updateProductSchema,
} from './products.schema';
import * as controller from './products.controller';

export const productsRouter = Router();

// ── Public catalog ───────────────────────────────────────────
/** GET /api/products — paginated, searchable catalog. */
productsRouter.get(
  '/',
  optionalAuth,
  validate({ query: listProductsQuerySchema }),
  controller.list,
);

/** GET /api/products/categories — distinct categories, for filter menus. */
productsRouter.get('/categories', controller.categories);

/** GET /api/products/:id */
productsRouter.get('/:id', validate({ params: productIdParamSchema }), controller.getById);

// ── Admin only ───────────────────────────────────────────────
/** POST /api/products */
productsRouter.post(
  '/',
  requireAuth,
  requireRole('ADMIN'),
  validate({ body: createProductSchema }),
  controller.create,
);

/** PATCH /api/products/:id */
productsRouter.patch(
  '/:id',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: productIdParamSchema, body: updateProductSchema }),
  controller.update,
);

/** DELETE /api/products/:id — soft delete (sets isActive=false). */
productsRouter.delete(
  '/:id',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: productIdParamSchema }),
  controller.remove,
);
