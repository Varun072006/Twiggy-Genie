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

## 24 Dec 2026

### Pre-Deployment Security, Constraint & Production Audit
- Verified `.env` is absent from git history and secret scan found zero leaked credentials.
- Verified Supabase security advisor: 0 warnings/errors (intentional default-deny RLS on all 14 tables).
- Hardened `src/server/auth/index.ts` (throws in production if `BETTER_AUTH_SECRET` is missing/short, added `trustedOrigins`, `useSecureCookies` on HTTPS).
- Hardened `src/server/agent/mcp-client.ts` (forwarded proxy headers for Vercel `/mcp` origin resolution) and `src/app/api/chat/route.ts` (catches AI SDK v7 `{ type: "error" }` chunks before first output for reliable fallback).
- Added security headers in `next.config.ts`, `maxDuration: 30` in `src/app/mcp/route.ts`, per-IP rate limit (60/min) in `src/app/api/eval/token/route.ts`, and daily `/api/health` cron in `vercel.json` to keep Supabase free tier active past 31 Jan.
- **Production bug caught & fixed:** Live `npm start` smoke test hit a transient Supabase TLS `CONNECTION_CLOSED`/`ECONNRESET` inside `withMcpAuth`, causing a false `401 invalid_token`. Added single-retry on transient socket errors + throttled `lastUsedAt` updates in `src/server/services/tokens.ts` and tightened `idle_timeout: 10`, `max_lifetime: 180`, `keep_alive: 10` in `src/server/db/index.ts`.
- Verified `npm run typecheck`, `npm run build` (all 20 routes), and full end-to-end production smoke test (`npm start`): security headers, 6/6 unauth `401` gates, `/api/eval/token`, REST search, all **8 MCP tools**, and `CONFIRMATION_REUSED` rejection passed 100%.

## 25 Dec 2026

### Live End-to-End Genie Chat Evals & Fixes
- Fixed `.env` typo (`GROQ_API_KE` → `GROQ_API_KEY`).
- **Eval failure #1:** `llama-3.3-70b-versatile` returned `model_not_found` on Groq, and `evals/run.ts` falsely printed `PASS` on SSE `{"type":"error"}` chunks with `tools=0`. Queried Groq `/openai/v1/models`, switched `src/server/agent/models.ts` to active open-weights `openai/gpt-oss-120b` (primary) → `openai/gpt-oss-20b` (fallback), and fixed `evals/run.ts` to fail on `STREAM_ERROR`/`EMPTY_RESPONSE`, parse real `text-delta` output, and count `tool-input-available` 1:1.
- Ran full live end-to-end chat evals (`/api/chat` → `@modelcontextprotocol/client` → `/mcp` → Supabase):
  - Standard 25 intents (`evals/results/chat-25.json`): **25/25 passed, 0 violations**, avg `1.16` tool calls, `30,953 ms` avg latency, est. `$0.0075` (free tier).
  - Hidden 15 adversarial tasks (`evals/results/hidden-chat-15.json`): **15/15 passed, 0 violations**, avg `1.33` tool calls, `34,664 ms` avg latency, est. `$0.0045` (free tier).
- **Qualitative catches fixed in `src/server/agent/prompt.ts`:**
  - Intent `112` (unknown allergen `sesame`): forbade claiming dishes are free of any allergen listed in `unknownAllergens`.
  - Intent `105` (`Dosa House 41`): forbade claiming `"I found <restaurant>"` without calling `search_restaurants` first.
- Updated `README.md` with honest numbers and failure/fix write-up.

## 26 Dec 2026

### Final PS Compliance Fixes (`outputSchema` + `unverifiedAllergenWarning`)
- Added typed Zod 4 `outputSchema` definitions for all 8 MCP tools in `src/server/mcp/schemas.ts` (`searchRestaurantsOutputSchema`, `getMenuOutputSchema`, `cartViewOutputSchema`, `previewOrderOutputSchema`, `placeOrderOutputSchema`, `trackOrderOutputSchema`, `cancelOrderOutputSchema`).
- Updated `src/server/mcp/register-tools.ts` to attach `outputSchema` on all 8 `server.registerTool(...)` definitions and return both `content` (JSON text) and validated `structuredContent`.
- Added explicit `unverifiedAllergenWarning` field in `src/server/services/search.ts` (`searchRestaurantsForUser`, `getMenuForUser`) whenever `unknownAllergens` is non-empty (e.g. `sesame`).
- Expanded `tests/mcp-schemas.test.ts` to validate all 8 output schemas.
- Verified:
  - `npm run typecheck` — 0 errors
  - `npm test` — 5/5 runnable suites, **41/41 passed** (4 DB-gated integration tests skipped without `.env`)
  - `npm run build` — succeeded in 2.3s across all 20 routes
  - Live `npm start` smoke test — `/api/health` connected, security headers present, 6/6 unauth `401` gates, exact 8 MCP tools advertise **both `inputSchema` and `outputSchema`**, all 8 return validated `structuredContent`, `unverifiedAllergenWarning` returned for `sesame`, full order lifecycle + `CONFIRMATION_REUSED` blocked.
  - Live intent `112` (`sesame`) rerun — model now explicitly states *"the menu data can’t guarantee they’re free of sesame (cross-contamination is possible)"* instead of claiming dishes are safe.
