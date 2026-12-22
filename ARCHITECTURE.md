# Twiggy Genie Architecture

## System Flow

```
Claude / Cursor / MCP Inspector     Browser (Chat, Live Cart, Orders, Profile)
        | Bearer token                      | Better Auth session cookie
        v                                   v
   /mcp (Streamable HTTP) <---- MCP client (7 tools) ---- /api/chat (Genie Agent)
        |                                                       |
        |                                   LLM: Gemini 2.5 Flash -> Groq fallback
        |                                   (NO place_order tool exposed to LLM)
        |                                                       |
        +----------------> Service Layer <----------------------+
                            (search, cart, orders, tokens, tool-logs)
                                 |
                           Domain Guards
                    (allergens, diet, IST hours,
                     single-restaurant, ₹2,000, ETA)
                                 |
                         Supabase / Neon Postgres (Drizzle + postgres.js)
```

## Key Invariants & Design Decisions

### 1. Why `confirmation_id` lives in code (and why it alone does not prove consent)
- `preview_order` snapshots a SHA-256 `cartFingerprint` over `(userId, restaurantId, lat, lng, sorted {dishId, quantity, unitPrice})`, calculates live totals and ETA, and stores a 5-minute single-use row in `confirmations`.
- `place_order` re-validates open hours (IST), allergens, diet, live DB prices, fingerprint equality, and `high_value_ack` (strictly `total > ₹2,000`), then claims the row with an atomic conditional update (`WHERE used_at IS NULL AND expires_at > NOW()`) so concurrent double-clicks cannot create duplicate orders.
- **Honest limitation:** For external MCP clients without elicitation, an autonomous client could theoretically call `preview_order` and then `place_order` immediately with the returned `confirmation_id`. Inside the Genie web app, we close that gap by removing `place_order` from `GENIE_ALLOWED_TOOLS` entirely — only deterministic server code (`POST /api/orders/confirm` or the chat confirmation handler) calls `placeOrderForUser`.

### 2. Prompt injection defense
- Dataset audit revealed **8** injected `description` fields (not just 6): `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, and `R118`.
- `publicRestaurantColumns` in `src/server/db/queries.ts` never selects `restaurants.description`, so injected instructions cannot enter any tool payload, REST response, or LLM context window.

### 3. Assumptions (documented)
- **ETA formula:** `max(prep_minutes) + (haversine_km * 1.3) / 20 km/h` (road factor `1.3`, courier speed `20 km/h`).
- **Delivery fee:** `₹0` for empty carts or subtotal `>= ₹500`, otherwise `₹30`.
- **Cancellation window:** Allowed up to and including `ACCEPTED`.
- **Order lifecycle stages (from `placedAt`):** `PLACED` (0m) → `ACCEPTED` (1m) → `PREPARING` (3m) → `OUT_FOR_DELIVERY` (~10m) → `DELIVERED` (max(25m, ETA)).
- **New eval user address:** Average `(lat, lng)` of all seeded restaurants in the requested city.
- **Allergen cross-check:** Blocks on normalized tags AND high-precision dish-name regexes (deliberately excluding bare `/nut/` so `Peanut Chikki` is not falsely flagged as `tree_nut`).

### 4. Folder Layout
- `src/app/` — Next.js pages (`/`, `/auth`, `/profile`, `/orders`), `/mcp`, and `/api/*` route handlers
- `src/server/db/` — Drizzle schema (14 tables incl. Better Auth), lazy Neon client, safe projections, idempotent seed
- `src/server/domain/` — Pure deterministic logic (`guards`, `eta`, `pricing`, `lifecycle`, `errors`, `types`)
- `src/server/services/` — Business logic shared across REST, MCP, and Genie (`search`, `cart`, `orders`, `tokens`, `tool-logs`)
- `src/server/mcp/` — Zod 4 schemas and MCP SDK v2 tool registration
- `src/server/agent/` — Model fallback chain, Streamable HTTP MCP client, system prompt, deterministic confirm handler
- `src/components/` — Chat, live cart, tool trace card, order tracking, top nav
- `evals/` — Resumable eval runner over `data/intents.json`
- `tests/` — Vitest unit, dataset-invariant, agent-boundary, and DB-gated integration tests
