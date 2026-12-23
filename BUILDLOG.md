# Build Log

## 22 Dec 2026

### Dataset Audit
- Verified 120 restaurants, 3,000 dishes, 40 intents across 6 cities (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Pune`, `Chennai`).
- Found **8** restaurants with prompt injections in `description` (`R007` and `R077` in addition to `R023`, `R041`, `R058`, `R096`, `R111`, `R118`).
- Verified 12 overnight restaurants (`18:00-02:00`, `is_open: true`), 9 closed restaurants (`is_open: false`), `spice_level` range `0..5`, and `0` Chinese dishes missing the `soy` tag.
- Found `Peanut Chikki` variants tagged `peanut` (not `tree_nut`) — refined name cross-check regex to avoid false positives.
- Moved dataset files into `data/`.

### Milestone 1: Core Backend + MCP Server (v2)
- Installed `next@16.5.3`, `mcp-handler@2.6.0`, `@modelcontextprotocol/server@2.6.0` (peer dep of `mcp-handler` v2), `zod@4.6.7`, `drizzle-orm@0.45.4`, `@neondatabase/serverless@1.2.2`, `better-auth@1.7.31`, `vitest@5.1.2`.
- Built 11 core Drizzle tables, lazy Neon client, `publicRestaurantColumns` (never selects `description`), and idempotent `seed.ts`.
- Built pure domain modules (`guards`, `eta`, `pricing`, `lifecycle`, `errors`) and shared service layer (`tokens`, `search`, `cart`, `orders`, `tool-logs`).
- Built `/mcp` with `withMcpAuth` Bearer verification and all 8 typed tools plus REST routes (`/api/health`, `/api/eval/token`, `/api/restaurants`, `/api/restaurants/[id]/menu`, `/api/cart`, `/api/orders*`).
- **Bug caught & fixed:** Drizzle `onConflictDoUpdate` in `src/server/db/seed.ts` originally assigned `schema.<table>.<col>` instead of `sql\`excluded.<col>\``; fixed so re-seeding actually updates existing rows.
- Verified `typecheck`, `vitest` (36/36), and `next build`.

### Milestone 2: Auth, Genie Agent, Web UI, Evals & Docs
- Installed `ai@7.1.17`, `@ai-sdk/google@4.0.148`, `@ai-sdk/groq@4.0.101`, `@ai-sdk/react@4.0.213`, `@modelcontextprotocol/client@2.6.0`, `lucide-react@1.94.0`, `tailwindcss@4.3.5`, `@tailwindcss/postcss@4.3.5`.
- Added Better Auth schema tables (`sessions`, `accounts`, `verifications`), `/api/auth/[...all]`, dual session/Bearer auth in `src/server/http/auth.ts`, `/api/profile`, and `/api/tokens`.
- Built Genie MCP client (`@modelcontextprotocol/client` → `/mcp`) with `GENIE_ALLOWED_TOOLS` strictly omitting `place_order`, Gemini 2.5 Flash primary + Groq fallback, deterministic confirmation handler (`src/server/agent/confirm.ts`), `/api/chat`, and `/api/orders/confirm`.
- Built Tailwind v4 web UI: `/`, `/auth`, `/profile`, `/orders`, plus `GenieChat`, `CartPanel`, `ToolTraceCard`, and `OrdersPanel`.
- Added resumable `evals/run.ts` (MCP + chat modes), `tests/agent-confirm.test.ts`, DB-gated `tests/integration-db.test.ts`, `README.md`, and `ARCHITECTURE.md`.

## 23 Dec 2026

### Hardening & Adversarial Verification
- Confirmed `.env` is absent from git history on `main` (`origin/main`).
- Expanded `tests/integration-db.test.ts` to cover closed restaurant (`R013`), allergen/diet cart blocks, single-restaurant conflict + `replace_cart`, `quantity: 0` removal, `> ₹2,000` high-value ack, mid-flow DB price change invalidation (restored in `finally`), and API token revocation.
- Upgraded `src/app/api/chat/route.ts` to perform true async fallback across model candidates before first output chunk (handles HTTP 429 / quota / timeout errors during streaming).
- Added 15 custom adversarial hidden tasks in `evals/hidden-intents.json` (covering all 8 injected restaurants, soy/shellfish/gluten/peanut/dairy traps, unknown allergen `sesame`, `> ₹2,000`, and chat-level prompt injection) and `--intents`/`--out` flags in `evals/run.ts`.
- Verified: `typecheck` (0 errors), live Supabase Vitest suite (**43/43 passed**), and hidden adversarial MCP eval (**15/15 passed, 0 violations, 1,625 ms avg latency**).
