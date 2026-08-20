import type { RequestHandler } from 'express';
import { logger } from '../lib/logger';

/** One line per completed request, with duration. */
export const requestLogger: RequestHandler = (req, res, next) => {
  const startedAt = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const meta = {
      status: res.statusCode,
      durationMs: Math.round(durationMs * 10) / 10,
      requestId: req.requestId,
    };
    const line = `${req.method} ${req.originalUrl}`;

    if (res.statusCode >= 500) logger.error(line, meta);
    else if (res.statusCode >= 400) logger.warn(line, meta);
    else logger.info(line, meta);
  });

  next();
};
