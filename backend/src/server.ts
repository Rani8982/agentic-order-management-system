import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { disconnectPrisma } from './lib/prisma';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(`SmartCart API listening on http://localhost:${env.PORT}`, {
    env: env.NODE_ENV,
    agentProvider: env.AGENT_PROVIDER,
  });
});

/** Finish in-flight requests, then close the database pool. */
async function shutdown(signal: string): Promise<void> {
  logger.info(`Received ${signal}, shutting down`);

  server.close(async () => {
    await disconnectPrisma();
    logger.info('Shutdown complete');
    process.exit(0);
  });

  // Don't hang forever on a stuck connection.
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { reason: String(reason) });
});
