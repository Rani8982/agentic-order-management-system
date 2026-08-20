import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { Prisma } from '@prisma/client';
import { AppError, NotFoundError } from '../lib/errors';
import { logger } from '../lib/logger';
import { isProduction } from '../config/env';

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

/** Attaches a correlation id so a client-reported error can be found in the logs. */
export const requestId: RequestHandler = (req, res, next) => {
  const id = req.header('x-request-id') ?? crypto.randomUUID();
  req.requestId = id;
  res.setHeader('x-request-id', id);
  next();
};

/** Terminal 404 for unmatched routes. Registered after all other routes. */
export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl}`));
};

/**
 * express.json() rejects unparseable or oversized bodies by throwing a
 * SyntaxError carrying an HTTP status. Without this these surface as a
 * generic 500, which misleads clients into retrying a request that can
 * never succeed.
 */
function fromBodyParserError(err: unknown): AppError | null {
  if (typeof err !== 'object' || err === null) return null;

  const candidate = err as { type?: string; status?: number; statusCode?: number };
  const status = candidate.status ?? candidate.statusCode;

  switch (candidate.type) {
    case 'entity.parse.failed':
      return new AppError('Request body is not valid JSON', 400, 'MALFORMED_JSON');
    case 'entity.too.large':
      return new AppError('Request body is too large', 413, 'PAYLOAD_TOO_LARGE');
    case 'encoding.unsupported':
      return new AppError('Unsupported content encoding', 415, 'UNSUPPORTED_ENCODING');
    default:
      break;
  }

  // Any other error that already declares a 4xx status is trustworthy enough.
  if (err instanceof SyntaxError && status && status >= 400 && status < 500) {
    return new AppError('Request body could not be parsed', status, 'BAD_REQUEST');
  }

  return null;
}

/**
 * Translates known Prisma failures into AppErrors so callers get a meaningful
 * status instead of a blanket 500.
 */
function fromPrismaError(err: unknown): AppError | null {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2002': {
        const target = (err.meta?.target as string[] | undefined)?.join(', ') ?? 'field';
        return new AppError(
          `A record with that ${target} already exists`,
          409,
          'DUPLICATE_RECORD',
          {
            target,
          },
        );
      }
      case 'P2025':
        return new AppError('The requested record does not exist', 404, 'NOT_FOUND');
      case 'P2003':
        return new AppError('Referenced record does not exist', 400, 'FOREIGN_KEY_VIOLATION');
      default:
        return null;
    }
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    return new AppError('Database is unavailable', 503, 'DATABASE_UNAVAILABLE');
  }

  if (err instanceof Prisma.PrismaClientValidationError) {
    return new AppError('Invalid database query', 400, 'BAD_REQUEST');
  }

  return null;
}

/**
 * Central error middleware. Every thrown/rejected error in the app lands here.
 * Express 5 forwards async rejections automatically, so route handlers do not
 * need a try/catch or an asyncHandler wrapper.
 */
export const errorHandler: ErrorRequestHandler = (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  // Delegate to Express's default handler if the response is already streaming.
  if (res.headersSent) {
    return next(err);
  }

  const appError =
    err instanceof AppError ? err : (fromBodyParserError(err) ?? fromPrismaError(err));

  if (appError) {
    if (appError.statusCode >= 500) {
      logger.error(appError.message, { code: appError.code, requestId: req.requestId });
    } else {
      logger.warn(appError.message, {
        code: appError.code,
        status: appError.statusCode,
        path: req.originalUrl,
        requestId: req.requestId,
      });
    }

    const body: ErrorBody = {
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details !== undefined ? { details: appError.details } : {}),
        ...(req.requestId ? { requestId: req.requestId } : {}),
      },
    };
    return res.status(appError.statusCode).json(body);
  }

  // Unexpected: log everything, tell the client nothing.
  logger.error('Unhandled error', {
    requestId: req.requestId,
    path: req.originalUrl,
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });

  const body: ErrorBody = {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      ...(isProduction ? {} : { details: err instanceof Error ? err.message : String(err) }),
      ...(req.requestId ? { requestId: req.requestId } : {}),
    },
  };
  return res.status(500).json(body);
};
