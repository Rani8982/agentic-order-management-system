# Architecture

How SmartCart is put together, and the reasoning behind the decisions that were not obvious.

---

## Shape of the system

```mermaid
flowchart LR
    subgraph browser["Browser"]
        SPA["React SPA<br/>Vite · Tailwind · React Router"]
    end

    subgraph server["API server"]
        REST["REST modules<br/>auth · products · orders · inventory"]
        AGENT["Agent service<br/>loop · guardrails · tools"]
    end

    DB[("PostgreSQL")]
    LLM["Claude API"]

    SPA -->|"Bearer JWT"| REST
    SPA -->|"/api/agent/chat"| AGENT
    AGENT -->|"calls the same services"| REST
    AGENT -.->|"provider = claude"| LLM
    REST --> DB
    AGENT --> DB
```

The single most important line in that diagram is `AGENT → REST`. The agent's tools do not write their own queries; they call the same service functions the HTTP endpoints call. Business rules exist once.

---

## Repository layout

An npm-workspaces monorepo. One `npm install` at the root, one hoisted `node_modules`, one ESLint and Prettier config, one CI cache.

```
smartcart/
├── backend/     Express API, Prisma schema, the agent, tests
├── frontend/    React SPA
└── docs/        this file, API.md, AGENT.md, Postman collection
```

The cost of workspaces is that platform deploys need a root-directory setting; the README spells out the values for Render and Vercel.

---

## Backend

### Layering

```
routes  →  middleware  →  controller  →  service  →  Prisma
```

| Layer          | Responsibility                                                   |
| -------------- | ---------------------------------------------------------------- |
| **routes**     | Path, HTTP verb, and which middleware applies. Declarative.       |
| **middleware** | Auth, role checks, schema validation, rate limits, error handling |
| **controller** | Read validated input, call a service, shape the response          |
| **service**    | All business logic and database access. **No `req` or `res`.**    |

The services take plain arguments and an `Actor` (`{ id, role }`) rather than an Express request. That is what lets the agent's tools call them directly.

### Error handling

Every error — thrown or rejected — lands in one middleware. Express 5 forwards async rejections natively, so there are no `try/catch` blocks in controllers and no `asyncHandler` wrapper.

`AppError` subclasses carry an HTTP status and a stable machine-readable `code`. The handler additionally translates:

- **Prisma errors** — `P2002` → 409 `DUPLICATE_RECORD`, `P2025` → 404, `P2003` → 400, initialization failure → 503.
- **body-parser errors** — malformed JSON → 400 `MALFORMED_JSON`, oversized body → 413. Without this these surface as a generic 500, which misleads clients into retrying a request that can never succeed.

Anything unrecognised is logged in full and returned as a bare 500. Internal messages never reach the client in production.

### Validation

One `validate({ body, query, params })` middleware, driven by Zod, sits on each route so the route file documents its own contract. All three sources are validated before responding, so a client gets every problem at once.

Parsed values land on `req.validated` rather than being written back — in Express 5 `req.query` is a getter and assigning to it throws.

Configuration gets the same treatment: [`config/env.ts`](../backend/src/config/env.ts) parses `process.env` at boot and **exits** with a readable message if something is missing. `AGENT_PROVIDER=claude` without an API key is caught here rather than on the first customer message.

---

## Data model

Eight tables. [`schema.prisma`](../backend/prisma/schema.prisma).

```mermaid
erDiagram
    users ||--o{ orders : places
    users ||--o{ conversations : owns
    products ||--o{ order_items : "appears in"
    products ||--o{ stock_movements : "tracked by"
    orders ||--o{ order_items : contains
    orders ||--o{ order_status_events : "audited by"
    orders ||--o{ stock_movements : causes
    conversations ||--o{ agent_messages : contains
```

### Money

`DECIMAL(10,2)` in Postgres, `Prisma.Decimal` in JavaScript. Every calculation — line totals, order totals, inventory value — stays in `Decimal` and converts to a number only at the JSON boundary, in one place ([`lib/serialize.ts`](../backend/src/lib/serialize.ts)). Floats are never used for money at any point.

There is a test asserting `0.1 × 3 + 0.2 × 3 = 0.90` exactly, which float arithmetic gets wrong.

### Two append-only ledgers

`order_status_events` and `stock_movements` are never updated or deleted, only inserted. Together they mean two useful things are always answerable:

- *Why is this order in this state?* — the status history, with notes and timestamps.
- *Why does this product have 47 units?* — every movement that produced that number, and which order caused it.

This costs two extra writes per order and is worth it. "Stock is wrong and nobody knows why" is the archetypal inventory bug.

### Price snapshots

`order_items.unitPrice` copies the price at purchase time. Repricing a product never rewrites history. This is why order lines reference products with `onDelete: Restrict` and why deletion is soft — a hard delete would either fail or destroy purchase records.

---

## Two decisions worth the detail

### Preventing oversell

The obvious implementation reads stock, compares, then writes:

```ts
const product = await tx.product.findUnique({ where: { id } });
if (product.stock < quantity) throw new InsufficientStockError();
await tx.product.update({ where: { id }, data: { stock: { decrement: quantity } } });
```

Under concurrency this is wrong. Two requests for the last unit both read `stock = 1`, both pass the check, and both decrement — leaving `-1` and two customers expecting the same item.

SmartCart moves the check into the write:

```ts
const updated = await tx.product.updateMany({
  where: { id: line.product.id, stock: { gte: line.quantity } },
  data: { stock: { decrement: line.quantity } },
});

if (updated.count === 0) {
  // Someone took the stock between our read and this write.
  throw new InsufficientStockError(/* … */);
}
```

The database evaluates the predicate and the update atomically. Exactly one of the racing statements matches a row; the loser sees `count === 0` and aborts the whole transaction. The friendly pre-check is still there so the common case returns a good error message, but correctness rests on the guarded update.

`tests/integration/orders.service.test.ts` fires two concurrent orders at a product with one unit and asserts that exactly one succeeds and stock lands on zero.

### The order state machine

Transitions live in [`orderStatus.ts`](../backend/src/modules/orders/orderStatus.ts) as a frozen table, deliberately free of any database import:

```ts
export const ORDER_STATUS_TRANSITIONS = Object.freeze({
  PENDING:   ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PACKED', 'CANCELLED'],
  PACKED:    ['SHIPPED', 'CANCELLED'],
  SHIPPED:   ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
});
```

Being pure, it is exhaustively unit-testable with no fixtures — including the property that every non-terminal status has somewhere to go and no status can transition to itself.

`GET /api/orders/:ref` returns `allowedTransitions` derived from this table, so the UI renders exactly the legal buttons without duplicating the rules. The admin list keeps a small `NEXT_STATUS` map for its one-click action, and the server remains authoritative: if someone else advanced the order first, the API rejects the stale transition with a 409 and the UI surfaces it.

---

## Security

| Concern            | Approach                                                                          |
| ------------------ | --------------------------------------------------------------------------------- |
| Passwords          | bcrypt, cost 10                                                                    |
| Tokens             | JWT, signed with a secret validated to be ≥ 32 characters at boot                  |
| Account enumeration| Login always runs a bcrypt compare and returns one message for both failure modes  |
| Object-level access| Another customer's order returns **404**, never 403 — a 403 confirms it exists     |
| Privilege escalation | `role` is ignored on registration; every account starts as `CUSTOMER`           |
| Role checks        | Enforced in middleware on the server; the UI only hides what it also cannot use    |
| Injection          | Parameterised everywhere via Prisma; the one raw statement is a fixed `TRUNCATE` in the test helper |
| Input              | Zod on body, query and params for every route                                      |
| Headers            | `helmet` defaults                                                                  |
| CORS               | Explicit origin allowlist; a disallowed origin gets a clean 403                    |
| Brute force        | 10 auth attempts per IP per 15 minutes                                             |
| Secrets            | `.env` is gitignored; only `.env.example` is committed                             |

**Known trade-off:** the JWT is stored in `localStorage`, which is readable by any script on the page. An httpOnly cookie would remove that exposure but requires `SameSite=None; Secure` plus CSRF protection to work across a Vercel→Render origin split. The simpler option was chosen deliberately and is documented rather than hidden.

---

## Frontend

A Vite SPA — a static bundle, no server runtime, which keeps the client/server boundary honest and deploys free.

| Concern     | Approach                                                                     |
| ----------- | ---------------------------------------------------------------------------- |
| Server state| A small `useAsync` hook with `AbortController` cancellation                   |
| Auth        | `AuthContext`; the stored token is only trusted after `/me` confirms it       |
| Cart        | `CartContext`, mirrored to `localStorage` so a refresh does not lose a basket |
| Filters     | Held in the URL, so a filtered catalog view can be shared or reloaded         |
| API access  | One typed client; every error becomes an `ApiError` carrying the server's `code` |
| Styling     | Tailwind v4 with design tokens in CSS (`@theme`), no JS config file           |

No data-fetching library. With a handful of screens and no shared-cache requirements, one 60-line hook is less to explain than TanStack Query — a decision that would flip if the app grew.

A single `setUnauthorizedHandler` wired into the API client means a 401 from *anywhere* logs the user out, so an expired token cannot leave the UI in a broken half-authenticated state.

---

## Testing strategy

111 tests, split by what they actually need.

| Layer           | Location             | Needs a database | What it proves                                   |
| --------------- | -------------------- | :--------------: | ------------------------------------------------ |
| **Unit**        | `tests/unit`         |        no        | State machine and guardrail rules, exhaustively   |
| **Integration** | `tests/integration`  |       yes        | Services and agent tools against real Postgres    |
| **HTTP**        | `tests/integration/api.test.ts` | yes   | Status codes, error envelopes, RBAC end to end    |

`tests/setupEnv.ts` rewrites `DATABASE_URL` to `<database>_test` **before any module is imported**, relying on the fact that dotenv does not override variables that are already set. Tests cannot touch development data even by accident.

Each integration test starts from `TRUNCATE … RESTART IDENTITY CASCADE`, which is far faster than deleting row by row and sidesteps foreign-key ordering.

---

## CI

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs three jobs on every push and pull request:

1. **quality** — format check, lint, typecheck, build both packages.
2. **test** — spins up a real Postgres 17 service, applies migrations, **runs the seed script** (so a broken seed fails CI), then the full suite with coverage.
3. **docker** — builds both production images with layer caching, so a Dockerfile regression is caught without needing a registry.

---

## If this were going to production

Honest list of what is missing:

- **Payments** — there is no payment processing at all.
- **Streaming agent responses** — replies currently arrive whole; SSE would markedly improve perceived latency.
- **Refresh tokens** — a 7-day access token with no rotation is too blunt.
- **Background jobs** — restock alerts and order emails should be queued, not inline.
- **Observability** — structured logs go to stdout; there is no tracing or metrics export.
- **Caching** — every catalog request hits Postgres. Fine at this scale, not at a real one.
- **Semantic search** — `ILIKE` handles typos and synonyms poorly.
- **Optimistic concurrency on products** — two admins editing one product will silently clobber each other.
