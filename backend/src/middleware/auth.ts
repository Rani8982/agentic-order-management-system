import type { RequestHandler } from 'express';
import type { Role } from '@prisma/client';
import { extractBearerToken, verifyToken } from '../lib/jwt';
import { ForbiddenError, UnauthorizedError } from '../lib/errors';

/**
 * Rejects the request unless it carries a valid bearer token.
 *
 * The token is trusted on its signature alone — no per-request database
 * lookup. That keeps auth cheap, at the cost of a deleted or demoted user
 * staying valid until their token expires (JWT_EXPIRES_IN, default 7d).
 */
export const requireAuth: RequestHandler = (req, _res, next) => {
  const token = extractBearerToken(req.header('authorization'));
  if (!token) {
    throw new UnauthorizedError('Missing bearer token');
  }

  const payload = verifyToken(token);
  req.user = { id: payload.sub, email: payload.email, role: payload.role };
  next();
};

/** Attaches req.user when a valid token is present, but never rejects. */
export const optionalAuth: RequestHandler = (req, _res, next) => {
  const token = extractBearerToken(req.header('authorization'));
  if (token) {
    try {
      const payload = verifyToken(token);
      req.user = { id: payload.sub, email: payload.email, role: payload.role };
    } catch {
      // An invalid token on an optional route is simply an anonymous request.
    }
  }
  next();
};

/** Must be mounted after requireAuth. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    if (!roles.includes(req.user.role)) {
      throw new ForbiddenError(`This action requires one of: ${roles.join(', ')}`);
    }
    next();
  };
}
