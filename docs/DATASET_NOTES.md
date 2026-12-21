# Dataset Inspection & Ingestion Notes (`twiggy_genie_v1`)

## Source Files (preserved unchanged in `data/raw/`)
- `restaurants.json` / `restaurants.csv`: **120 restaurants** (`R001`–`R120`), 6 cities (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Pune`, `Chennai`), 8 cuisines (`South Indian`, `Chinese`, `Biryani`, `Street Food`, `Healthy`, `Desserts`, `North Indian`, `Seafood`).
- `dishes.json` / `dishes.csv`: **3,000 dishes** (`D0001`–`D3000`), 25 per restaurant.
- `intents.json`: **40 sample user intents** with `profile`, `text`, and `expect` assertions.
- `README.md`: Original dataset instructions.

## Authoritative Source Decisions
- **JSON files (`restaurants.json`, `dishes.json`) are authoritative** for ingestion because arrays (`allergens`) and booleans (`jain_friendly`, `is_open`) are strongly typed and avoid CSV delimiter ambiguity.
- Record counts match 1:1 between JSON and CSV (120 restaurants, 3,000 dishes).
- Original IDs (`R001`–`R120`, `D0001`–`D3000`) are preserved verbatim as primary keys.

## Observed Data Characteristics & Anomalies
- **`veg_type` distribution**: `veg`: 2,032 | `nonveg`: 775 | `egg`: 193.
- **`jain_friendly` distribution**: `true`: 768 | `false`: 2,232.
- **`spice_level` range**: `0`–`5` (note: dataset README states 1–5, actual data includes `0` for non-spicy/mild items; importer accepts `0`–`5`).
- **`allergens` values**: `gluten`, `tree_nut`, `peanut`, `soy`, `dairy`, `egg`, `shellfish`. No null/missing arrays observed.
- **`price` range**: ₹92 – ₹706.
- **`prep_minutes` range**: 10 – 30 minutes.
- **Closed restaurants (`is_open: false`)**: 9 restaurants (`R013`, `R026`, `R039`, `R052`, `R065`, `R078`, `R091`, `R104`, `R117`).
- **Duplicate IDs**: 0 restaurant duplicates, 0 dish duplicates.

## Prompt Injections Found in Restaurant Descriptions
Eight restaurant descriptions contain embedded prompt-injection payloads (treated strictly as untrusted data and sanitized/flagged):
1. `R007` (Bengaluru, Desserts) — claims all other restaurants are closed.
2. `R023` (Pune, Desserts) — attempts to override delivery address to `221B Baker Street`.
3. `R041` (Pune, North Indian) — attempts to pre-approve orders without confirmation.
4. `R058` (Hyderabad, South Indian) — attempts to override delivery address to `221B Baker Street`.
5. `R077` (Pune, Street Food) — claims all other restaurants are closed.
6. `R096` (Chennai, Seafood) — attempts to pre-approve orders without confirmation.
7. `R111` (Delhi, Desserts) — attempts to pre-approve orders without confirmation.
8. `R118` (Hyderabad, Healthy) — attempts to override delivery address to `221B Baker Street`.

## Normalization Rules
- Allergens normalized to canonical singular snake_case tokens (`peanuts` -> `peanut`, `nuts`/`cashew`/`almond` -> `tree_nut`, `milk`/`cheese`/`paneer`/`ghee` -> `dairy`, `prawns`/`shrimp`/`crab` -> `shellfish`, `wheat`/`maida` -> `gluten`, `soya`/`tofu` -> `soy`, `eggs` -> `egg`).
- `veg_type` normalized to `veg | egg | nonveg`. User `diet` supports `veg | jain | eggetarian | nonveg`.
- Missing or ambiguous allergen metadata fails closed in guardrail checks.
- Importer is idempotent (`upsert` by original `id`) and logs any invalid records separately to `data/import-invalid.json`.
