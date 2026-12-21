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

## Pending (Requires Live PostgreSQL Database & Public Deployment)
- Live `tests/integration/api.test.ts` (eval token, R001/D0001, closed restaurant R013)
- Live `tests/security/confirmation-security.test.ts` (missing/invalid/expired/reused/cross-user/concurrent double-place)
- Live `tests/mcp/mcp-contract.test.ts` (unauthenticated 401 + Bearer `tools/list` + MCP Inspector handshake)
- Live `scripts/evaluations/run-eval.ts` (25–40 sample intents end-to-end benchmark)
- Playwright E2E against live web/API URLs + Incognito verification
