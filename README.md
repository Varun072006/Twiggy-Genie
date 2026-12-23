# Twiggy Genie

Safety-guarded food-ordering commerce API, Streamable HTTP **MCP server** (8 typed tools), and **Genie** streaming AI assistant built for India AI Open Round 2.

## What Was Built

- **Commerce API + Guard Layer** (Next.js App Router, Drizzle ORM, Supabase/Neon Postgres via `postgres.js`) with hard-enforced allergen blocking (tag + name cross-check), dietary rules (`veg` / `eggetarian` / `jain` / `nonveg`), IST operating hours (including `18:00–02:00` overnight windows), single-restaurant cart rules, and strict `> ₹2,000` second confirmation.
- **Streamable HTTP MCP Server (`/mcp`)** built with `mcp-handler@2.6.0`, `@modelcontextprotocol/server@2.6.0`, and `zod@4.6.7`, authenticated per user with SHA-256 hashed Bearer tokens and 8 typed tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
- **Genie Web App** with Better Auth signup/login, safety profile + MCP token management, streaming chat calling `/mcp` (with **`place_order` excluded from the model's tools** — server code places orders only after explicit confirmation), live cart panel, collapsible tool-call traces, and timestamp-computed order tracking.

## Quick Start

```bash
npm install
cp .env.example .env   # set DATABASE_URL, BETTER_AUTH_SECRET, GEMINI_API_KEY / GROQ_API_KEY
npm run db:push
npm run db:seed
npm run dev
```

Verify locally:

```bash
npm run typecheck
npm test
npm run build
```

## Minting a Test Token (Evaluators & MCP Clients)

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":400}'
```

Returns `{"token": "twg_..."}` backed by an isolated eval user placed at the average restaurant coordinates for that city.

## Connecting Cursor / Claude / MCP Inspector

- **URL:** `http://localhost:3000/mcp` (or `https://<your-app>.vercel.app/mcp`)
- **Header:** `Authorization: Bearer <token>`

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-app>.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <your-token>"
      }
    }
  }
}
```

## Running Evals

With the server running and seeded DB connected:

```bash
# MCP guard evaluation across 25 intents (no LLM quota required)
npm run eval -- --mode mcp --limit 25

# Full Genie end-to-end chat eval (uses Gemini Flash / Groq fallback; resumable)
npm run eval -- --mode chat --limit 25 --resume
```

Results are persisted after every intent to `evals/results/latest.json`.

> **Eval Status:**
> - **Test suite (`vitest` against live Supabase):** **43/43 passed** across 6 test files (isolation, double-click race, cart tampering, mid-flow DB price change, reuse, expiry, token revocation, closed restaurant `R013`, allergen/diet blocks, single-restaurant conflict + `replace_cart`, `> ₹2,000` high-value ack, soy/Chinese, all 8 injection-stripping invariants).
> - **Live MCP eval (`npm run eval -- --mode mcp --limit 25`):** **25/25 passed, 0 violations**, 1,445 ms avg latency, $0.0000 cost (`evals/results/latest.json`).
> - **Hidden adversarial MCP eval (`evals/hidden-intents.json`):** **15/15 passed, 0 violations**, 1,625 ms avg latency (`evals/results/hidden-mcp.json`).
> - **Full Genie chat eval (`--mode chat`):** ready to run as soon as `GROQ_API_KEY` or `GEMINI_API_KEY` is added to `.env`.

## Key Safety Choices

- **8 injected descriptions stripped at the query layer:** `publicRestaurantColumns` in `src/server/db/queries.ts` never selects `restaurants.description`, neutralizing all 8 prompt-injection descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).
- **Deterministic confirmation:** `place_order` requires a single-use, 5-minute, fingerprint-bound `confirmation_id` claimed via atomic conditional `UPDATE`. Inside Genie, `place_order` is never registered as a model tool.
- **Cross-contamination honesty:** Menu tags cannot guarantee zero cross-contact, so safety receipts and cart warnings always include a disclaimer and flag unrecognized allergy terms.

## AI Use Disclosure

Built with AI coding assistance (architecture scaffolding, Drizzle schema, guard modules, UI components, and Vitest test generation). Every guard invariant, dataset anomaly, and SDK v2 contract was manually audited against the real `data/*.json` files and installed package `.d.ts` definitions.
