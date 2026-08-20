# The SmartCart Agent

How the AI shopping assistant is built, why it is built that way, and where its limits are.

---

## The problem

A shopping agent is a genuinely awkward thing to build safely. It has to:

- turn vague language ("some shampoo") into exact SKUs,
- read live data rather than inventing prices and stock levels,
- take **irreversible, money-spending actions**,
- do all of that on behalf of one specific customer and no one else,
- and stay useful when the model gets something wrong.

Most of the design below exists to handle the third and fourth points.

---

## The loop

The agent uses a **manual** reason/act loop rather than the SDK's `toolRunner` helper.

That is a deliberate trade-off. The tool runner is less code and handles the request→execute→repeat cycle for you — but it *executes the tools itself*, which is precisely the moment this system needs to intervene. Owning the loop is what makes "pause and ask before spending money" possible.

```
┌─ POST /api/agent/chat ──────────────────────────────────────────┐
│                                                                 │
│  1. Resolve the conversation (create, or verify ownership)      │
│  2. Settle any pending confirmation from the previous turn      │
│  3. Persist the customer's new message                          │
│                                                                 │
│  ┌── repeat, up to AGENT_MAX_STEPS ──────────────────────────┐  │
│  │                                                           │  │
│  │   a. Rebuild the transcript from the database             │  │
│  │   b. Ask the provider for the next turn                   │  │
│  │   c. Persist the assistant turn (raw content blocks)      │  │
│  │   d. No tool calls?  ──▶ answer and return                │  │
│  │   e. For each tool call, run the guardrails:              │  │
│  │        reject   ──▶ feed the error back as a tool result  │  │
│  │        confirm  ──▶ leave unexecuted, return to the UI    │  │
│  │        execute  ──▶ run it, persist the result            │  │
│  │   f. Loop                                                 │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                 │
│  Budget exhausted ──▶ status "max_steps_reached"                │
└─────────────────────────────────────────────────────────────────┘
```

Implementation: [`backend/src/agent/agentService.ts`](../backend/src/agent/agentService.ts).

---

## Tools

Six tools, each a single file in [`backend/src/agent/tools/`](../backend/src/agent/tools/).

| Tool                 | Reads            | Writes           | Confirmation |
| -------------------- | ---------------- | ---------------- | :----------: |
| `search_products`    | catalog          | —                |      no      |
| `check_stock`        | catalog          | —                |      no      |
| `get_order_status`   | caller's orders  | —                |      no      |
| `recommend_products` | catalog, history | —                |      no      |
| `place_order`        | catalog          | orders, stock    |   **yes**    |
| `cancel_order`       | caller's orders  | orders, stock    |   **yes**    |

### One schema, two jobs

Each tool declares its input as a Zod schema. That schema:

1. **validates** whatever the model sends, and
2. **generates** the JSON Schema the model is shown, via Zod 4's native `z.toJSONSchema()`.

```ts
const inputSchema = z.object({
  skus: z
    .array(z.string().trim().min(1).max(32))
    .min(1)
    .max(10)
    .describe('One or more product SKUs, exactly as returned by search_products'),
});
```

Because both come from the same declaration, what the model is told and what the server enforces cannot drift apart — a class of bug that is otherwise very easy to introduce and very hard to notice.

### Tools reuse the domain services

`place_order` does not write SQL. It calls the same `createOrder()` the `POST /api/orders` endpoint uses.

This matters more than it might look. Stock checks, the guarded decrement, price snapshots, the audit trail and ownership rules are implemented **once**. An order placed by the agent is indistinguishable from one placed through the UI, except for a `channel: "AGENT"` marker. There is no second, weaker path into the database.

### Errors are data, not exceptions

Expected business failures come back as structured results rather than thrown errors:

```json
{
  "success": false,
  "error": { "code": "INSUFFICIENT_STOCK", "message": "…requested 5, only 1 available" },
  "hint": "Tell the customer what went wrong and suggest a fix, such as a smaller quantity or a similar product."
}
```

The model needs something it can act on. A thrown exception ends the turn; a structured failure lets it apologise and offer the two-pack instead. Genuinely unexpected errors still propagate and are logged.

---

## Guardrails

Every tool call passes through [`guardrails.ts`](../backend/src/agent/guardrails.ts) before anything happens.

### 1. Allowlist

The model can only call the six registered tools. Lookup is a `Map`; there is no dynamic dispatch, no `eval`, no string-to-function resolution anywhere in the loop. An unrecognised name becomes a tool error telling the model to re-read its instructions.

### 2. Schema validation

Arguments are parsed with the tool's Zod schema. A wrong shape becomes a tool error naming the offending field:

```
Invalid arguments for cancel_order: orderRef: Invalid input. Fix the arguments and try again.
```

The model reliably corrects itself from this. Crucially, a malformed call never reaches the database.

### 3. The confirmation gate

Tools flagged `requiresConfirmation` stop here. The loop:

- leaves the tool call **unexecuted**,
- returns `status: "confirmation_required"` with a `pendingAction` and a human-readable summary,
- and waits.

The next request must carry `confirm: { toolUseId, approved }`. Only `approved: true` — matching that exact `toolUseId` — executes the tool.

This is a **structural** guarantee, not a prompt instruction. Even if the model were manipulated into trying to place an order, the server would still stop and ask. The system prompt tells the model not to ask "shall I go ahead?" in its own words precisely because the system already does.

Three edge cases the implementation handles:

- **Decline** — a tool result recording the refusal is written, and the model is told not to retry it.
- **Abandonment** — if the customer sends a new message instead of answering, the dangling call is closed as abandoned. This is not cosmetic: the Messages API requires every `tool_use` block to have a matching `tool_result`, so leaving one open would make the next request invalid.
- **Mismatched id** — an approval carrying the wrong `toolUseId` is not treated as approval.

### 4. Scoped context

Tools receive an `AgentContext` carrying the signed-in user's id and role — never the raw request:

```ts
export interface AgentContext {
  userId: string;
  role: Role;
  conversationId: string;
}
```

`get_order_status` and `cancel_order` pass that identity into the order service, which applies the same ownership rules as the REST API. The agent cannot reach another customer's data, and it has no admin capability at all: there is no tool to change prices, stock or order status.

### 5. Budget and rate limits

`AGENT_MAX_STEPS` (default 8) caps the reason/act cycles per message, so a confused model cannot loop indefinitely on the customer's money. The chat endpoint has its own per-user rate limit (default 10/minute) because one message can fan out into several model calls.

---

## Conversation persistence

Transcripts live in two tables, `conversations` and `agent_messages`. Assistant turns store the model's **raw content blocks** so the transcript can be replayed verbatim — which matters because thinking blocks must be echoed back unchanged on the same model.

When rebuilding the transcript, consecutive tool-result rows are collapsed into a **single** user message. That is a real requirement, not tidiness: splitting parallel tool results across several messages teaches the model to stop issuing parallel calls.

Persisting all of this buys three things: multi-turn context survives a refresh, every action the agent took is auditable after the fact, and conversations can be replayed in tests.

---

## The provider abstraction

```ts
export interface AgentProvider {
  readonly name: 'claude' | 'mock';
  createTurn(request: ProviderRequest): Promise<ProviderTurn>;
}
```

### `claude.ts`

Calls `client.messages.create` with the tool definitions and the full transcript. Notes:

- Thinking is left at its default (adaptive on Claude Opus 5).
- Raw content blocks are returned untouched so the caller can replay them.
- A `cache_control` breakpoint sits on the system prompt; the prompt is a frozen string with no timestamps, and tool order is fixed, so the cacheable prefix stays byte-identical between requests.
- `stop_reason: "refusal"` is handled explicitly with a polite redirect.
- SDK exceptions are mapped to typed application errors — `RateLimitError` becomes a 429, everything else becomes `AgentProviderError`, which the loop turns into a graceful degraded reply rather than a 500.

### `mock.ts`

A deterministic keyword planner that emits the same `tool_use` blocks a real model would. **It is not a language model** — it is a small state machine that reads the conversation, decides the next tool, and composes a closing message from the results.

It exists for two reasons:

1. **The repo runs with no API key and no spend.** Anyone can clone this and see the full agent pipeline work.
2. **The agent is testable in CI.** Deterministic output means the confirmation gate, persistence and error paths can be asserted precisely.

It handles the multi-intent case from the README (`order … and check my last order status`) by planning a sequence and advancing through it as results arrive.

Its limitations are exactly what you would expect of keyword matching, and are worth knowing before demoing: it needs a stop-word list to pull "shampoo" out of "do you have any shampoo?", and it distinguishes the *verb* "order" from the *noun* "order" with a heuristic. Both were bugs found by the test suite. A real model needs neither.

---

## The system prompt

[`systemPrompt.ts`](../backend/src/agent/systemPrompt.ts) is one frozen string with no interpolated values — no timestamps, no user names — so the cached prefix never shifts. Anything user-specific belongs in the message history.

It covers four things: what the tools are for, how to work step by step, that grounding claims in tool results is mandatory, and that the confirmation gate exists so the model should *not* ask for permission in its own words.

It is deliberately not a long list of rules. Over-prescriptive prompting measurably hurts output quality on current models; the structural guarantees live in code, where they belong, rather than in prose the model may or may not follow.

---

## What it does not do

Stated plainly, because a demo that overclaims is worse than one that is honest:

- **No payments.** Orders are created; no money moves.
- **No streaming.** Replies arrive whole. Streaming would improve perceived latency and is the obvious next step.
- **No semantic search.** `search_products` is a SQL `ILIKE`. Vector search would handle "something for dry hair" far better.
- **`recommend_products` is a heuristic**, not a recommender system — it ranks by the customer's past categories and overall units sold.
- **No admin capabilities.** Deliberate: the agent acts only for the signed-in customer.
- **The mock provider is not an LLM.** It demonstrates the pipeline; it does not demonstrate language understanding.

---

## Testing the agent

```bash
npm run test:unit -w backend   # guardrails, no database
npm test                        # everything, including the full loop
```

| Test file                              | Covers                                                                |
| -------------------------------------- | --------------------------------------------------------------------- |
| `tests/unit/guardrails.test.ts`         | Allowlist, schema validation, the confirmation gate, generated schemas |
| `tests/integration/agentTools.test.ts`  | All six tools against a real database, including cross-tenant refusal  |
| `tests/integration/agentService.test.ts`| The loop: confirmation, decline, abandonment, degradation, step limit  |

The cases worth reading, because they encode the guarantees this document claims:

- approving places exactly one order; **declining places none**,
- an abandoned confirmation leaves no dangling `tool_use`,
- an approval with a mismatched `toolUseId` does nothing,
- a provider failure produces a degraded reply, but a genuine bug (a `TypeError`) still propagates rather than being swallowed,
- a malformed tool call comes back as a recoverable tool error and the conversation continues.
