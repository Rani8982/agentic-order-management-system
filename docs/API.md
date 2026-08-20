# SmartCart API Reference

Base URL — `http://localhost:4000` in development.

All request and response bodies are JSON. Money is always a **number** (the server converts `DECIMAL` at the edge). Timestamps are ISO 8601 strings.

---

## Conventions

### Authentication

Every protected endpoint expects a bearer token from `/api/auth/login` or `/api/auth/register`:

```http
Authorization: Bearer <token>
```

Tokens expire after `JWT_EXPIRES_IN` (default 7 days). An expired or malformed token returns `401 UNAUTHORIZED`.

### Access levels

| Level      | Meaning                                        |
| ---------- | ---------------------------------------------- |
| **public** | No token needed                                |
| **user**   | Any signed-in account                          |
| **admin**  | Signed-in account with `role: "ADMIN"`         |

### Error envelope

Every error — validation, business rule, or unexpected — uses one shape:

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Insufficient stock for \"Citrus Grove Shampoo 500ml\": requested 5, only 1 available",
    "details": { "productName": "Citrus Grove Shampoo 500ml", "requested": 5, "available": 1 },
    "requestId": "1f4c8a2e-…"
  }
}
```

Branch on `code`, not on `message` — messages are written for humans and may change.

| Code                        | Status | Meaning                                              |
| --------------------------- | :----: | ---------------------------------------------------- |
| `VALIDATION_ERROR`          |  422   | Input failed schema validation; `details` is a list of `{ field, message }` |
| `MALFORMED_JSON`            |  400   | Body was not parseable JSON                          |
| `BAD_REQUEST`               |  400   | Semantically invalid request                         |
| `UNAUTHORIZED`              |  401   | Missing, malformed or expired token                  |
| `FORBIDDEN`                 |  403   | Authenticated but not permitted                      |
| `NOT_FOUND`                 |  404   | No such resource — also returned for resources owned by someone else |
| `CONFLICT`                  |  409   | e.g. email already registered                        |
| `DUPLICATE_RECORD`          |  409   | Unique constraint violated (e.g. SKU)                |
| `INSUFFICIENT_STOCK`        |  409   | Not enough units to fulfil the order                 |
| `INVALID_STATUS_TRANSITION` |  409   | The order state machine forbids the move             |
| `PAYLOAD_TOO_LARGE`         |  413   | Body exceeded 1 MB                                   |
| `RATE_LIMITED`              |  429   | Too many requests                                    |
| `AGENT_UNAVAILABLE`         |  503   | The model provider failed                            |
| `DATABASE_UNAVAILABLE`      |  503   | Could not reach Postgres                             |
| `INTERNAL_ERROR`            |  500   | Unexpected — details are suppressed in production    |

### Request tracing

Every response carries an `x-request-id` header, echoed in `error.requestId`. Send your own `x-request-id` to correlate a client-side log with a server-side one.

### Rate limits

| Scope             | Window | Limit                        |
| ----------------- | ------ | ---------------------------- |
| All `/api/*`      | 15 min | 300 per user (or IP)         |
| `/api/auth/*`     | 15 min | 10 per IP                    |
| `/api/agent/chat` | 60 s   | 10 per user (`AGENT_RATE_LIMIT_MAX`) |

### Pagination

List endpoints accept `?page=` (default 1) and `?limit=` (default 20, max 100) and return:

```json
{
  "data": [],
  "pagination": { "page": 1, "limit": 20, "total": 34, "totalPages": 2 }
}
```

---

## Health

### `GET /health`

Liveness plus a real database round-trip. Use it as a platform health check.

```json
{ "status": "ok", "database": "connected", "timestamp": "2026-08-20T14:47:23.454Z" }
```

Returns `503` with `"status": "degraded"` if Postgres is unreachable.

---

## Auth

### `POST /api/auth/register` — public

```json
{ "email": "jordan@example.com", "password": "Passw0rd!", "name": "Jordan Reyes" }
```

Email is lowercased and trimmed. Password must be 8–128 characters. **New accounts are always `CUSTOMER`** — a `role` field in the body is ignored.

**`201 Created`**

```json
{
  "user": {
    "id": "9f1c…",
    "email": "jordan@example.com",
    "name": "Jordan Reyes",
    "role": "CUSTOMER",
    "createdAt": "2026-08-20T14:47:23.454Z"
  },
  "token": "eyJhbGciOi…"
}
```

Errors — `409 CONFLICT` (email taken), `422 VALIDATION_ERROR`.

### `POST /api/auth/login` — public

```json
{ "email": "demo@smartcart.dev", "password": "Demo123!" }
```

Returns the same shape as register. An unknown email and a wrong password produce an **identical** `401 UNAUTHORIZED`, and the endpoint always performs a bcrypt comparison, so neither the response nor its timing reveals whether an account exists.

### `GET /api/auth/me` — user

```json
{ "user": { "id": "9f1c…", "email": "demo@smartcart.dev", "name": "Jordan Reyes", "role": "CUSTOMER", "createdAt": "…" } }
```

---

## Products

### `GET /api/products` — public

| Query             | Type    | Notes                                                        |
| ----------------- | ------- | ------------------------------------------------------------ |
| `page`, `limit`   | number  | Pagination                                                   |
| `search`          | string  | Case-insensitive across name, description, SKU and category  |
| `category`        | string  | Exact match, case-insensitive                                |
| `minPrice`, `maxPrice` | number | Inclusive bounds                                        |
| `inStock`         | `true`/`false` | Hide zero-stock products                              |
| `includeInactive` | `true`/`false` | **Admins only** — ignored for everyone else           |
| `sort`            | enum    | `newest` (default), `price_asc`, `price_desc`, `name_asc`    |

```http
GET /api/products?search=shampoo&inStock=true&sort=price_asc
```

**`200 OK`**

```json
{
  "data": [
    {
      "id": "3a7e…",
      "sku": "PC-SHMP-001",
      "name": "Citrus Grove Shampoo 500ml",
      "description": "Gentle daily shampoo with citrus extract for normal to oily hair.",
      "category": "Personal Care",
      "price": 6.49,
      "stock": 120,
      "imageUrl": "https://placehold.co/600x600/…",
      "isActive": true,
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

### `GET /api/products/categories` — public

```json
{ "data": ["Beverages", "Electronics", "Household", "Pantry", "Personal Care", "Pet Supplies", "Snacks", "Stationery"] }
```

### `GET /api/products/:id` — public

`:id` must be a UUID. Returns `{ "data": Product }`, or `404 NOT_FOUND`.

### `POST /api/products` — **admin**

```json
{
  "sku": "PC-SHMP-002",
  "name": "Citrus Grove Shampoo 1L",
  "category": "Personal Care",
  "price": 11.49,
  "stock": 40,
  "description": "The larger bottle.",
  "imageUrl": "https://example.com/shampoo.png"
}
```

`sku` is uppercased and must match `[A-Za-z0-9-]{3,32}`. `price` must be positive with at most 2 decimal places. `description`, `imageUrl` and `stock` are optional.

**`201 Created`** → `{ "data": Product }`. Duplicate SKU → `409 DUPLICATE_RECORD`.

### `PATCH /api/products/:id` — **admin**

Any subset of the create fields; at least one is required.

```json
{ "price": 12.99, "stock": 60 }
```

### `DELETE /api/products/:id` — **admin**

**Soft delete** — sets `isActive: false`. The product disappears from the catalog but past order lines remain intact.

```json
{ "data": { "…": "…", "isActive": false }, "message": "Product deactivated" }
```

---

## Orders

An order number looks like `SC-260820-K4M9QX`. Endpoints taking `:ref` accept **either** the UUID or the order number.

### `POST /api/orders` — user

```json
{
  "items": [
    { "sku": "PC-SHMP-001", "quantity": 2 },
    { "productId": "3a7e…", "quantity": 1 }
  ],
  "shippingAddress": "42 Maple Street, Springfield, IL 62704",
  "notes": ""
}
```

Each line identifies its product by `sku` **or** `productId`. Repeated products are merged into one line. Quantity is 1–100 per line, 50 lines maximum.

The whole thing runs in a transaction: stock is checked, deducted with a guarded update, and the order, its items, its first status event and the stock movements are written together. If any line fails, nothing is committed.

**`201 Created`**

```json
{
  "data": {
    "id": "c81f…",
    "orderNumber": "SC-260820-K4M9QX",
    "status": "PENDING",
    "channel": "WEB",
    "totalAmount": 12.98,
    "shippingAddress": "42 Maple Street, Springfield, IL 62704",
    "items": [
      {
        "id": "…",
        "productId": "3a7e…",
        "quantity": 2,
        "unitPrice": 6.49,
        "lineTotal": 12.98,
        "product": { "id": "3a7e…", "sku": "PC-SHMP-001", "name": "Citrus Grove Shampoo 500ml", "imageUrl": "…", "category": "Personal Care" }
      }
    ],
    "statusHistory": [{ "fromStatus": null, "toStatus": "PENDING", "note": "Order placed via WEB", "createdAt": "…" }],
    "user": { "id": "…", "name": "Jordan Reyes", "email": "demo@smartcart.dev" },
    "createdAt": "…"
  },
  "lowStockWarnings": [{ "productId": "…", "sku": "PC-TPST-004", "name": "Fresh Mint Toothpaste 120g", "remainingStock": 6 }]
}
```

`unitPrice` is a **snapshot** taken at purchase time — repricing a product never rewrites history.

Errors — `409 INSUFFICIENT_STOCK`, `404 NOT_FOUND` (unknown SKU), `400 BAD_REQUEST` (deactivated product), `422 VALIDATION_ERROR`.

### `GET /api/orders` — user

| Query    | Notes                                              |
| -------- | -------------------------------------------------- |
| `status` | Filter by `OrderStatus`                            |
| `userId` | **Admins only** — narrow to one customer           |

Customers always see only their own orders, whatever they pass. Admins see everything. Newest first.

### `GET /api/orders/:ref` — user

```json
{
  "data": { "…": "the full order" },
  "allowedTransitions": ["CONFIRMED", "CANCELLED"]
}
```

`allowedTransitions` comes from the server's state machine, so the UI never has to hardcode the lifecycle.

A customer requesting an order that belongs to someone else gets `404`, not `403`.

### `PATCH /api/orders/:ref/status` — **admin**

```json
{ "status": "CONFIRMED", "note": "Payment cleared" }
```

The lifecycle:

```
PENDING ──▶ CONFIRMED ──▶ PACKED ──▶ SHIPPED ──▶ DELIVERED
   │            │            │
   └────────────┴────────────┴──────▶ CANCELLED
```

`DELIVERED` and `CANCELLED` are terminal. Once an order has **shipped** it can no longer be cancelled. Any other move returns `409 INVALID_STATUS_TRANSITION` with `details: { from, to }`.

Moving to `CANCELLED` returns the stock and writes compensating `ORDER_CANCELLED` movements.

### `POST /api/orders/:ref/cancel` — user

```json
{ "reason": "Ordered the wrong size" }
```

A customer may cancel their **own** order while it is still cancellable. Equivalent to an admin `PATCH … {"status": "CANCELLED"}`.

---

## Inventory — **admin only**

### `GET /api/inventory/stats`

```json
{
  "data": {
    "products": { "total": 34, "active": 34, "lowStock": 4, "outOfStock": 1 },
    "orders": { "total": 3, "byStatus": { "PENDING": 1, "SHIPPED": 1, "DELIVERED": 1 } },
    "revenue": { "grossExcludingCancelled": 118.42, "currency": "USD" },
    "inventoryValue": 24310.55
  }
}
```

### `GET /api/inventory/low-stock?threshold=5`

Defaults to `LOW_STOCK_THRESHOLD`. Most urgent first.

```json
{
  "threshold": 10,
  "items": [{ "id": "…", "sku": "HH-CLNR-106", "name": "All-Purpose Cleaner Spray 1L", "category": "Household", "stock": 0, "isOutOfStock": true }]
}
```

### `POST /api/inventory/:productId/restock`

```json
{ "quantity": 50, "note": "Weekly delivery" }
```

`quantity` is 1–10,000. Returns the updated product and writes a `RESTOCK` movement.

### `PATCH /api/inventory/:productId/adjust`

Signed correction for damage, shrinkage or a recount. `note` is **required** — an unexplained adjustment is not accepted.

```json
{ "delta": -3, "note": "Damaged in transit" }
```

An adjustment that would drive stock below zero returns `400 BAD_REQUEST`.

### `GET /api/inventory/:productId/movements?limit=50`

The audit trail behind a product's current stock number, newest first.

```json
{
  "data": [
    { "id": "…", "productId": "…", "orderId": "c81f…", "delta": -2, "reason": "ORDER_PLACED", "note": "", "createdAt": "…" },
    { "id": "…", "productId": "…", "orderId": null, "delta": 50, "reason": "RESTOCK", "note": "Weekly delivery", "createdAt": "…" }
  ]
}
```

`reason` is one of `ORDER_PLACED`, `ORDER_CANCELLED`, `RESTOCK`, `MANUAL_ADJUSTMENT`.

---

## Agent

### `GET /api/agent/capabilities` — user

What the agent can do and which provider is live.

```json
{
  "provider": "mock",
  "tools": [
    { "name": "search_products", "description": "Search the SmartCart catalog…", "requiresConfirmation": false },
    { "name": "place_order", "description": "Place a real order…", "requiresConfirmation": true }
  ]
}
```

### `POST /api/agent/chat` — user

One customer turn. Send a `message`, a `confirm`, or both.

```json
{
  "conversationId": "0d9a…",
  "message": "Order 2 bottles of shampoo and check my last order status"
}
```

| Field            | Notes                                                                    |
| ---------------- | ------------------------------------------------------------------------ |
| `conversationId` | Omit to start a new conversation; the reply tells you the new id         |
| `message`        | 1–2000 characters                                                        |
| `confirm`        | `{ "toolUseId": "…", "approved": true }` — answers a pending action      |

**`200 OK` — completed turn**

```json
{
  "conversationId": "0d9a…",
  "status": "complete",
  "message": "Here's what I found:\n• Citrus Grove Shampoo 500ml (PC-SHMP-001) — $6.49, 120 in stock",
  "steps": [
    {
      "type": "tool_call",
      "tool": "search_products",
      "input": { "query": "shampoo", "limit": 5, "inStockOnly": true },
      "output": { "count": 1, "products": [] },
      "isError": false,
      "durationMs": 34
    }
  ],
  "provider": "mock"
}
```

**`200 OK` — waiting on the customer**

```json
{
  "conversationId": "0d9a…",
  "status": "confirmation_required",
  "message": "I can place that order for you.",
  "steps": [],
  "pendingAction": {
    "toolUseId": "toolu_01A…",
    "tool": "place_order",
    "input": { "items": [{ "sku": "PC-SHMP-001", "quantity": 2 }], "shippingAddress": "" },
    "summary": "Place an order for 2 × PC-SHMP-001"
  },
  "provider": "mock"
}
```

**Nothing has been executed at this point.** Reply with the same `conversationId` and:

```json
{ "conversationId": "0d9a…", "confirm": { "toolUseId": "toolu_01A…", "approved": true } }
```

`approved: false` records the refusal and lets the agent continue the conversation without acting.

If the customer sends a new `message` while an action is pending, the pending call is closed as abandoned — the agent will not quietly execute it later.

| `status`              | Meaning                                                     |
| --------------------- | ----------------------------------------------------------- |
| `complete`            | The agent finished and answered                              |
| `confirmation_required` | Waiting on approval; `pendingAction` is populated          |
| `max_steps_reached`   | Hit `AGENT_MAX_STEPS`; ask the customer to simplify          |

A `degraded: true` field means the model provider failed and the reply is a canned fallback.

### `GET /api/agent/conversations` — user

```json
{ "data": [{ "id": "0d9a…", "title": "Order 2 bottles of shampoo", "createdAt": "…", "updatedAt": "…" }] }
```

### `GET /api/agent/conversations/:id` — user

The full transcript including tool calls and results — the audit record of everything the agent did. `404` if it belongs to someone else.

### `DELETE /api/agent/conversations/:id` — user

`204 No Content`.

---

## Quick cURL walkthrough

```bash
BASE=http://localhost:4000

# 1. Sign in
TOKEN=$(curl -s -X POST $BASE/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"demo@smartcart.dev","password":"Demo123!"}' | jq -r .token)

# 2. Find something to buy
curl -s "$BASE/api/products?search=shampoo" | jq '.data[0] | {sku, name, price, stock}'

# 3. Order it
ORDER=$(curl -s -X POST $BASE/api/orders \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"items":[{"sku":"PC-SHMP-001","quantity":2}],"shippingAddress":"1 Test Way"}')
echo "$ORDER" | jq '{orderNumber: .data.orderNumber, total: .data.totalAmount}'

# 4. Ask the agent — it will pause for confirmation
REPLY=$(curl -s -X POST $BASE/api/agent/chat \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"message":"order 2 bottles of shampoo"}')
echo "$REPLY" | jq '{status, summary: .pendingAction.summary}'

# 5. Approve it
CONV=$(echo "$REPLY" | jq -r .conversationId)
TUID=$(echo "$REPLY" | jq -r .pendingAction.toolUseId)
curl -s -X POST $BASE/api/agent/chat \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d "{\"conversationId\":\"$CONV\",\"confirm\":{\"toolUseId\":\"$TUID\",\"approved\":true}}" | jq .message
```
