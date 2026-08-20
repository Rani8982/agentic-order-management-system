import type { Request, Response } from 'express';
import { validated } from '../../middleware/validate';
import { serialize } from '../../lib/serialize';
import * as productService from './products.service';
import type { CreateProductInput, ListProductsQuery, UpdateProductInput } from './products.schema';

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = validated<{ query: ListProductsQuery }>(req);

  // Only admins may see soft-deleted products, whatever the query string says.
  const effectiveQuery: ListProductsQuery = {
    ...query,
    includeInactive: req.user?.role === 'ADMIN' ? query.includeInactive : false,
  };

  const result = await productService.listProducts(effectiveQuery);
  res.status(200).json(serialize(result));
}

export async function categories(_req: Request, res: Response): Promise<void> {
  res.status(200).json({ data: await productService.listCategories() });
}

export async function getById(req: Request, res: Response): Promise<void> {
  const { params } = validated<{ params: { id: string } }>(req);
  const product = await productService.getProductById(params.id);
  res.status(200).json(serialize({ data: product }));
}

export async function create(req: Request, res: Response): Promise<void> {
  const { body } = validated<{ body: CreateProductInput }>(req);
  const product = await productService.createProduct(body);
  res.status(201).json(serialize({ data: product }));
}

export async function update(req: Request, res: Response): Promise<void> {
  const { body, params } = validated<{ body: UpdateProductInput; params: { id: string } }>(req);
  const product = await productService.updateProduct(params.id, body);
  res.status(200).json(serialize({ data: product }));
}

export async function remove(req: Request, res: Response): Promise<void> {
  const { params } = validated<{ params: { id: string } }>(req);
  const product = await productService.deactivateProduct(params.id);
  res.status(200).json(serialize({ data: product, message: 'Product deactivated' }));
}
