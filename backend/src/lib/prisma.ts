import { PrismaClient } from '@prisma/client';
import { env, isProduction, isTest } from '../config/env';

/**
 * A single PrismaClient for the process. In dev, `tsx watch` reloads modules
 * on every save, which would otherwise leak a new connection pool each time —
 * so the instance is cached on globalThis.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: isProduction || isTest ? ['error'] : ['warn', 'error'],
    datasources: { db: { url: env.DATABASE_URL } },
  });

if (!isProduction) {
  globalForPrisma.prisma = prisma;
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}
