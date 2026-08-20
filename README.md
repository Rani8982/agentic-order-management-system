# 🛒 SmartCart — Agentic Order Management System

A full-stack e-commerce order management system with an **AI shopping agent** that can search the catalog, place orders, and track deliveries through natural conversation — with a human-in-the-loop guardrail so it never spends your money without asking.

<p>
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" />
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white" />
  <img alt="Express" src="https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white" />
  <img alt="Prisma" src="https://img.shields.io/badge/Prisma-6-2D3748?logo=prisma&logoColor=white" />
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss&logoColor=white" />
  <img alt="Claude" src="https://img.shields.io/badge/Claude_API-tool_use-D97757?logo=anthropic&logoColor=white" />
  <img alt="Tests" src="https://img.shields.io/badge/tests-111_passing-success" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-blue" />
</p>

> **Note** — SmartCart is a fictional store built to demonstrate full-stack and agentic-AI engineering. It is not affiliated with any real retailer.

---

## Screenshots

<!-- Replace these placeholders with real screenshots. Suggested captures:
     1. Catalog with the filter bar and a few product cards
     2. The chat widget mid-conversation, showing the confirmation card
     3. The expanded tool trace (click a step in the chat)
     4. Admin dashboard with the stat tiles and low-stock list
     5. Order detail with the status timeline
-->

> **Screenshots go here.** Capture them, drop them in `docs/screenshots/`, then
> delete this note and uncomment the table below. Broken image icons look worse
> than no images, so the table stays commented until the files exist.

<!--
|                 Catalog                  |            AI assistant              |
| :--------------------------------------: | :----------------------------------: |
| ![Catalog](docs/screenshots/catalog.png) | ![Agent](docs/screenshots/agent.png) |

|              Admin dashboard             |                Order tracking               |
| :--------------------------------------: | :-----------------------------------------: |
| ![Dashboard](docs/screenshots/admin.png) | ![Order detail](docs/screenshots/order.png) |
-->

---

## What it does

**Storefront** — browse a seeded catalog of 34 products with search, category filters, price filters and sorting; add to a cart that survives a refresh; check out into a real order.

**Order lifecycle** — orders move through an explicit state machine (`PENDING → CONFIRMED → PACKED → SHIPPED → DELIVERED`, with `CANCELLED` reachable until dispatch). Every transition is validated server-side and written to an append-only audit trail.

**Inventory** — stock is deducted atomically when an order is placed and returned when it is cancelled. Every movement is recorded in a ledger, so the current stock number is always explainable. Low-stock items surface on the admin dashboard.

**Auth and roles** — JWT authentication with two roles. Customers see their own orders; administrators manage the catalog, advance orders, and see the dashboard. Role checks are enforced by the API, not just hidden in the UI.

**The AI agent** — a Claude-powered assistant with six tools that reasons step by step, handles multi-part requests, recovers from errors, and **stops to ask before doing anything irreversible**.

---

## The agent, briefly

Ask it something like:

> _"Order 2 bottles of shampoo and check my last order status"_

and it will:

1. call `search_products("shampoo")` to find a real SKU and price,
2. request `place_order` — and **pause**, because that spends money,
3. wait for you to approve or decline in the UI,
4. on approval, place the order and then call `get_order_status`,
5. answer both halves of your question in one reply.

Every tool call is shown in the UI with its inputs and raw results, so the agent is auditable rather than a black box.

### Tools

| Tool                 | Purpose                                     | Confirmation required |
| -------------------- | ------------------------------------------- | :-------------------: |
| `search_products`    | Search the catalog for real SKUs and prices |          no           |
| `check_stock`        | Live stock levels for one or more SKUs      |          no           |
| `get_order_status`   | An order and its full status history        |          no           |
| `recommend_products` | Suggestions based on purchase history       |          no           |
| `place_order`        | Creates a real order and deducts stock      |        **yes**        |
| `cancel_order`       | Cancels an order and restocks it            |        **yes**        |

### Guardrails

- **Allowlisted tools** — the model can only call the six registered tools. There is no dynamic dispatch or `eval` anywhere in the loop.
- **Schema-validated arguments** — every call is parsed with the tool's Zod schema before it runs. A malformed call becomes a normal tool error the model can recover from, never a malformed database query.
- **Human-in-the-loop** — `place_order` and `cancel_order` are held unexecuted and returned to the UI as a pending action. Declining genuinely means nothing happened.
- **Scoped context** — tools receive a context carrying the signed-in user's id and role. The agent cannot read or touch another customer's data even if the model asks it to.
- **Step budget** — the reason/act loop is capped (`AGENT_MAX_STEPS`, default 8) so it cannot spin indefinitely.
- **Rate limiting** — the chat endpoint has its own per-user budget because one message can fan out into several model calls.
- **Graceful degradation** — if the model provider fails, the API returns a helpful fallback instead of a 500, and marks the reply `degraded`.

📖 Full write-up: **[docs/AGENT.md](docs/AGENT.md)**

### Runs without an API key

`AGENT_PROVIDER=mock` (the default) swaps Claude for a deterministic scripted planner that emits the same tool calls. The entire pipeline — guardrails, confirmation gate, persistence, the UI — works end to end with **no API key and no spend**, which is also what makes the agent testable in CI. Set `AGENT_PROVIDER=claude` and add `ANTHROPIC_API_KEY` for real inference.

---

## Architecture

```mermaid
flowchart TB
    subgraph client["Browser — React 19 + Vite + Tailwind"]
        UI["Catalog · Cart · Orders · Admin"]
        Chat["Chat widget<br/>(tool trace + confirmation card)"]
    end

    subgraph api["API — Node + Express 5 + TypeScript"]
        MW["Middleware<br/>helmet · cors · JWT auth · Zod validation<br/>rate limit · error handler"]

        subgraph modules["Domain modules"]
            Auth["auth"]
            Prod["products"]
            Ord["orders<br/><i>state machine</i>"]
            Inv["inventory<br/><i>stock ledger</i>"]
        end

        subgraph agent["Agent service (isolated)"]
            Loop["Agent loop<br/>plan → act → observe"]
            Guard["Guardrails<br/>allowlist · schema · confirm gate"]
            Tools["6 tools"]
            Prov["Provider<br/>claude | mock"]
        end
    end

    DB[("PostgreSQL<br/>via Prisma")]
    Claude["Claude API<br/>(tool use)"]

    UI -->|"REST + Bearer JWT"| MW
    Chat -->|"POST /api/agent/chat"| MW
    MW --> modules
    MW --> Loop
    Loop --> Guard --> Tools
    Loop --> Prov -.->|"AGENT_PROVIDER=claude"| Claude
    Tools -->|"reuses the same services"| modules
    modules --> DB
    Loop -->|"persists transcript"| DB
```

**In words:** the React SPA talks to an Express REST API over bearer JWTs. The API is split into domain modules (auth, products, orders, inventory) plus an **isolated agent service**. The agent never touches the database directly — its tools call the same order and product services the REST endpoints use, so business rules like stock checks and status transitions are enforced exactly once, in one place. A provider abstraction sits between the agent loop and Claude, letting the offline mock stand in for the real model. Conversations, tool calls and tool results are persisted so multi-turn context survives a refresh and every agent action is auditable.

📖 Deeper dive: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**

---

## Tech stack

| Layer         | Choice                                            | Why                                                                             |
| ------------- | ------------------------------------------------- | ------------------------------------------------------------------------------- |
| Backend       | Node 22 · Express 5 · TypeScript                  | Express 5 forwards async errors natively, so no `asyncHandler` wrappers          |
| Database      | PostgreSQL 17 · Prisma 6                          | Real transactions and `DECIMAL` money; Prisma gives typed queries and migrations |
| Validation    | Zod 4                                             | One schema validates requests **and** generates the agent's JSON Schema          |
| Auth          | JWT · bcrypt                                      | Stateless, works cleanly across a split frontend/backend deployment              |
| AI            | Anthropic Claude API (`claude-opus-5`), tool use  | Manual agent loop so guardrails sit between "model asked" and "tool ran"         |
| Frontend      | React 19 · Vite 7 · Tailwind CSS 4 · React Router | Static build deploys free; no second server runtime to reason about              |
| Testing       | Jest 30 · Supertest                               | 111 tests: pure unit, service integration, and HTTP-level                        |
| CI            | GitHub Actions                                    | Lint, format, typecheck, build, tests against a real Postgres, Docker builds     |
| Container     | Docker · Docker Compose                           | One command brings up db + api + web                                             |

---

## Quick start

### Option A — Docker (one command)

```bash
git clone https://github.com/Rani8982/smartcart.git
cd smartcart
docker compose up --build
```

Compose starts Postgres, applies migrations, seeds demo data, and boots both servers.

- Web → <http://localhost:5173>
- API → <http://localhost:4000>

### Option B — Local Node + Postgres

**Prerequisites:** Node ≥ 20, PostgreSQL ≥ 14.

```bash
# 1. Install (npm workspaces — one install covers both packages)
git clone https://github.com/Rani8982/smartcart.git
cd smartcart
npm install

# 2. Create the databases (the second one is only used by the test suite)
psql -U postgres -c "CREATE ROLE smartcart WITH LOGIN PASSWORD 'smartcart';"
psql -U postgres -c "CREATE DATABASE smartcart OWNER smartcart;"
psql -U postgres -c "CREATE DATABASE smartcart_test OWNER smartcart;"

# 3. Configure
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
#    Then edit backend/.env: set DATABASE_URL and a real JWT_SECRET
#    Generate one with:  openssl rand -base64 48

# 4. Set up the schema and demo data
npm run db:deploy
npm run db:seed

# 5. Run both servers
npm run dev
```

Open <http://localhost:5173>.

### Demo accounts

Created by the seed script. The login screen has one-click buttons for both.

| Role     | Email                | Password    |
| -------- | -------------------- | ----------- |
| Customer | `demo@smartcart.dev` | `Demo123!`  |
| Admin    | `admin@smartcart.dev`| `Admin123!` |

### Try these first

1. Sign in as the **customer**, open the assistant (bottom right), and send  
   _"Order 2 bottles of shampoo and check my last order status"_ — then **decline** the confirmation and watch that no order is created.
2. Send it again and **approve** it. Click a step in the trace to see the raw tool input and result.
3. Sign in as the **admin** and advance that order through the pipeline. Try to skip a step — the API rejects it with a `409`.
4. Cancel a pending order and watch the stock go back up on the dashboard.

---

## Available scripts

Run from the repository root.

| Script                 | What it does                                        |
| ---------------------- | --------------------------------------------------- |
| `npm run dev`          | Backend and frontend together, both with hot reload  |
| `npm run build`        | Compile the backend and bundle the frontend          |
| `npm test`             | The full Jest suite (needs `smartcart_test`)         |
| `npm run test:coverage`| Tests with a coverage report                         |
| `npm run lint`         | ESLint across both packages                          |
| `npm run typecheck`    | `tsc --noEmit` across both packages                  |
| `npm run format`       | Prettier write                                       |
| `npm run db:migrate`   | Create and apply a new migration (development)       |
| `npm run db:deploy`    | Apply existing migrations (CI and production)        |
| `npm run db:seed`      | Load demo data — idempotent, safe to re-run          |
| `npm run db:studio`    | Prisma Studio, a GUI for the database                |

Backend-only scripts also exist: `npm run test:unit -w backend` runs just the tests that need no database.

---

## Configuration

`backend/.env` — see [`backend/.env.example`](backend/.env.example).

| Variable                     | Default          | Notes                                                       |
| ---------------------------- | ---------------- | ----------------------------------------------------------- |
| `DATABASE_URL`               | —                | **Required.** Postgres connection string                     |
| `JWT_SECRET`                 | —                | **Required**, minimum 32 characters                          |
| `PORT`                       | `4000`           |                                                              |
| `CORS_ORIGIN`                | `localhost:5173` | Comma-separated list of allowed browser origins              |
| `JWT_EXPIRES_IN`             | `7d`             |                                                              |
| `AGENT_PROVIDER`             | `mock`           | `mock` (offline, no key) or `claude`                         |
| `ANTHROPIC_API_KEY`          | —                | Required only when `AGENT_PROVIDER=claude`                   |
| `ANTHROPIC_MODEL`            | `claude-opus-5`  |                                                              |
| `AGENT_MAX_STEPS`            | `8`              | Cap on reason→act cycles per message                         |
| `AGENT_RATE_LIMIT_MAX`       | `10`             | Agent messages per user per window                           |
| `LOW_STOCK_THRESHOLD`        | `10`             | At or below this, a product is flagged low                   |

Configuration is validated with Zod at boot: a missing `JWT_SECRET`, or `AGENT_PROVIDER=claude` with no API key, **fails fast with a readable message** rather than surfacing as a runtime error later.

`frontend/.env` holds only `VITE_API_BASE_URL`. Everything in it ships to the browser, so no secrets go there.

---

## API

Full reference with request and response examples: **[docs/API.md](docs/API.md)**.  
A ready-to-import Postman collection lives at **[docs/smartcart.postman_collection.json](docs/smartcart.postman_collection.json)** — it captures the auth token automatically after login.

| Method             | Endpoint                              | Access   |
| ------------------ | ------------------------------------- | -------- |
| `POST`             | `/api/auth/register`                  | public   |
| `POST`             | `/api/auth/login`                     | public   |
| `GET`              | `/api/auth/me`                        | user     |
| `GET`              | `/api/products`                       | public   |
| `GET`              | `/api/products/:id`                   | public   |
| `POST/PATCH/DELETE`| `/api/products…`                      | admin    |
| `POST`             | `/api/orders`                         | user     |
| `GET`              | `/api/orders`, `/api/orders/:ref`     | user     |
| `PATCH`            | `/api/orders/:ref/status`             | admin    |
| `POST`             | `/api/orders/:ref/cancel`             | user     |
| `GET`              | `/api/inventory/stats`, `/low-stock`  | admin    |
| `POST/PATCH`       | `/api/inventory/:id/restock`,`/adjust`| admin    |
| `POST`             | `/api/agent/chat`                     | user     |
| `GET`              | `/api/agent/capabilities`             | user     |
| `GET/DELETE`       | `/api/agent/conversations…`           | user     |

Errors share one envelope, so clients can branch on `code` instead of parsing prose:

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Insufficient stock for \"Citrus Grove Shampoo 500ml\": requested 5, only 1 available",
    "details": { "productName": "Citrus Grove Shampoo 500ml", "requested": 5, "available": 1 },
    "requestId": "b1f0…"
  }
}
```

---

## Testing

```bash
npm test                     # 111 tests across 6 suites
npm run test:unit -w backend # pure logic only — no database needed
npm run test:coverage        # with coverage
```

Tests are split deliberately:

- **`tests/unit`** — the order state machine and the agent guardrails, as pure functions with no I/O.
- **`tests/integration`** — the order service, all six agent tools, and the full agent loop against a real Postgres, plus HTTP-level tests through Supertest.

The suite rewrites `DATABASE_URL` to `<database>_test` before anything is imported, so **tests can never touch your development data**.

Notable cases:

- Two orders racing for the last unit in stock — exactly one succeeds ([oversell protection](backend/src/modules/orders/orders.service.ts)).
- A multi-line order where one line fails — the whole order rolls back, nothing is deducted.
- Money totals computed in `Decimal`, asserted against the float-drift case (`0.1×3 + 0.2×3`).
- The agent declining a confirmation — no order is created and the transcript stays replayable.
- A customer abandoning a pending confirmation mid-conversation — the dangling tool call is closed so the next model request stays valid.
- The model provider failing — a degraded reply instead of a 500.

---

## Deployment

The frontend is a static bundle and the backend is a stateless container, so a free-tier deployment works well.

| Piece    | Host                       | Notes                                                                          |
| -------- | -------------------------- | ------------------------------------------------------------------------------ |
| Database | **Neon** or **Supabase**   | Copy the pooled connection string; append `?sslmode=require`                    |
| Backend  | **Render** or **Railway**  | Root directory `.`, build `npm ci && npm run build`, start `npm start -w backend`|
| Frontend | **Vercel**                 | Root directory `frontend`, build `npm run build`, output `dist`                  |

Two things to get right:

1. Run `npm run db:deploy` against the production database once (Render can do this as a pre-deploy command). Never run `db:migrate` or `db:reset` there.
2. Set `CORS_ORIGIN` on the backend to your deployed frontend URL, and `VITE_API_BASE_URL` on the frontend to your deployed API URL. `VITE_*` values are inlined **at build time**, so changing one needs a rebuild.

---

## Project structure

```
smartcart/
├── .github/workflows/ci.yml     # lint · format · typecheck · build · test · docker
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma        # 8 models, money as DECIMAL(10,2)
│   │   ├── migrations/
│   │   └── seed.ts              # 34 products, 3 users, demo orders (idempotent)
│   ├── src/
│   │   ├── config/env.ts        # Zod-validated environment, fails fast
│   │   ├── middleware/          # auth · validate · rateLimit · errorHandler
│   │   ├── modules/
│   │   │   ├── auth/  products/  inventory/
│   │   │   └── orders/          # orderStatus.ts holds the state machine
│   │   ├── agent/               # ← the agent, isolated from the REST modules
│   │   │   ├── tools/           # one file per tool + registry
│   │   │   ├── provider/        # claude.ts | mock.ts
│   │   │   ├── guardrails.ts    # allowlist · schema check · confirmation gate
│   │   │   ├── systemPrompt.ts
│   │   │   └── agentService.ts  # the plan → act → observe loop
│   │   ├── app.ts  server.ts
│   └── tests/                   # unit/ · integration/ · helpers/
├── frontend/
│   └── src/
│       ├── api/                 # typed client + endpoint modules
│       ├── components/          # ui/ · chat/ · Layout · CartDrawer
│       ├── context/             # AuthContext · CartContext
│       └── pages/               # Catalog · Orders · OrderDetail · Admin*
├── docs/                        # API.md · ARCHITECTURE.md · AGENT.md · Postman
└── docker-compose.yml
```

---

## Engineering notes

A few decisions worth calling out, with their trade-offs:

- **Stock is deducted with a guarded `UPDATE`** (`WHERE stock >= quantity`) inside a transaction, not read-then-write. Under concurrency a read-then-write lets two orders both pass the check and oversell; the guarded update means exactly one wins. There is a test for precisely this.
- **Money is `DECIMAL(10,2)`** in Postgres and `Prisma.Decimal` in JS. All arithmetic stays in Decimal and converts to a number only at the JSON boundary, so cents never drift.
- **Products are soft-deleted.** Order lines reference products with `onDelete: Restrict`, so a hard delete would either fail or destroy purchase history.
- **A missing order and someone else's order both return `404`**, never `403`. A `403` would confirm that an order id exists.
- **The agent reuses the order service rather than its own queries.** Stock rules, status rules and ownership checks live in one place and apply identically whether a human or the model triggered them.
- **The token is in `localStorage`.** Honest trade-off: it is XSS-readable. An httpOnly cookie would be safer but needs `SameSite=None` plus CSRF protection to work across the Vercel→Render origin split. Documented rather than hidden.
- **A manual agent loop, not the SDK's tool runner.** The runner is a beta helper that executes tools for you — which is exactly what the confirmation gate needs to intercept. Owning the loop is what makes "pause before spending money" possible.

---

## License

[MIT](LICENSE) — free to use, learn from, and build on.
