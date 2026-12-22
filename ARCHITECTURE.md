# Twiggy Genie — Architecture

## 1. System Architecture
```mermaid
flowchart LR
  User["User / Web Browser"] --> Web["Next.js Web App (:3000)"]
  Ext["Claude / Cursor / MCP Inspector"] --> MCP["Remote MCP Server (/mcp)"]
  Web --> API["Fastify API (:4000)"]
  API --> Agent["Genie AI Agent (@twiggy/agent)"]
  API --> MCP
  Agent --> Commerce["Commerce Service (@twiggy/commerce)"]
  MCP --> Commerce
  API --> Commerce
  Commerce --> DB["PostgreSQL (Prisma ORM)"]
```

## 2. Confirmation Security Flow
```mermaid
sequenceDiagram
  actor U as User
  participant A as Genie / MCP Client
  participant S as Commerce Backend
  participant DB as PostgreSQL

  U->>A: "Order masala dosa"
  A->>S: add_to_cart(D0001, qty=1)
  S->>DB: Validate open, diet, allergen, budget -> upsert CartItem
  A->>S: preview_order()
  S->>DB: Persist OrderConfirmation (token, userId, cartHash, total, expiresAt)
  S-->>A: { confirmationId, items, totalAmount, ETA }
  A-->>U: Display full cart preview & ask explicit confirmation
  U->>A: "Yes, confirm order"
  A->>S: place_order(confirmationId)
  S->>DB: TX: verify user, expiry, unused, cartHash, open, diet, allergen -> atomic updateMany(usedAt) -> create Order -> clear Cart
  S-->>A: Order (PLACED)
```

## 3. Order Lifecycle
```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> ACCEPTED
  ACCEPTED --> PREPARING
  PREPARING --> OUT_FOR_DELIVERY
  OUT_FOR_DELIVERY --> DELIVERED
  PLACED --> CANCELLED
  ACCEPTED --> CANCELLED
  PREPARING --> CANCELLED
  DELIVERED --> [*]
  CANCELLED --> [*]
```

## 4. Database Schema (Core Entities)
```mermaid
erDiagram
  User ||--o| Cart : owns
  User ||--o{ Order : places
  User ||--o{ OrderConfirmation : holds
  User ||--o{ PreferenceMemory : has
  Restaurant ||--o{ Dish : serves
  Restaurant ||--o{ Order : fulfills
  Cart ||--o{ CartItem : contains
  Dish ||--o{ CartItem : referenced_by
  Order ||--o{ OrderItem : contains
  Order ||--o{ OrderStatusHistory : logs
```

## 5. ETA Calculation
Deterministic formula implemented in `packages/shared/src/index.ts`:
- `distanceKm = haversine(restaurantLat, restaurantLng, userLat, userLng)` (falls back to deterministic city center when user lat/lng is omitted)
- `travelMinutes = clamp(ceil((distanceKm * 1.25) / 22 * 60), 5, 60)`
- `ETA = prepMinutes + travelMinutes`

## 6. Guardrails & Prompt-Injection Defense
- **Allergens**: Alias-normalized tokens, secondary dish-name check, fail-closed on missing metadata.
- **Diet**: Strict checks for `veg`, `jain` (never inferred from `veg`), `eggetarian`, and `nonveg`.
- **Budget**: User default budget + request-specific budget + mandatory ₹2,000 high-value re-confirmation gate.
- **Prompt Injection**: Known injection patterns stripped/flagged during ingestion (`sanitizedDesc`, `hasPromptFlag`) and at runtime; all commerce rules enforced in backend TypeScript/DB transactions rather than LLM prompts.

## 7. Key Architecture Trade-offs
- **Single `@twiggy/commerce` layer vs separate MCP backend:** Keeps REST, MCP, and Genie agent strictly consistent with zero duplicated business or guardrail logic.
- **Stateless Streamable HTTP MCP vs sticky sessions:** Every `/mcp` request authenticates via Bearer JWT and gets a user-isolated `McpServer`, simplifying horizontal scaling and Render cold restarts.
- **Native `@google/genai` for Gemini vs older `@ai-sdk/google`:** Preserves Gemini 3.5 `thoughtSignature` across multi-step tool calls cleanly while keeping Vercel AI SDK for OpenAI/Anthropic compatibility.
- **Supabase Session Pooler (IPv4) + RLS enabled:** Solves IPv6-only direct connection issues on Render/home networks while locking down Supabase's public Data API (Prisma connects as `postgres` role).
- **Render Free tier:** `$0` hosting for evaluation demos; trade-off is ~30–50s cold start after 15 min idle.
- **Browser Web Speech API for voice:** `$0`, zero API keys or subscriptions; trade-off is browser support variance (best in Chrome/Edge/Safari).
