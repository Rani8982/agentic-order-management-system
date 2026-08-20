import { getTool } from './tools';
import { logger } from '../lib/logger';
import type { AgentTool } from './types';

export type GuardrailDecision =
  | { action: 'execute'; tool: AgentTool<never>; input: unknown }
  | { action: 'confirm'; tool: AgentTool<never>; input: unknown; summary: string }
  | { action: 'reject'; reason: string };

/**
 * Everything the model asks for passes through here before anything happens.
 *
 * Three checks, in order:
 *   1. The tool must exist in the registry — no dynamic dispatch.
 *   2. The arguments must satisfy the tool's Zod schema. Models do occasionally
 *      emit a wrong shape; that becomes a normal tool error the model can
 *      recover from, never a malformed database call.
 *   3. Tools flagged requiresConfirmation stop here and wait for the user,
 *      unless this call is the already-approved one.
 */
export function evaluateToolCall(
  name: string,
  rawInput: unknown,
  options: { confirmed?: boolean } = {},
): GuardrailDecision {
  const tool = getTool(name);

  if (!tool) {
    logger.warn('Agent requested an unknown tool', { tool: name });
    return {
      action: 'reject',
      reason: `Unknown tool "${name}". Available tools are listed in your instructions.`,
    };
  }

  const parsed = tool.inputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');

    logger.warn('Agent tool call failed validation', { tool: name, issues });
    return {
      action: 'reject',
      reason: `Invalid arguments for ${name}: ${issues}. Fix the arguments and try again.`,
    };
  }

  const input = parsed.data;

  if (tool.requiresConfirmation && !options.confirmed) {
    return {
      action: 'confirm',
      tool,
      input,
      summary: tool.summarize?.(input as never) ?? `Run ${tool.name}`,
    };
  }

  return { action: 'execute', tool, input };
}
