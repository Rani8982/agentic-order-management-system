import type { Request, Response } from 'express';
import { validated } from '../../middleware/validate';
import { serialize } from '../../lib/serialize';
import * as inventoryService from './inventory.service';
import type { AdjustStockInput, RestockInput } from './inventory.schema';

export async function lowStock(req: Request, res: Response): Promise<void> {
  const { query } = validated<{ query: { threshold?: number } }>(req);
  const result = await inventoryService.getLowStock(query.threshold);
  res.status(200).json(serialize(result));
}

export async function restock(req: Request, res: Response): Promise<void> {
  const { body, params } = validated<{ body: RestockInput; params: { productId: string } }>(req);
  const product = await inventoryService.restock(params.productId, body.quantity, body.note);
  res.status(200).json(serialize({ data: product }));
}

export async function adjust(req: Request, res: Response): Promise<void> {
  const { body, params } = validated<{ body: AdjustStockInput; params: { productId: string } }>(
    req,
  );
  const product = await inventoryService.adjustStock(params.productId, body.delta, body.note);
  res.status(200).json(serialize({ data: product }));
}

export async function movements(req: Request, res: Response): Promise<void> {
  const { params, query } = validated<{
    params: { productId: string };
    query: { limit: number };
  }>(req);
  const data = await inventoryService.getMovements(params.productId, query.limit);
  res.status(200).json(serialize({ data }));
}

export async function stats(_req: Request, res: Response): Promise<void> {
  res.status(200).json(serialize({ data: await inventoryService.getStats() }));
}
