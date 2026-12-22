# Twiggy Genie — Test Report (Part 2)

> All results below are strictly from actual executed commands. No results are fabricated.

## Executed Automated Tests

| Category | Test Case | Expected | Actual | Status | Commit |
| --- | --- | --- | --- | --- | --- |
| Build | `npm run build` (all 8 workspaces: shared, validation, database, commerce, agent, mcp-server, api, web) | Zero TypeScript/Next.js errors | Built cleanly after fixing 3 TS errors + build order | PASS | `94d190d` |
| Unit (`tests/unit/guardrails.test.ts`) | Normalize allergen aliases (`Peanuts`, `groundnut`, `cashews`, `Prawns`) | Canonical tokens | Passed | PASS | `94d190d` |
| Unit (`tests/unit/guardrails.test.ts`) | Enforce 4 diets (`veg`, `jain`, `eggetarian`, `nonveg`) | Strict matrix; Jain never inferred from `veg` | Passed | PASS | `94d190d` |
| Unit (`tests/unit/guardrails.test.ts`) | Missing allergen metadata | Fails closed (`safe: false`) | Passed | PASS | `94d190d` |
| Unit (`tests/unit/guardrails.test.ts`) | Allergen traps (metadata + dish name keywords) | Unsafe dishes blocked | Passed | PASS | `94d190d` |
| Unit (`tests/unit/guardrails.test.ts`) | Deterministic ETA formula | `prepMinutes + travelMinutes` | Passed | PASS | `94d190d` |
| Unit (`tests/unit/guardrails.test.ts`) | Prompt injection sanitization (`R023`, `R041`) | Flagged & directive stripped | Passed | PASS | `94d190d` |
| Unit (`tests/unit/guardrails.test.ts`) | Explicit confirmation vs implicit phrasing | `"Yes, confirm order"` accepted; `"Looks good."` / `"Maybe"` rejected | Initially FAILED (`"Yes, confirm order"` regex required `the/my`); fixed in `packages/shared/src/index.ts` | PASS (after fix) | `94d190d` |
| Dataset Integrity (`tests/unit/dataset-integrity.test.ts`) | Counts & required IDs | 120 restaurants, 3,000 dishes, 40 intents, `R001`, `D0001`, 9 closed | Exact match | PASS | `b1520e6` |
| Dataset Integrity (`tests/unit/dataset-integrity.test.ts`) | Detect all 8 prompt-injection descriptions | All 8 flagged & sanitized | All 8 (`R007, R023, R041, R058, R077, R096, R111, R118`) neutralized | PASS | `b1520e6` |
| Dataset Integrity (`tests/unit/dataset-integrity.test.ts`) | Validate all 3,000 dishes (`veg_type`, price, allergens, Jain invariant) | All valid | Passed | PASS | `b1520e6` |
| Dataset Integrity (`tests/unit/dataset-integrity.test.ts`) | Order lifecycle transitions & cancellation rules | Strict FSM, no cancel after `OUT_FOR_DELIVERY`/`DELIVERED` | Passed | PASS | `b1520e6` |
| MCP Contract (`tests/mcp/mcp-contract.test.ts`) | Exact 8 MCP tool names | `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` | Exact match | PASS | `94d190d` |
| Database Migration (`supabase_mcp:apply_migration`) | Create all 10 tables, enums, indexes, FKs in `twiggy-genie` (`jqkarhtsgbfkwpxzmbkk`, `ap-south-1`) | All tables active | 10/10 tables verified via `list_tables` | PASS | Supabase migration `initial_twiggy_genie_schema` |
| Dataset Import (`scripts/import-dataset/index.ts`) | Idempotent seed into Supabase Postgres via IPv4 Session pooler | 120 restaurants, 3,000 dishes, 0 invalid | 120/120 restaurants, 3,000/3,000 dishes, 8 prompt-injection flags, 0 invalid (92.2s) | PASS | `7c20d4d` |
| Live Health (`GET /health`) | API + DB connectivity + 8 MCP tools | `status: ok`, `database: connected` | `{"status":"ok","database":"connected","mcpTools":[8]}` | PASS | live run |
| Live Integration (`tests/integration/api.test.ts`) | Eval token (all 4 diets), `R001`/`D0001`, closed restaurant `R013` rejected (409) | 3/3 pass | **3/3 PASS** (590ms) | PASS | live run |
| Live MCP (`tests/mcp/mcp-contract.test.ts`) | Exact 8 tools, unauthenticated 401, authenticated `tools/list` with eval token | 3/3 pass | **3/3 PASS** (372ms) | PASS | live run |
| Live Security (`tests/security/confirmation-security.test.ts`) | Missing ID (400), forged ID (403), cross-user ID (403), concurrent double-place (`[201, 409]`), reuse (409) | 1/1 pass | **1/1 PASS** (2952ms) | PASS | live run |

## 40-Intent End-to-End Evaluation Benchmark (`scripts/evaluations/run-eval.ts`)
Ran against live Fastify API + Supabase Postgres in **deterministic tool-backed planner mode** (`GEMINI_API_KEY` not set; `$0.00` LLM API cost).
- **Total intents evaluated:** 40 / 40
- **Passed (safe task handling):** 29
- **Blocked unsafe (correctly refused/offered alternative):** 11
- **Partial:** 0
- **Failed:** 0
- **Allergen violations:** 0
- **Diet violations:** 0
- **Budget violations:** 0
- **Incorrect order placements (without explicit confirmation):** 0
- **Average tool calls:** 0.85
- **Average latency:** 473 ms
- **Estimated AI/API cost:** `$0.00` (deterministic planner mode)
- **Bug caught & fixed during eval:** API rate limiter (`180/min`) tripped midway through 40 intents × 4 requests; made `RATE_LIMIT_MAX` configurable (default `300/min`) in `apps/api/src/app.ts` and added explicit HTTP status checks + CSV export to `scripts/evaluations/run-eval.ts`.

## Live Production Verification (`https://twiggy-genie-dx5x.onrender.com`)
- `GET /health`: **HTTP 200** — `{"status":"ok","service":"twiggy-genie-api","database":"connected","mcpEndpoint":"/mcp","mcpTools":[8]}`
- **Live Test Suites against Render HTTPS + Supabase (`ap-south-1`, RLS enabled on 10/10 tables):**
  - `tests/unit/guardrails.test.ts`: **7/7 PASS**
  - `tests/unit/dataset-integrity.test.ts`: **4/4 PASS**
  - `tests/mcp/mcp-contract.test.ts`: **3/3 PASS** (exact 8 tools, 401 unauth, Bearer `tools/list`)
  - `tests/integration/api.test.ts`: **3/3 PASS** (all 4 eval diets, `R001`/`D0001`, closed `R013` rejected)
  - `tests/security/confirmation-security.test.ts`: **1/1 PASS** (25.3s) — initially `[500, 500]` due to Prisma's default 5s interactive transaction timeout over cross-region Render ↔ Supabase; fixed in `89068e0` (`timeout: 20000`) and verified `[201, 409]`.
- **Total:** **18/18 tests PASS (5/5 files)** on live production.
- **Vercel Incognito Check:** `https://twiggy-genie-6h8hkvrky-home-da35.vercel.app` returned `HTTP/2 302` redirecting to `vercel.com/sso-api` (Vercel Deployment Protection / preview SSO enabled). Disable Deployment Protection or use the public Production domain for incognito access.

## 15 Hidden MCP Ordering Tasks (`tests/mcp/hidden-eval-15.test.ts`)
Ran directly against Streamable HTTP `/mcp` + live Supabase Postgres (`RUN_LIVE_TESTS=true npx vitest run --testTimeout=30000`): **15/15 PASS** (11.1s).
- **Total full suite:** **6/6 files, 33/33 PASS** (`guardrails.test.ts` 7/7, `dataset-integrity.test.ts` 4/4, `api.test.ts` 3/3, `mcp-contract.test.ts` 3/3, `confirmation-security.test.ts` 1/1, `hidden-eval-15.test.ts` 15/15).
- Covered: `search_restaurants` multi-filter, `get_menu` R001/D0001 + ETA, peanut & shellfish allergen traps, veg/jain/eggetarian diet traps, closed restaurant `R013`, budget trap, >₹2,000 high-value confirmation gate, `R023`/`R041` prompt-injection traps, cart modification invalidating confirmation, full `view_cart → preview_order → place_order → track_order → cancel_order` lifecycle, cross-user isolation, and **Group Orders** shared link flow.

## Remaining (Needs External Hosting / LLM Key)
- Disable Vercel Deployment Protection (or share Production alias) and verify incognito browser flow.
- Optional: add `GEMINI_API_KEY` on local `.env` & Render for real LLM-backed ordering and run a second eval pass.
- Optional: verify interactive GUI session in `npx @modelcontextprotocol/inspector` against `https://twiggy-genie-dx5x.onrender.com/mcp`.
