import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import { ValidationError } from '../lib/errors';

export interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

interface FieldIssue {
  field: string;
  message: string;
}

function toFieldIssues(
  prefix: string,
  error: { issues: { path: PropertyKey[]; message: string }[] },
) {
  return error.issues.map((issue) => ({
    field: [prefix, ...issue.path.map(String)].filter(Boolean).join('.'),
    message: issue.message,
  }));
}

/**
 * Declarative request validation. Parsed (and coerced) values are stored on
 * `req.validated` rather than written back onto `req.query` — in Express 5
 * `req.query` is a getter and assigning to it throws.
 *
 * All three sources are validated before responding, so the client gets every
 * problem at once instead of discovering them one round-trip at a time.
 */
export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const issues: FieldIssue[] = [];
    const validated: { body?: unknown; query?: unknown; params?: unknown } = {};

    for (const source of ['body', 'params', 'query'] as const) {
      const schema = schemas[source];
      if (!schema) continue;

      const result = schema.safeParse(req[source]);
      if (result.success) {
        validated[source] = result.data;
      } else {
        issues.push(...toFieldIssues(source, result.error));
      }
    }

    if (issues.length > 0) {
      return next(new ValidationError('Request validation failed', issues));
    }

    req.validated = validated;
    return next();
  };
}

/**
 * Typed accessor for values produced by validate(). The cast is safe because
 * the route's schema and the type parameter are declared side by side.
 */
export function validated<T extends { body?: unknown; query?: unknown; params?: unknown }>(
  req: Request,
): T {
  return (req.validated ?? {}) as T;
}
