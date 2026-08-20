import type { Request, Response } from 'express';
import { validated } from '../../middleware/validate';
import { UnauthorizedError } from '../../lib/errors';
import { serialize } from '../../lib/serialize';
import * as authService from './auth.service';
import type { LoginInput, RegisterInput } from './auth.schema';

export async function register(req: Request, res: Response): Promise<void> {
  const { body } = validated<{ body: RegisterInput }>(req);
  const result = await authService.register(body);
  res.status(201).json(serialize(result));
}

export async function login(req: Request, res: Response): Promise<void> {
  const { body } = validated<{ body: LoginInput }>(req);
  const result = await authService.login(body);
  res.status(200).json(serialize(result));
}

export async function me(req: Request, res: Response): Promise<void> {
  if (!req.user) throw new UnauthorizedError();
  const user = await authService.getUserById(req.user.id);
  res.status(200).json(serialize({ user }));
}
