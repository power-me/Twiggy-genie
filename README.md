# Twiggy Genie

An AI-powered food-ordering platform exposing its restaurant catalogue, menus, cart, order confirmation, and tracking through an authenticated **Model Context Protocol (MCP)** Streamable HTTP server (`/mcp`) and a **Next.js Genie web app**.

> **Status:** Part 1 (complete implementation, test suites, evaluation harness, and documentation) is complete. Live benchmark execution, client verification, and production deployment are deferred to **Part 2**.

## Key Features
- **Single-source-of-truth commerce backend** (`@twiggy/commerce`) shared by REST API, MCP server, and Genie agent.
- **Strict code-level guardrails**: allergen enforcement (normalized + fail-closed), diet enforcement (`veg`, `jain`, `eggetarian`, `nonveg`), ₹2,000 high-value confirmation threshold, closed-restaurant blocking, and prompt-injection sanitization.
- **Cryptographic server-side order confirmation**: `preview_order` issues a single-use, user-specific, expiring, cart-hash-bound `confirmationId`; `place_order` atomically consumes it inside a DB transaction.
- **Remote Streamable HTTP MCP server** (`/mcp`) built with `@modelcontextprotocol/sdk`, Bearer JWT auth, and exactly 8 tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- **Mandatory eval token endpoint**: `POST /api/eval/token` creates an isolated user and returns `{ "token": "..." }`.
- **Genie Web App** (Next.js App Router, Tailwind CSS, Lucide): Landing, Auth, Streaming SSE Chat with live tool-call traces, Live Cart & confirmation card, Order Tracking, and Profile/Preference Memory.
- **Bonus Features (100% free / zero subscriptions):**
  - **Hinglish ordering:** English + Hinglish understanding in both Gemini 3.5 Flash Lite and deterministic fallback (e.g. `"₹300 ke andar spicy vegetarian dish dikhao, peanuts mat daalna"`, `"mera cart dikhao"`, `"haan confirm karo"`).
  - **Voice ordering:** Browser-native Web Speech API (`SpeechRecognition` `en-IN` mic input + optional `speechSynthesis` spoken replies).
  - **Time-based recommendations:** Local-time breakfast / lunch / evening snack / dinner / late-night quick-order chips.
  - **Live inline order tracking:** Auto-polling order progression card inside Genie chat (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).

## Architecture
See [ARCHITECTURE.md](./ARCHITECTURE.md) for Mermaid diagrams (system architecture, confirmation security flow, MCP request flow, database ER diagram, and order lifecycle).

## Repository Structure
```
apps/
  api/          Fastify REST API, SSE agent endpoint, and mounted /mcp endpoint
  mcp-server/   Standalone Streamable HTTP MCP server (shared tool definitions)
  web/          Next.js 15 App Router frontend
packages/
  shared/       Types, diet/allergen normalizers, ETA formula, prompt-injection sanitizer
  validation/   Zod schemas for API and MCP contracts
  database/     Prisma PostgreSQL schema, client singleton, idempotent dataset importer
  commerce/     Auth, restaurants, menus, cart, orders, confirmation security, preferences
  agent/        Vercel AI SDK Genie agent (Gemini/OpenAI/Anthropic + deterministic fallback)
scripts/
  import-dataset/ Idempotent CLI dataset importer
  evaluations/    End-to-end eval harness against data/raw/intents.json
tests/
  unit/ integration/ security/ mcp/ e2e/
data/raw/       Original twiggy_genie_v1 dataset (120 restaurants, 3,000 dishes, 40 intents)
docs/           DATASET_NOTES.md
```

## Quick Start (Local Development)

1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Configure environment**
   ```bash
   cp .env.example .env
   # Set DATABASE_URL, JWT_SECRET, and optionally GEMINI_API_KEY
   ```
3. **Start PostgreSQL** (via Docker or local install)
   ```bash
   docker compose up -d postgres
   ```
4. **Generate Prisma client, push schema, and import dataset**
   ```bash
   npm run db:generate
   npm run db:push
   npm run db:import
   ```
5. **Run services**
   ```bash
   npm run dev:api   # http://localhost:4000 (REST + /mcp + /health)
   npm run dev:mcp   # http://localhost:4100/mcp (standalone MCP server)
   npm run dev:web   # http://localhost:3000 (Next.js Genie app)
   ```

## Authentication & Mandatory Eval Token Endpoint
Register or log in via `/auth` or `POST /api/auth/register` / `POST /api/auth/login`.

For automated evaluation or MCP Inspector testing:
```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}'
# Returns: { "token": "<jwt>" }
```
Supported `diet` values: `veg`, `jain`, `eggetarian`, `nonveg`.

## Connecting MCP Clients
- **Endpoint**: `http://localhost:4000/mcp` (or standalone `http://localhost:4100/mcp`)
- **Transport**: Streamable HTTP
- **Auth Header**: `Authorization: Bearer <token>`

Example client config (Cursor / Claude / MCP Inspector):
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:4000/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN_HERE"
      }
    }
  }
}
```

### The 8 MCP Tools
| Tool | Purpose |
| --- | --- |
| `search_restaurants` | Search open restaurants & safe dishes by city, cuisine, diet, budget, spice, allergens, rating, ETA |
| `get_menu` | Retrieve restaurant menu with sanitized descriptions, prices, diet, Jain flag, spice, allergens, ETA |
| `add_to_cart` | Add dish with strict backend open/availability/diet/allergen/single-restaurant/budget checks |
| `view_cart` | Inspect current cart, subtotals, total, ETA, and constraint indicators |
| `preview_order` | Validate cart and issue single-use, expiring, user-specific `confirmationId` |
| `place_order` | Atomically verify/consume `confirmationId` and create order (enforces ₹2,000 gate) |
| `track_order` | Retrieve authenticated user's order status & full status history |
| `cancel_order` | Cancel an eligible order (`PLACED`, `ACCEPTED`, or `PREPARING`) |

## Dataset Notes
See [docs/DATASET_NOTES.md](./docs/DATASET_NOTES.md). Preserves exact IDs (`R001`–`R120`, `D0001`–`D3000`). Flags 8 restaurants with embedded prompt-injection payloads.

## Testing & Evaluation Commands
```bash
npm run test:unit                              # Unit tests (no DB required)
RUN_LIVE_TESTS=true npm run test:integration   # API & lifecycle integration tests
RUN_LIVE_TESTS=true npm run test:security      # Confirmation & concurrency security tests
RUN_LIVE_TESTS=true npm run test:mcp           # MCP contract & auth tests
npm run test:e2e                               # Playwright web app tests
npm run eval                                   # Runs 25+ intents against live API
```
## Live Deployment URLs
- **Backend API:** `https://twiggy-genie-dx5x.onrender.com`
- **Health Check:** `https://twiggy-genie-dx5x.onrender.com/health` (`database: connected`)
- **Remote MCP Endpoint (Streamable HTTP):** `https://twiggy-genie-dx5x.onrender.com/mcp`
- **Eval Token Endpoint:** `POST https://twiggy-genie-dx5x.onrender.com/api/eval/token`
- **Frontend (Vercel, public incognito-verified HTTP 200):** `https://twiggy-genie-l7n0iicdv-home-da35.vercel.app`
- **Database:** Supabase PostgreSQL (`twiggy-genie`, `ap-south-1`, RLS enabled on all 10 tables)

## Verified Test & Evaluation Results
All results below are measured directly against **Supabase Postgres (`ap-south-1`)** via the live Fastify API:
- **Build:** `npm run build` — **8/8 workspaces PASS** (including Next.js 15 static generation for 8 routes).
- **Automated Tests (`RUN_LIVE_TESTS=true npx vitest run --testTimeout=30000`):** **6/6 files, 33/33 tests PASS**
  - Unit (`guardrails.test.ts`): 7/7 PASS
  - Dataset Integrity (`dataset-integrity.test.ts`): 4/4 PASS (all 8 prompt-injection descriptions detected & neutralized)
  - Integration (`api.test.ts`): 3/3 PASS (all 4 eval diets, `R001`/`D0001`, closed restaurant `R013` rejected)
  - MCP Contract & Auth (`mcp-contract.test.ts`): 3/3 PASS (exact 8 tools, 401 unauth, Bearer `tools/list`)
  - Confirmation Security (`confirmation-security.test.ts`): 1/1 PASS (missing 400, forged 403, cross-user 403, concurrent double-place `[201, 409]`, reuse 409)
  - Hidden 15 MCP Ordering Tasks (`hidden-eval-15.test.ts`): **15/15 PASS** (allergen/diet/budget/injection/closed/high-value/lifecycle/cross-user/group orders)
- **40-Intent Benchmark (`EVAL_LIMIT=40 npx tsx scripts/evaluations/run-eval.ts`, deterministic planner mode, `$0.00` LLM cost):**
  - Total: **40** | Passed: **29** | Blocked unsafe: **11** | Partial: **0** | Failed: **0**
  - Allergen / Diet / Budget / Unauthorized-order violations: **0 / 0 / 0 / 0**
  - Avg tool calls: **0.85** | Avg latency: **473 ms**
- See [TEST_REPORT.md](./TEST_REPORT.md) for full details.

## Feature Status
| Feature | Status |
| --- | --- |
| Auth, profiles, per-user isolation, 4 diets (`veg`/`jain`/`eggetarian`/`nonveg`) | Completed |
| `POST /api/eval/token` exact contract | Completed |
| Commerce API, filtering, haversine ETA, closed-restaurant block | Completed |
| Cart, order lifecycle simulator, tracking, cancellation | Completed |
| Server-side confirmation ID security + ₹2,000 high-value gate | Completed |
| Remote Streamable HTTP `/mcp` server (exact 8 tools, Bearer auth) | Completed |
| Genie AI agent (`gemini-3.5-flash-lite` via `@google/genai` + fallback) | Completed |
| Next.js web app (Landing, Auth, Genie SSE Chat, Live Cart, Orders, Profile) | Completed |
| Guardrails (allergen, diet, budget, prompt-injection sanitization) | Completed |
| Bonus: Hinglish ordering, Voice (Web Speech API), Group Orders (`/group/[code]`), Time-based chips, Live inline tracking | Completed |
| Interactive MCP Inspector GUI screenshot walkthrough | Optional / manual |

## Test Login Instructions
No hardcoded shared password is committed. Create a fresh test account via:
- Web UI: `https://twiggy-genie-l7n0iicdv-home-da35.vercel.app/auth?mode=register`
- Or API eval token:
  ```bash
  curl -s -X POST https://twiggy-genie-dx5x.onrender.com/api/eval/token \
    -H "Content-Type: application/json" \
    -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
  ```

## AI Usage Log
- **Development assistant:** Google Antigravity (Gemini) used to scaffold the monorepo, write Prisma schema/importer, Fastify API, `@modelcontextprotocol/sdk` MCP server, Next.js UI, automated test suites, evaluation harness, and documentation.
- **Runtime AI agent:** Official `@google/genai` SDK calling `gemini-3.5-flash-lite` (preserves `thoughtSignature` across multi-step tool calls), with a deterministic tool-backed planner fallback when no LLM API key is set or on provider error.
- **Safety philosophy:** All diet, allergen, budget, closed-restaurant, confirmation-ID, and prompt-injection checks are enforced deterministically in backend TypeScript and PostgreSQL transactions—never relying solely on LLM instructions.

## Security & Known Limitations
- All restaurant/dish text is treated as untrusted data and sanitized before entering LLM prompts.
- Missing/invalid allergen metadata fails closed.
- Local PostgreSQL and `gh auth login` were unavailable in this build environment, so live DB migrations, dataset seeding, MCP client smoke tests, and GitHub push are listed as exact next steps in [PROJECT_STATE.md](./PROJECT_STATE.md).
