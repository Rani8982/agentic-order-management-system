/**
 * Runs before any module under test is imported.
 *
 * Tests must never touch the development database, so DATABASE_URL is
 * rewritten to a dedicated `<database>_test` before src/config/env.ts loads.
 * dotenv does not override variables that are already set, which is what makes
 * this work.
 */
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

process.env.NODE_ENV = 'test';
process.env.SILENT_LOGS = 'true';
process.env.AGENT_PROVIDER = 'mock';
process.env.JWT_SECRET ??= 'test-only-secret-that-is-definitely-long-enough-32';

/** postgresql://…/smartcart → postgresql://…/smartcart_test */
export function withTestDatabase(url: string | undefined): string {
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. Copy backend/.env.example to backend/.env before running tests.',
    );
  }

  const parsed = new URL(url);
  const name = parsed.pathname.replace(/^\//, '');

  if (name.endsWith('_test')) return url;

  parsed.pathname = `/${name}_test`;
  return parsed.toString();
}

process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? withTestDatabase(process.env.DATABASE_URL);
