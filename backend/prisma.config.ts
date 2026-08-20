import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });
import { defineConfig } from 'prisma/config';

/**
 * Replaces the deprecated `package.json#prisma` block (removed in Prisma 7).
 *
 * Note: when a config file is present Prisma no longer auto-loads .env, hence
 * the explicit `dotenv/config` import above — without it DATABASE_URL is
 * undefined for every CLI command.
 */
export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: {
    seed: 'tsx prisma/seed.ts',
  },
});
