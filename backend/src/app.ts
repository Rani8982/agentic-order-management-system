import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { corsOrigins } from './config/env';
import { apiRouter } from './routes';
import { requestId, errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { apiLimiter } from './middleware/rateLimit';
import { prisma } from './lib/prisma';
import { ForbiddenError } from './lib/errors';

export function createApp(): Express {
  const app = express();

  // Behind Render/Railway/Vercel proxies, trust the first hop so req.ip is the
  // real client address (rate limiting keys on it).
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        // Non-browser clients (curl, Postman, server-to-server) send no Origin.
        if (!origin || corsOrigins.includes(origin)) return callback(null, true);
        // An AppError so this surfaces as a clean 403, not a 500.
        return callback(new ForbiddenError(`Origin ${origin} is not allowed by CORS`));
      },
      credentials: false,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(requestId);
  app.use(requestLogger);

  /** Liveness + database reachability, for platform health checks. */
  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', database: 'connected', timestamp: new Date().toISOString() });
    } catch {
      res
        .status(503)
        .json({ status: 'degraded', database: 'unreachable', timestamp: new Date().toISOString() });
    }
  });

  app.use('/api', apiLimiter, apiRouter);

  // Order matters: 404 for anything unmatched, then the central error handler.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
