# Twiggy Genie — Project State

**Last updated:** Part 1 complete (implementation, tests, eval harness, docs).

## Implementation Status
- [x] Workspace & dataset inspected (`data/raw/` preserved unchanged: 120 restaurants, 3,000 dishes, 40 intents; 8 prompt-injection descriptions documented in `docs/DATASET_NOTES.md`).
- [x] Monorepo initialized (npm workspaces + strict TypeScript base config).
- [x] `packages/shared`: diet/allergen normalizers, fail-closed safety checks, deterministic ETA formula, prompt-injection sanitizer, explicit confirmation detector.
- [x] `packages/validation`: Zod schemas for auth, profile, mandatory `/api/eval/token`, commerce, cart, order, MCP tools, and agent chat.
- [x] `packages/database`: Prisma PostgreSQL schema (all required entities + indexes + cascades) + idempotent dataset importer (`scripts/import-dataset/index.ts`).
- [x] `packages/commerce`: auth (bcrypt + JWT), profiles, `createEvalUserAndToken`, restaurant/menu search with ETA & sanitization, cart with strict guardrails, order preview/confirm/place (atomic single-use confirmation ID + ₹2,000 gate), lifecycle simulator, preference memory.
- [x] `apps/mcp-server`: Official `@modelcontextprotocol/sdk` Streamable HTTP MCP server with Bearer JWT auth and exact 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
- [x] `packages/agent`: Vercel AI SDK Genie agent (Gemini/OpenAI/Anthropic configurable + deterministic offline fallback), live tool-call traces, clarifying-question & explicit-confirmation policies.
- [x] `apps/api`: Fastify server exposing `/health`, `/mcp`, `POST /api/eval/token`, auth/profile, restaurants/menus, cart, orders, and SSE `/api/agent/chat`.
- [x] `apps/web`: Next.js 15 App Router frontend (Landing, Auth, Genie SSE Chat + tool traces + confirmation card, Live Cart, Order Tracking, Profile + Preferences).
- [x] Test suites (`tests/unit`, `tests/integration`, `tests/security`, `tests/mcp`, `tests/e2e`), evaluation harness (`scripts/evaluations/run-eval.ts`), `docker-compose.yml`, `README.md`, `ARCHITECTURE.md`.

## Remaining / Deferred to Part 2
- `npm install` + `npm run build` / TypeScript compilation verification.
- Start PostgreSQL, run `npm run db:generate && npm run db:push && npm run db:import` (verify 120 restaurants & 3,000 dishes imported, 0 duplicates).
- Run `npm run test:unit` and live suites (`RUN_LIVE_TESTS=true`).
- Run `npm run eval` (25–40 intents) and record real metrics.
- Verify MCP Inspector / Cursor / Claude Desktop compatibility against `/mcp`.
- Authenticate GitHub CLI (`gh auth login`), create public repository `twiggy-genie`, and push `main` preserving all commits.
- Deploy API, MCP server, PostgreSQL, and Next.js frontend when ready.

## Environment Variables Required
See `.env.example`: `DATABASE_URL`, `JWT_SECRET`, `CONFIRMATION_TTL_SECONDS`, `ORDER_BUDGET_HIGH_THRESHOLD`, `API_PORT`, `CORS_ORIGIN`, `MCP_PORT`, `NEXT_PUBLIC_API_URL`, `LLM_PROVIDER`, `LLM_MODEL`, and provider key (`GEMINI_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`).

## Database & Dataset Status
- **Managed PostgreSQL created:** Supabase project `twiggy-genie` (`jqkarhtsgbfkwpxzmbkk`, region `ap-south-1`, `https://jqkarhtsgbfkwpxzmbkk.supabase.co`, status `ACTIVE_HEALTHY`).
- **Schema migration applied:** All 10 tables created in `public` (`User`, `Restaurant`, `Dish`, `Cart`, `CartItem`, `Order`, `OrderItem`, `OrderStatusHistory`, `OrderConfirmation`, `PreferenceMemory`) with indexes and FKs via `supabase_mcp:apply_migration`.
- **Security advisory:** RLS is currently disabled on those 10 tables in Supabase `public`. Enable RLS to lock down Supabase Data API access (Prisma connects as `postgres` role and bypasses RLS).
- **Seed status:** **COMPLETE** — 120/120 restaurants, 3,000/3,000 dishes, 8 prompt-injection descriptions flagged, 0 invalid records (92.2s via IPv4 Session pooler).

## Part 2 Build, Live Test & Evaluation Verification
- `npm install`: OK (316 packages).
- `npm run build`: PASS across all 8 workspaces (`@twiggy/shared`, `@twiggy/validation`, `@twiggy/database`, `@twiggy/commerce`, `@twiggy/agent`, `@twiggy/mcp-server`, `@twiggy/api`, `@twiggy/web`). Next.js generated 8/8 static pages.
- Fixed in `94d190d`: TS types in `importer.ts`, `OrderStatus` import in `orders.ts`, error narrowing in `app.ts`, build order (`@twiggy/mcp-server` before `@twiggy/api`), and `isExplicitOrderConfirmation("Yes, confirm order")` regex.
- `RUN_LIVE_TESTS=true npx vitest run`: **5/5 files, 18/18 PASS** (`guardrails.test.ts` 7/7, `dataset-integrity.test.ts` 4/4, `api.test.ts` 3/3, `mcp-contract.test.ts` 3/3, `confirmation-security.test.ts` 1/1).
- `EVAL_LIMIT=40 npx tsx scripts/evaluations/run-eval.ts`: **40/40 intents evaluated** (deterministic planner mode, `$0.00` LLM cost): **29 passed, 11 blocked unsafe, 0 partial, 0 failed**, **0 allergen/diet/budget/unauthorized-order violations**, avg **0.85 tool calls**, avg **473 ms latency**.
- Fixed `RATE_LIMIT_MAX` configurability (default `300/min`) in `apps/api/src/app.ts` and added HTTP status guards + CSV export in `scripts/evaluations/run-eval.ts`.

## Production Deployment Status
- **Database:** Supabase PostgreSQL `twiggy-genie` (`jqkarhtsgbfkwpxzmbkk`, `ap-south-1`, `ACTIVE_HEALTHY`, **120 restaurants**, **3,000 dishes**, **RLS enabled on 10/10 tables**, 0 advisories).
- **Backend API & MCP:** `https://twiggy-genie-dx5x.onrender.com` (Render Free Docker) — `/health` HTTP 200, **18/18 live tests PASS** after Prisma timeout fix (`89068e0`).
- **Frontend:** `https://twiggy-genie-l7n0iicdv-home-da35.vercel.app` (Vercel) — **HTTP/2 200**, public & incognito-accessible (no SSO redirect).
- **LLM Note:** Migrated Gemini runner to official `@google/genai` (`packages/agent/src/gemini.ts`), preserving `thoughtSignature` across multi-step tool calls for `gemini-3.5-flash-lite`. Verified live: `providerUsed: gemini:gemini-3.5-flash-lite`, `toolCalls: [search_restaurants:success, search_restaurants:success]`, fluent Hinglish reply with zero errors.
- **Bonus Features (100% free / zero subscriptions):** Hinglish ordering (LLM + fallback + explicit confirmation regex), browser Web Speech API voice ordering (`en-IN`), time-based recommendation chips, and live inline order tracking card inside Genie chat.

## GitHub Status
- Repository: `https://github.com/power-me/Twiggy-genie.git`
- Branch: `main` (commit history preserved, tagged `v1.0.0`).

## Known Issues / Limitations
- No local PostgreSQL/Docker in the Part 1 build environment.
- No GitHub auth token configured in `gh` CLI.
- `pnpm` blocked in sandbox; using npm workspaces instead.
