import Anthropic from '@anthropic-ai/sdk';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { AgentProviderError, RateLimitError } from '../../lib/errors';
import type { AgentProvider, ProviderRequest, ProviderTurn } from '../types';

/**
 * The real Claude-backed provider.
 *
 * Thinking is left at its default (adaptive on Claude Opus 5), and the raw
 * assistant content blocks are returned untouched so the caller can replay
 * them verbatim on the next request — required for thinking blocks.
 */
export function createClaudeProvider(): AgentProvider {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

  return {
    name: 'claude',

    async createTurn({ system, messages, tools }: ProviderRequest): Promise<ProviderTurn> {
      try {
        const response = await client.messages.create({
          model: env.ANTHROPIC_MODEL,
          max_tokens: env.AGENT_MAX_TOKENS,
          // A cache breakpoint on the system prompt; the tool block in front of
          // it is stable too. Below ~1024 tokens the API simply won't cache,
          // which is harmless.
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          tools,
          messages,
        });

        if (response.stop_reason === 'refusal') {
          // stop_details is not typed in @anthropic-ai/sdk 0.72.x, so the
          // refusal category is not surfaced here.
          logger.warn('Claude declined the request');
          return {
            text: "I'm not able to help with that request. Is there something about your SmartCart order or our products I can help with instead?",
            content: [],
            toolCalls: [],
            stopReason: 'refusal',
          };
        }

        const text = response.content
          .filter((block): block is Anthropic.TextBlock => block.type === 'text')
          .map((block) => block.text)
          .join('\n')
          .trim();

        const toolCalls = response.content
          .filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use')
          .map((block) => ({ id: block.id, name: block.name, input: block.input }));

        return {
          text,
          content: response.content as unknown as Anthropic.ContentBlockParam[],
          toolCalls,
          stopReason: response.stop_reason,
          usage: {
            inputTokens: response.usage.input_tokens,
            outputTokens: response.usage.output_tokens,
          },
        };
      } catch (err) {
        throw translateError(err);
      }
    },
  };
}

/** Maps SDK exceptions onto the app's error types. */
function translateError(err: unknown): Error {
  if (err instanceof Anthropic.AuthenticationError) {
    logger.error('Anthropic rejected the API key');
    return new AgentProviderError('The AI assistant is misconfigured. Please contact support.');
  }

  if (err instanceof Anthropic.RateLimitError) {
    logger.warn('Anthropic rate limit hit');
    return new RateLimitError('The assistant is busy right now — please try again in a moment.');
  }

  if (err instanceof Anthropic.APIConnectionError) {
    logger.error('Could not reach the Anthropic API', { message: err.message });
    return new AgentProviderError('Could not reach the AI service. Please try again.');
  }

  if (err instanceof Anthropic.APIError) {
    logger.error('Anthropic API error', { status: err.status, message: err.message });
    return new AgentProviderError('The AI service returned an error. Please try again.');
  }

  return err instanceof Error ? err : new Error(String(err));
}
