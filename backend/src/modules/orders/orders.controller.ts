import type { Request, Response } from 'express';
import { validated } from '../../middleware/validate';
import { serialize } from '../../lib/serialize';
import { UnauthorizedError } from '../../lib/errors';
import * as orderService from './orders.service';
import { nextStatuses } from './orderStatus';
import type { CreateOrderInput, ListOrdersQuery, UpdateOrderStatusInput } from './orders.schema';

function actorFrom(req: Request): orderService.Actor {
  if (!req.user) throw new UnauthorizedError();
  return { id: req.user.id, role: req.user.role };
}

export async function create(req: Request, res: Response): Promise<void> {
  const { body } = validated<{ body: CreateOrderInput }>(req);
  const result = await orderService.createOrder(actorFrom(req), body, 'WEB');

  res.status(201).json(
    serialize({
      data: result.order,
      lowStockWarnings: result.lowStockWarnings,
    }),
  );
}

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = validated<{ query: ListOrdersQuery }>(req);
  const result = await orderService.listOrders(actorFrom(req), query);
  res.status(200).json(serialize(result));
}

export async function getById(req: Request, res: Response): Promise<void> {
  const { params } = validated<{ params: { id: string } }>(req);
  const order = await orderService.getOrder(actorFrom(req), params.id);

  res.status(200).json(
    serialize({
      data: order,
      // Tells the admin UI exactly which buttons to render.
      allowedTransitions: nextStatuses(order.status),
    }),
  );
}

export async function updateStatus(req: Request, res: Response): Promise<void> {
  const { body, params } = validated<{
    body: UpdateOrderStatusInput;
    params: { id: string };
  }>(req);

  const order = await orderService.updateOrderStatus(
    actorFrom(req),
    params.id,
    body.status,
    body.note,
  );

  res.status(200).json(serialize({ data: order, allowedTransitions: nextStatuses(order.status) }));
}

export async function cancel(req: Request, res: Response): Promise<void> {
  const { body, params } = validated<{ body: { reason: string }; params: { id: string } }>(req);
  const order = await orderService.cancelOrder(actorFrom(req), params.id, body.reason);
  res.status(200).json(serialize({ data: order }));
}
