import type Anthropic from '@anthropic-ai/sdk';
import type { AgentMessage, Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { AgentProviderError, NotFoundError } from '../lib/errors';
import { SYSTEM_PROMPT } from './systemPrompt';
import { evaluateToolCall } from './guardrails';
import { getProvider } from './provider';
import { getTool, toAnthropicTools } from './tools';
import type { AgentContext, AgentReply, AgentStep, PendingAction } from './types';

export interface ChatParams {
  user: { id: string; role: Role };
  conversationId?: string;
  message?: string;
  /** Answer to a previously returned pendingAction. */
  confirm?: { toolUseId: string; approved: boolean };
}

// ───────────────────────────── Conversations ─────────────────────────────

async function resolveConversation(userId: string, conversationId?: string) {
  if (!conversationId) {
    return prisma.conversation.create({ data: { userId } });
  }

  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });

  // A 404 rather than a 403 — no probing for other people's conversations.
  if (!conversation || conversation.userId !== userId) {
    throw new NotFoundError('Conversation');
  }

  return conversation;
}

export async function listConversations(userId: string) {
  return prisma.conversation.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    take: 50,
    select: { id: true, title: true, createdAt: true, updatedAt: true },
  });
}

export async function getConversation(userId: string, conversationId: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });

  if (!conversation || conversation.userId !== userId) {
    throw new NotFoundError('Conversation');
  }

  return conversation;
}

export async function deleteConversation(userId: string, conversationId: string): Promise<void> {
  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conversation || conversation.userId !== userId) {
    throw new NotFoundError('Conversation');
  }
  await prisma.conversation.delete({ where: { id: conversationId } });
}

// ─────────────────────────── Transcript mapping ──────────────────────────

/**
 * Rebuilds the provider-facing transcript from persisted rows.
 *
 * Consecutive TOOL rows are collapsed into a single user message: the API
 * requires every tool_result for one assistant turn to arrive together, and
 * splitting them teaches the model to stop making parallel calls.
 */
export function toProviderMessages(rows: AgentMessage[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  let pendingResults: Anthropic.ToolResultBlockParam[] = [];

  const flush = (): void => {
    if (pendingResults.length > 0) {
      out.push({ role: 'user', content: pendingResults });
      pendingResults = [];
    }
  };

  for (const row of rows) {
    if (row.role === 'TOOL') {
      const meta = row.toolResult as { toolUseId?: string; output?: unknown } | null;
      if (!meta?.toolUseId) continue;

      pendingResults.push({
        type: 'tool_result',
        tool_use_id: meta.toolUseId,
        content: JSON.stringify(meta.output ?? {}),
        ...(row.isError ? { is_error: true } : {}),
      });
      continue;
    }

    flush();

    if (row.role === 'USER') {
      if (row.content.trim()) out.push({ role: 'user', content: row.content });
      continue;
    }

    const blocks = row.toolCalls as unknown as Anthropic.ContentBlockParam[] | null;
    if (Array.isArray(blocks) && blocks.length > 0) {
      out.push({ role: 'assistant', content: blocks });
    } else if (row.content.trim()) {
      out.push({ role: 'assistant', content: row.content });
    }
  }

  flush();
  return out;
}

interface PendingToolUse {
  toolUseId: string;
  name: string;
  input: unknown;
}

/**
 * A tool_use block with no matching tool_result yet — i.e. an action still
 * waiting on the customer's yes/no.
 */
export function findPendingToolUse(rows: AgentMessage[]): PendingToolUse | null {
  const answered = new Set<string>();

  for (const row of rows) {
    if (row.role !== 'TOOL') continue;
    const meta = row.toolResult as { toolUseId?: string } | null;
    if (meta?.toolUseId) answered.add(meta.toolUseId);
  }

  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (!row || row.role !== 'ASSISTANT') continue;

    const blocks = row.toolCalls as unknown as Anthropic.ContentBlockParam[] | null;
    if (!Array.isArray(blocks)) continue;

    for (const block of blocks) {
      if (block.type === 'tool_use' && !answered.has(block.id)) {
        return { toolUseId: block.id, name: block.name, input: block.input };
      }
    }
  }

  return null;
}

// ───────────────────────────── Persistence ───────────────────────────────

async function recordToolResult(
  conversationId: string,
  toolUseId: string,
  toolName: string,
  output: unknown,
  isError: boolean,
): Promise<void> {
  await prisma.agentMessage.create({
    data: {
      conversationId,
      role: 'TOOL',
      content: '',
      toolName,
      toolResult: { toolUseId, output } as never,
      isError,
    },
  });
}

async function runTool(
  toolName: string,
  input: unknown,
  ctx: AgentContext,
): Promise<{ output: unknown; isError: boolean; durationMs: number }> {
  const startedAt = Date.now();
  const tool = getTool(toolName);

  if (!tool) {
    return {
      output: { error: `Unknown tool "${toolName}"` },
      isError: true,
      durationMs: Date.now() - startedAt,
    };
  }

  try {
    const output = await tool.execute(input as never, ctx);
    return { output, isError: false, durationMs: Date.now() - startedAt };
  } catch (err) {
    // A tool blowing up is reported back to the model as a failed tool result
    // rather than aborting the turn, so it can apologise or try something else.
    logger.error('Agent tool threw', {
      tool: toolName,
      error: err instanceof Error ? err.message : String(err),
    });

    return {
      output: {
        error: 'The tool failed unexpectedly. Tell the customer and suggest trying again shortly.',
      },
      isError: true,
      durationMs: Date.now() - startedAt,
    };
  }
}

// ──────────────────────────────── Chat ───────────────────────────────────

const FALLBACK_MESSAGE =
  "I'm having trouble reaching my reasoning service right now, so I can't help with that this " +
  'moment. You can still browse the catalog and manage your orders from the dashboard — ' +
  'please try the assistant again shortly.';

/**
 * Runs one customer turn to completion.
 *
 * The loop is: ask the model → validate what it wants → run it (or pause for
 * confirmation) → feed the result back → repeat, bounded by AGENT_MAX_STEPS.
 */
export async function chat(params: ChatParams): Promise<AgentReply> {
  const conversation = await resolveConversation(params.user.id, params.conversationId);

  const ctx: AgentContext = {
    userId: params.user.id,
    role: params.user.role,
    conversationId: conversation.id,
  };

  const provider = getProvider();
  const steps: AgentStep[] = [];

  let rows = await prisma.agentMessage.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: 'asc' },
  });

  // ── Resolve anything still awaiting the customer ───────────────────────
  const pending = findPendingToolUse(rows);

  if (pending) {
    if (params.confirm?.toolUseId === pending.toolUseId) {
      if (params.confirm.approved) {
        const decision = evaluateToolCall(pending.name, pending.input, { confirmed: true });

        if (decision.action === 'execute') {
          const result = await runTool(pending.name, decision.input, ctx);
          await recordToolResult(
            conversation.id,
            pending.toolUseId,
            pending.name,
            result.output,
            result.isError,
          );
          steps.push({
            type: 'tool_call',
            tool: pending.name,
            input: decision.input,
            output: result.output,
            isError: result.isError,
            durationMs: result.durationMs,
          });
        } else {
          const reason = decision.action === 'reject' ? decision.reason : 'Action not permitted';
          await recordToolResult(
            conversation.id,
            pending.toolUseId,
            pending.name,
            { error: reason },
            true,
          );
        }
      } else {
        await recordToolResult(
          conversation.id,
          pending.toolUseId,
          pending.name,
          {
            declined: true,
            message:
              'The customer declined this action. Do not retry it; ask what they would like instead.',
          },
          false,
        );
      }
    } else {
      // The customer moved on without answering. Close the loop so the
      // transcript stays valid — every tool_use must get a tool_result.
      await recordToolResult(
        conversation.id,
        pending.toolUseId,
        pending.name,
        {
          declined: true,
          message: 'The customer did not confirm this action and has moved on. Do not retry it.',
        },
        false,
      );
    }

    rows = await prisma.agentMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'asc' },
    });
  }

  // ── Record the new customer message ────────────────────────────────────
  if (params.message?.trim()) {
    const created = await prisma.agentMessage.create({
      data: { conversationId: conversation.id, role: 'USER', content: params.message.trim() },
    });
    rows = [...rows, created];

    if (rows.filter((row) => row.role === 'USER').length === 1) {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { title: params.message.trim().slice(0, 60) },
      });
    }
  }

  if (rows.length === 0) {
    throw new NotFoundError('Message');
  }

  const tools = toAnthropicTools();
  let lastText = '';

  // ── plan → act → observe ───────────────────────────────────────────────
  for (let step = 0; step < env.AGENT_MAX_STEPS; step += 1) {
    const messages = toProviderMessages(rows);

    let turn;
    try {
      turn = await provider.createTurn({ system: SYSTEM_PROMPT, messages, tools });
    } catch (err) {
      if (err instanceof AgentProviderError) {
        logger.warn('Agent degraded to fallback response', { conversationId: conversation.id });

        await prisma.agentMessage.create({
          data: {
            conversationId: conversation.id,
            role: 'ASSISTANT',
            content: FALLBACK_MESSAGE,
            isError: true,
          },
        });

        return {
          conversationId: conversation.id,
          status: 'complete',
          message: FALLBACK_MESSAGE,
          steps,
          provider: provider.name,
          degraded: true,
        };
      }
      throw err;
    }

    const assistantRow = await prisma.agentMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'ASSISTANT',
        content: turn.text,
        toolCalls: (turn.content as unknown as never) ?? undefined,
      },
    });
    rows = [...rows, assistantRow];

    if (turn.text) lastText = turn.text;

    if (turn.toolCalls.length === 0) {
      await touchConversation(conversation.id);
      return {
        conversationId: conversation.id,
        status: 'complete',
        message: lastText || "I'm not sure how to help with that. Could you rephrase?",
        steps,
        provider: provider.name,
      };
    }

    // Run everything that is allowed; remember the first thing that isn't.
    let confirmationNeeded: PendingAction | null = null;

    for (const call of turn.toolCalls) {
      const decision = evaluateToolCall(call.name, call.input);

      if (decision.action === 'reject') {
        await recordToolResult(
          conversation.id,
          call.id,
          call.name,
          { error: decision.reason },
          true,
        );
        steps.push({
          type: 'tool_call',
          tool: call.name,
          input: call.input,
          output: { error: decision.reason },
          isError: true,
          durationMs: 0,
        });
        continue;
      }

      if (decision.action === 'confirm') {
        // Leave this one unanswered — the next request resolves it.
        confirmationNeeded ??= {
          toolUseId: call.id,
          tool: call.name,
          input: decision.input,
          summary: decision.summary,
        };
        continue;
      }

      const result = await runTool(call.name, decision.input, ctx);
      await recordToolResult(conversation.id, call.id, call.name, result.output, result.isError);
      steps.push({
        type: 'tool_call',
        tool: call.name,
        input: decision.input,
        output: result.output,
        isError: result.isError,
        durationMs: result.durationMs,
      });
    }

    if (confirmationNeeded) {
      await touchConversation(conversation.id);
      return {
        conversationId: conversation.id,
        status: 'confirmation_required',
        message: lastText || `Just to confirm: ${confirmationNeeded.summary}?`,
        steps,
        pendingAction: confirmationNeeded,
        provider: provider.name,
      };
    }

    rows = await prisma.agentMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'asc' },
    });
  }

  // Budget exhausted — stop rather than loop forever on the customer's dime.
  logger.warn('Agent hit the step limit', {
    conversationId: conversation.id,
    maxSteps: env.AGENT_MAX_STEPS,
  });
  await touchConversation(conversation.id);

  return {
    conversationId: conversation.id,
    status: 'max_steps_reached',
    message:
      lastText ||
      'That turned out to be more involved than I could work through in one go. Could you break it into smaller steps?',
    steps,
    provider: provider.name,
  };
}

async function touchConversation(id: string): Promise<void> {
  await prisma.conversation.update({ where: { id }, data: { updatedAt: new Date() } });
}
