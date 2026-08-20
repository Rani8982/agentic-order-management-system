import type Anthropic from '@anthropic-ai/sdk';
import type { Role } from '@prisma/client';
import type { ZodType } from 'zod';

/** Who the agent is acting on behalf of. Tools never widen this. */
export interface AgentContext {
  userId: string;
  role: Role;
  conversationId: string;
}

/**
 * A tool the model may call. `inputSchema` is the single source of truth: it
 * validates what the model sends AND is converted to the JSON Schema the model
 * sees, so the two can never drift apart.
 */
export interface AgentTool<TInput = unknown, TOutput = unknown> {
  name: string;
  description: string;
  inputSchema: ZodType<TInput>;
  /**
   * When true the agent stops and asks the user before executing. Used for
   * actions that spend money or destroy state.
   */
  requiresConfirmation: boolean;
  /** Human-readable one-liner shown in the confirmation prompt. */
  summarize?: (input: TInput) => string;
  execute: (input: TInput, ctx: AgentContext) => Promise<TOutput>;
}

/** What a provider returns for a single model turn. */
export interface ProviderTurn {
  /** Concatenated text blocks, for display. */
  text: string;
  /** Raw content blocks, replayed verbatim on the next request. */
  content: Anthropic.ContentBlockParam[];
  toolCalls: { id: string; name: string; input: unknown }[];
  stopReason: string | null;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface ProviderRequest {
  system: string;
  messages: Anthropic.MessageParam[];
  tools: Anthropic.Tool[];
}

export interface AgentProvider {
  readonly name: 'claude' | 'mock';
  createTurn(request: ProviderRequest): Promise<ProviderTurn>;
}

/** A tool call awaiting the user's yes/no. */
export interface PendingAction {
  toolUseId: string;
  tool: string;
  input: unknown;
  summary: string;
}

/** One step of the plan → act → observe trace, surfaced to the UI. */
export interface AgentStep {
  type: 'tool_call';
  tool: string;
  input: unknown;
  output: unknown;
  isError: boolean;
  durationMs: number;
}

export type AgentReplyStatus = 'complete' | 'confirmation_required' | 'max_steps_reached';

export interface AgentReply {
  conversationId: string;
  status: AgentReplyStatus;
  message: string;
  steps: AgentStep[];
  pendingAction?: PendingAction;
  provider: string;
  /** True when the LLM failed and a degraded fallback answer was returned. */
  degraded?: boolean;
}
