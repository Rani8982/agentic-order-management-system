import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import type { AgentProvider } from '../types';
import { createClaudeProvider } from './claude';
import { createMockProvider } from './mock';

let cached: AgentProvider | null = null;

/**
 * Chooses the provider from configuration once per process.
 *
 * The mock provider is the default so the repo runs end to end with no API
 * key; set AGENT_PROVIDER=claude (plus ANTHROPIC_API_KEY) for real inference.
 */
export function getProvider(): AgentProvider {
  if (cached) return cached;

  cached = env.AGENT_PROVIDER === 'claude' ? createClaudeProvider() : createMockProvider();
  logger.info(`Agent provider: ${cached.name}`, {
    ...(cached.name === 'claude' ? { model: env.ANTHROPIC_MODEL } : {}),
  });

  return cached;
}

/** Test helper — forces the next getProvider() call to rebuild. */
export function resetProvider(): void {
  cached = null;
}

export { createClaudeProvider, createMockProvider };
