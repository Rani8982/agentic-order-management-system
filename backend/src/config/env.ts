import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Resolve .env relative to this file, not the working directory, so the app
// behaves the same whether it's started from ./backend (tsx) or the repo
// root (`node backend/dist/server.js`).
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const booleanish = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),

    /** Comma-separated list of allowed browser origins. */
    CORS_ORIGIN: z.string().default('http://localhost:5173'),

    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_EXPIRES_IN: z.string().default('7d'),
    BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),

    AGENT_PROVIDER: z.enum(['claude', 'mock']).default('mock'),
    ANTHROPIC_API_KEY: z.string().optional(),
    ANTHROPIC_MODEL: z.string().default('claude-opus-5'),
    AGENT_MAX_STEPS: z.coerce.number().int().min(1).max(20).default(8),
    AGENT_MAX_TOKENS: z.coerce.number().int().min(256).max(64000).default(4096),
    AGENT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    AGENT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),

    LOW_STOCK_THRESHOLD: z.coerce.number().int().min(0).default(10),

    /** Set by the test harness to silence request logging. */
    SILENT_LOGS: booleanish.default(false),
  })
  // A "claude" provider with no key would fail on the first chat request;
  // catch it at boot instead.
  .refine((cfg) => cfg.AGENT_PROVIDER !== 'claude' || Boolean(cfg.ANTHROPIC_API_KEY), {
    message: 'ANTHROPIC_API_KEY is required when AGENT_PROVIDER="claude"',
    path: ['ANTHROPIC_API_KEY'],
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  • ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n');
  // Fail fast and loudly — a half-configured server is worse than no server.
  console.error(`\n✖ Invalid environment configuration:\n${details}\n`);
  console.error('Copy backend/.env.example to backend/.env and fill in the values.\n');
  process.exit(1);
}

export const env = parsed.data;

export const corsOrigins = env.CORS_ORIGIN.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
