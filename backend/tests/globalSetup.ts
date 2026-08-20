/**
 * Brings the test database up to date once per `jest` run.
 *
 * `migrate deploy` only applies committed migrations — it never generates or
 * resets anything — so this is safe to run repeatedly.
 */
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import dotenv from 'dotenv';
import { withTestDatabase } from './setupEnv';

export default function globalSetup(): void {
  dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

  const databaseUrl = process.env.TEST_DATABASE_URL ?? withTestDatabase(process.env.DATABASE_URL);

  // Invoke Prisma's JS entrypoint with the current Node binary rather than the
  // `npx` wrapper: on Windows, spawning a .cmd without a shell fails with
  // EINVAL, and spawning *with* a shell is deprecated. This sidesteps both and
  // is measurably faster than going through npx.
  const prismaCli = require.resolve('prisma/build/index.js');

  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'ignore',
  });
}
