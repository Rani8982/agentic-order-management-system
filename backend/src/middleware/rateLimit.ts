import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Request } from 'express';
import { env, isTest } from '../config/env';
import { RateLimitError } from '../lib/errors';

/**
 * Limits are keyed by user id when authenticated, falling back to IP.
 * ipKeyGenerator normalises IPv6 addresses to a /64 prefix so a single client
 * cannot trivially rotate through its own address space.
 */
function keyByUserOrIp(req: Request): string {
  return req.user?.id ?? ipKeyGenerator(req.ip ?? '');
}

const shared = {
  standardHeaders: 'draft-8' as const,
  legacyHeaders: false,
  // Tests assert on business behaviour, not throttling.
  skip: () => isTest,
  handler: () => {
    throw new RateLimitError();
  },
};

/** Broad protection for the whole API surface. */
export const apiLimiter = rateLimit({
  ...shared,
  windowMs: 15 * 60 * 1000,
  limit: 300,
  keyGenerator: keyByUserOrIp,
});

/** Tight limit on credential endpoints to blunt password guessing. */
export const authLimiter = rateLimit({
  ...shared,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req: Request) => ipKeyGenerator(req.ip ?? ''),
  handler: () => {
    throw new RateLimitError('Too many authentication attempts, try again in a few minutes');
  },
});

/**
 * The agent endpoint is the expensive one — every call can fan out into
 * several LLM requests — so it gets its own per-user budget.
 */
export const agentLimiter = rateLimit({
  ...shared,
  windowMs: env.AGENT_RATE_LIMIT_WINDOW_MS,
  limit: env.AGENT_RATE_LIMIT_MAX,
  keyGenerator: keyByUserOrIp,
  handler: () => {
    throw new RateLimitError(
      `The assistant is limited to ${env.AGENT_RATE_LIMIT_MAX} messages per ` +
        `${Math.round(env.AGENT_RATE_LIMIT_WINDOW_MS / 1000)}s. Please wait a moment.`,
    );
  },
});
