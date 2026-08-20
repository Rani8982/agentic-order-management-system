import type Anthropic from '@anthropic-ai/sdk';
import type { AgentProvider, ProviderRequest, ProviderTurn } from '../types';

/**
 * A scripted stand-in for Claude.
 *
 * This is NOT a language model — it is a small keyword planner that emits the
 * same tool_use blocks a real model would, so the whole agent pipeline
 * (guardrails, confirmation gate, persistence, the UI) can be demoed and
 * tested with no API key and no spend. Set AGENT_PROVIDER=claude for the
 * real thing.
 *
 * It is deliberately deterministic: given the same conversation it always
 * produces the same plan, which makes it usable as a test fixture.
 */
export function createMockProvider(): AgentProvider {
  return {
    name: 'mock',
    async createTurn(request: ProviderRequest): Promise<ProviderTurn> {
      return planTurn(request);
    },
  };
}

interface ObservedResult {
  name: string;
  data: Record<string, unknown>;
}

/** Text of the most recent real user message (ignoring tool_result turns). */
function lastUserText(messages: Anthropic.MessageParam[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message || message.role !== 'user') continue;

    if (typeof message.content === 'string') return message.content;

    const text = message.content
      .filter((block): block is Anthropic.TextBlockParam => block.type === 'text')
      .map((block) => block.text)
      .join(' ');

    if (text.trim()) return text;
  }
  return '';
}

/**
 * Walks the transcript pairing tool_use ids with their tool_result payloads,
 * so the planner can see what it has already learned this turn.
 */
function observedResults(messages: Anthropic.MessageParam[]): ObservedResult[] {
  const nameById = new Map<string, string>();
  const results: ObservedResult[] = [];

  for (const message of messages) {
    if (typeof message.content === 'string') continue;

    for (const block of message.content) {
      if (block.type === 'tool_use') {
        nameById.set(block.id, block.name);
      } else if (block.type === 'tool_result') {
        const name = nameById.get(block.tool_use_id) ?? 'unknown';
        results.push({ name, data: parseToolResult(block) });
      }
    }
  }

  return results;
}

function parseToolResult(block: Anthropic.ToolResultBlockParam): Record<string, unknown> {
  const { content } = block;
  const raw =
    typeof content === 'string'
      ? content
      : (content ?? [])
          .filter((part): part is Anthropic.TextBlockParam => part.type === 'text')
          .map((part) => part.text)
          .join('');

  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const ORDER_REF = /SC-\d{6}-[A-Z0-9]{6}/i;

interface Intents {
  order: boolean;
  status: boolean;
  cancel: boolean;
  recommend: boolean;
}

/**
 * "order" is both a purchase verb and a noun for an existing order, so the
 * purchase intent requires it to be followed by a quantity or a product name.
 * Without that guard, "what is the status of my last order?" reads as a new
 * purchase and the agent searches the catalog instead of answering.
 */
function detectIntents(text: string): Intents {
  const t = text.toLowerCase();

  const refersToExistingOrder = /\b(my|the|that|this|last|latest|recent|previous)\s+order\b/.test(
    t,
  );

  const purchase =
    /\b(buy|purchase|add to cart|get me)\b/.test(t) ||
    /\border\s+(?:me\s+)?\d+/.test(t) ||
    (/\border\s+(?!status\b|number\b|history\b|id\b)[a-z]/.test(t) && !refersToExistingOrder);

  return {
    cancel: /\bcancel\b/.test(t),
    status: /(status|where is|where's|track|how is|my (?:last|latest|recent|previous) order)/.test(
      t,
    ),
    recommend: /(recommend|suggest|what should i|anything else|ideas)/.test(t),
    order: purchase,
  };
}

/** Pulls a quantity out of phrases like "2 bottles of shampoo". Defaults to 1. */
function extractQuantity(text: string): number {
  const match = /\b(\d{1,3})\b/.exec(text);
  const value = match?.[1] ? Number.parseInt(match[1], 10) : 1;
  return Number.isFinite(value) && value >= 1 && value <= 100 ? value : 1;
}

/**
 * Stop words stripped before searching. A real model extracts "shampoo" from
 * "do you have any shampoo?" on its own; this scripted planner has to be told,
 * otherwise it searches the catalog for the entire sentence and finds nothing.
 */
const NOISE_WORDS = new RegExp(
  '\\b(' +
    [
      // politeness / framing
      'please',
      'thanks',
      'thank',
      'you',
      'hi',
      'hello',
      'hey',
      // question and auxiliary verbs
      'do',
      'does',
      'did',
      'is',
      'are',
      'was',
      'were',
      'have',
      'has',
      'had',
      'can',
      'could',
      'would',
      'will',
      'shall',
      'should',
      'got',
      // pronouns / determiners
      'i',
      'me',
      'my',
      'we',
      'us',
      'our',
      'it',
      'the',
      'a',
      'an',
      'any',
      'some',
      'this',
      'that',
      'there',
      'these',
      'those',
      // shopping verbs
      'order',
      'buy',
      'purchase',
      'get',
      'need',
      'want',
      'like',
      'looking',
      'look',
      'find',
      'search',
      'show',
      'sell',
      'selling',
      'carry',
      'stock',
      // connectives / prepositions
      'and',
      'then',
      'also',
      'of',
      'for',
      'to',
      'in',
      'on',
      'with',
      'about',
      'please',
      // units and packaging
      'bottles?',
      'units?',
      'packs?',
      'boxes?',
      'pieces?',
      'items?',
    ].join('|') +
    ')\\b',
  'gi',
);

/** Best-effort product term from the ordering half of the sentence. */
function extractQuery(text: string, intents: Intents): string {
  let segment = text;

  if (intents.status || intents.cancel) {
    const parts = text.split(/\band\b|,|\bthen\b/i);
    segment = parts.find((part) => /\b(order|buy|purchase|get me|need|want)\b/i.test(part)) ?? text;
  }

  const cleaned = segment
    .replace(NOISE_WORDS, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned || text.trim();
}

type PlannedCall = { name: string; input: Record<string, unknown> } | null;

/**
 * Produces the next step given everything observed so far. Returning null
 * means "no more tools — write the final answer".
 */
function nextCall(text: string, intents: Intents, seen: ObservedResult[]): PlannedCall {
  const done = new Set(seen.map((result) => result.name));
  const resultFor = (name: string) => seen.find((result) => result.name === name)?.data;

  // 1. Ordering: search first, then order the top match.
  if (intents.order) {
    if (!done.has('search_products')) {
      return {
        name: 'search_products',
        input: { query: extractQuery(text, intents), limit: 5, inStockOnly: true },
      };
    }

    if (!done.has('place_order')) {
      const search = resultFor('search_products');
      const products = (search?.products ?? []) as { sku?: string }[];
      const sku = products[0]?.sku;

      if (sku) {
        return {
          name: 'place_order',
          input: { items: [{ sku, quantity: extractQuantity(text) }] },
        };
      }
      // No match found — fall through to the other intents.
    }
  }

  // 2. Cancelling: needs an order number, so look one up when not given.
  if (intents.cancel) {
    const explicitRef = ORDER_REF.exec(text)?.[0];

    if (!explicitRef && !done.has('get_order_status')) {
      return { name: 'get_order_status', input: {} };
    }

    if (!done.has('cancel_order')) {
      const looked = resultFor('get_order_status');
      const ref = explicitRef ?? (looked?.orderNumber as string | undefined);

      if (ref) {
        return { name: 'cancel_order', input: { orderRef: ref } };
      }
    }
  }

  // 3. Order status.
  if (intents.status && !intents.cancel && !done.has('get_order_status')) {
    const ref = ORDER_REF.exec(text)?.[0];
    return { name: 'get_order_status', input: ref ? { orderRef: ref } : {} };
  }

  // 4. Recommendations.
  if (intents.recommend && !done.has('recommend_products')) {
    return { name: 'recommend_products', input: { limit: 4 } };
  }

  // 5. Nothing else matched — treat it as a catalog search.
  if (!intents.order && !intents.status && !intents.cancel && !intents.recommend) {
    if (!done.has('search_products')) {
      return {
        name: 'search_products',
        input: { query: extractQuery(text, intents), limit: 5 },
      };
    }
  }

  return null;
}

let callCounter = 0;

function planTurn(request: ProviderRequest): ProviderTurn {
  const text = lastUserText(request.messages);
  const intents = detectIntents(text);
  const seen = observedResults(request.messages);

  const call = nextCall(text, intents, seen);

  if (call) {
    callCounter += 1;
    const id = `mock_tool_${callCounter}`;
    const preamble = describeCall(call.name);

    const content: Anthropic.ContentBlockParam[] = [
      { type: 'text', text: preamble },
      { type: 'tool_use', id, name: call.name, input: call.input },
    ];

    return {
      text: preamble,
      content,
      toolCalls: [{ id, name: call.name, input: call.input }],
      stopReason: 'tool_use',
    };
  }

  const summary = summarize(seen, text);
  return {
    text: summary,
    content: [{ type: 'text', text: summary }],
    toolCalls: [],
    stopReason: 'end_turn',
  };
}

function describeCall(name: string): string {
  switch (name) {
    case 'search_products':
      return 'Let me look that up in the catalog.';
    case 'check_stock':
      return 'Checking current stock levels.';
    case 'place_order':
      return 'I can place that order for you.';
    case 'get_order_status':
      return 'Let me pull up your order.';
    case 'cancel_order':
      return 'I can cancel that order for you.';
    case 'recommend_products':
      return 'Here are a few things you might like.';
    default:
      return 'One moment.';
  }
}

/** Composes a closing message from whatever the tools returned. */
function summarize(seen: ObservedResult[], text: string): string {
  const parts: string[] = [];

  for (const { name, data } of seen) {
    if (name === 'search_products') {
      const products = (data.products ?? []) as {
        name?: string;
        sku?: string;
        price?: number;
        stock?: number;
      }[];

      if (products.length === 0) {
        parts.push(
          `I couldn't find anything matching "${text.trim()}". Try a broader term, or ask me for a category.`,
        );
      } else if (!seen.some((r) => r.name === 'place_order')) {
        const list = products
          .slice(0, 3)
          .map((p) => `• ${p.name} (${p.sku}) — $${(p.price ?? 0).toFixed(2)}, ${p.stock} in stock`)
          .join('\n');
        parts.push(`Here's what I found:\n${list}`);
      }
    }

    if (name === 'place_order') {
      if (data.success) {
        parts.push(
          `Your order ${String(data.orderNumber)} is confirmed — $${Number(data.total ?? 0).toFixed(2)} total. It's currently PENDING and you'll get an update when it ships.`,
        );
      } else {
        const error = data.error as { message?: string } | undefined;
        parts.push(`I couldn't place that order: ${error?.message ?? 'something went wrong'}.`);
      }
    }

    if (name === 'get_order_status') {
      if (data.found) {
        const items = (data.items ?? []) as { quantity?: number; name?: string }[];
        const itemList = items.map((i) => `${i.quantity} × ${i.name}`).join(', ');
        parts.push(
          `Order ${String(data.orderNumber)} is currently ${String(data.status)} — ${itemList} ($${Number(data.total ?? 0).toFixed(2)}).`,
        );
      } else {
        parts.push(String(data.reason ?? "I couldn't find that order."));
      }
    }

    if (name === 'cancel_order') {
      if (data.success) {
        parts.push(
          `Order ${String(data.orderNumber)} is cancelled and the items are back in stock.`,
        );
      } else {
        const error = data.error as { message?: string } | undefined;
        parts.push(`I couldn't cancel that order: ${error?.message ?? 'something went wrong'}.`);
      }
    }

    if (name === 'recommend_products') {
      const recs = (data.recommendations ?? []) as {
        name?: string;
        sku?: string;
        price?: number;
      }[];
      if (recs.length > 0) {
        const list = recs
          .map((r) => `• ${r.name} (${r.sku}) — $${(r.price ?? 0).toFixed(2)}`)
          .join('\n');
        parts.push(`Based on ${String(data.basis ?? 'our catalog')}:\n${list}`);
      }
    }
  }

  if (parts.length === 0) {
    return "I can search our catalog, place an order, check an order's status, cancel an order, or suggest products. What would you like to do?";
  }

  return parts.join('\n\n');
}

/** Test helper — keeps generated tool_use ids predictable across cases. */
export function resetMockProviderState(): void {
  callCounter = 0;
}
