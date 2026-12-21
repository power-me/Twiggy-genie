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
- Schema authored: `packages/database/prisma/schema.prisma`.
- Migration / seed not yet executed (PostgreSQL binary not installed in this environment).
- Importer implemented: idempotent upsert preserving `R001`–`R120` and `D0001`–`D3000`.

## GitHub Status
- Local git repo initialized on branch `main` with incremental milestone commits.
- Remote NOT pushed yet because `gh auth status` reported no logged-in GitHub account.

## Known Issues / Limitations
- No local PostgreSQL/Docker in the Part 1 build environment.
- No GitHub auth token configured in `gh` CLI.
- `pnpm` blocked in sandbox; using npm workspaces instead.
