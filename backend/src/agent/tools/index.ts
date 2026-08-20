import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import type { AgentTool } from '../types';
import { searchProducts } from './searchProducts';
import { checkStock } from './checkStock';
import { placeOrder } from './placeOrder';
import { getOrderStatus } from './getOrderStatus';
import { cancelOrder } from './cancelOrder';
import { recommendProducts } from './recommendProducts';

/**
 * The agent's entire capability surface. Anything not in this list simply
 * cannot be done by the model — there is no dynamic dispatch or eval anywhere.
 *
 * Order is fixed so the serialized tool block stays byte-identical between
 * requests, which keeps prompt caching effective.
 */
export const AGENT_TOOLS: readonly AgentTool<never>[] = [
  searchProducts,
  checkStock,
  getOrderStatus,
  recommendProducts,
  placeOrder,
  cancelOrder,
] as unknown as readonly AgentTool<never>[];

const TOOL_BY_NAME = new Map<string, AgentTool<never>>(
  AGENT_TOOLS.map((tool) => [tool.name, tool]),
);

export function getTool(name: string): AgentTool<never> | undefined {
  return TOOL_BY_NAME.get(name);
}

/**
 * Converts the registry to Anthropic tool definitions. The JSON Schema is
 * derived from the same Zod schema used to validate the model's arguments, so
 * what the model is told and what the server enforces cannot drift.
 */
export function toAnthropicTools(): Anthropic.Tool[] {
  return AGENT_TOOLS.map((tool) => {
    const schema = z.toJSONSchema(tool.inputSchema, { io: 'input' }) as Record<string, unknown>;
    // Anthropic requires the top-level schema to be an object type.
    delete schema.$schema;

    return {
      name: tool.name,
      description: tool.description,
      input_schema: schema as Anthropic.Tool.InputSchema,
    };
  });
}

export { searchProducts, checkStock, placeOrder, getOrderStatus, cancelOrder, recommendProducts };
