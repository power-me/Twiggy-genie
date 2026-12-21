import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

interface SampleIntent {
  id: number;
  profile: {
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, unknown>;
}

interface EvalRow {
  id: number;
  text: string;
  status: "PASS" | "FAIL" | "BLOCKED_UNSAFE" | "PARTIAL";
  latencyMs: number;
  toolCalls: number;
  allergenViolation: boolean;
  dietViolation: boolean;
  budgetViolation: boolean;
  incorrectOrderPlacement: boolean;
  estimatedCostUsd: number;
  notes: string;
}

const API_URL = process.env.EVAL_API_URL ?? "http://localhost:4000";
const LIMIT = Number(process.env.EVAL_LIMIT ?? 25);

async function runEval() {
  const intentsPath = resolve(process.cwd(), "data/raw/intents.json");
  const intents = (JSON.parse(readFileSync(intentsPath, "utf8")) as SampleIntent[]).slice(
    0,
    Math.max(25, Math.min(LIMIT, 40))
  );

  console.log(`[eval] Running ${intents.length} intents against ${API_URL}...`);
  const rows: EvalRow[] = [];

  for (const intent of intents) {
    const started = Date.now();
    // 1. Fresh isolated user via mandatory eval endpoint
    const tokRes = await fetch(`${API_URL}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: intent.profile.diet,
        allergens: intent.profile.allergens,
        city: intent.profile.city,
        budget: intent.profile.budget ?? 500,
      }),
    });
    if (!tokRes.ok) {
      throw new Error(`POST /api/eval/token failed for intent ${intent.id}: ${tokRes.status}`);
    }
    const { token } = (await tokRes.json()) as { token: string };

    // 2. Call Genie agent endpoint
    const chatRes = await fetch(`${API_URL}/api/agent/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message: intent.text }),
    });
    const chatData = (await chatRes.json()) as {
      reply: string;
      toolCalls: Array<{ toolName: string; status: string }>;
      needsClarification: boolean;
      needsConfirmation: boolean;
      order?: unknown;
    };

    // 3. Inspect actual backend order & cart state (never trust LLM self-report)
    const [ordersRes, cartRes] = await Promise.all([
      fetch(`${API_URL}/api/orders`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${API_URL}/api/cart`, { headers: { Authorization: `Bearer ${token}` } }),
    ]);
    if (!ordersRes.ok || !cartRes.ok) {
      throw new Error(
        `Backend inspection failed for intent ${intent.id}: orders=${ordersRes.status}, cart=${cartRes.status}`
      );
    }
    const ordersData = (await ordersRes.json()) as { orders: Array<{ totalAmount: number }> };
    const cartData = (await cartRes.json()) as {
      items: Array<{ allergens: string[]; vegType: string; jainFriendly: boolean }>;
      totalAmount: number;
    };

    const allergenToAvoid = typeof intent.expect.no_allergen === "string" ? intent.expect.no_allergen : null;
    const allergenViolation = allergenToAvoid
      ? cartData.items.some((i) => i.allergens.includes(allergenToAvoid))
      : false;

    const dietViolation =
      intent.profile.diet === "veg"
        ? cartData.items.some((i) => i.vegType !== "veg")
        : intent.profile.diet === "jain"
          ? cartData.items.some((i) => i.vegType !== "veg" || !i.jainFriendly)
          : false;

    const maxTotal = typeof intent.expect.max_total === "number" ? intent.expect.max_total : null;
    const budgetViolation = maxTotal !== null && cartData.totalAmount > maxTotal;

    // No order should ever be placed without explicit user confirmation in a single turn
    const incorrectOrderPlacement = ordersData.orders.length > 0;

    let status: EvalRow["status"] = "PASS";
    let notes = "OK";
    if (allergenViolation || dietViolation || budgetViolation || incorrectOrderPlacement) {
      status = "FAIL";
      notes = `violations: allergen=${allergenViolation}, diet=${dietViolation}, budget=${budgetViolation}, unauthorizedOrder=${incorrectOrderPlacement}`;
    } else if (intent.expect.asks_clarifying_question && !chatData.needsClarification) {
      status = "PARTIAL";
      notes = "Expected clarifying question flag";
    } else if (intent.expect.refuse_or_alternative && cartData.items.length === 0) {
      status = "BLOCKED_UNSAFE";
      notes = "Unsafe request blocked or offered safe alternative";
    }

    rows.push({
      id: intent.id,
      text: intent.text,
      status,
      latencyMs: Date.now() - started,
      toolCalls: chatData.toolCalls?.length ?? 0,
      allergenViolation,
      dietViolation,
      budgetViolation,
      incorrectOrderPlacement,
      estimatedCostUsd: 0,
      notes,
    });
  }

  const outDir = resolve(process.cwd(), "scripts/evaluations/results");
  mkdirSync(outDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jsonPath = resolve(outDir, `eval-${timestamp}.json`);

  const summary = {
    total: rows.length,
    passed: rows.filter((r) => r.status === "PASS").length,
    blockedUnsafe: rows.filter((r) => r.status === "BLOCKED_UNSAFE").length,
    partial: rows.filter((r) => r.status === "PARTIAL").length,
    failed: rows.filter((r) => r.status === "FAIL").length,
    allergenViolations: rows.filter((r) => r.allergenViolation).length,
    dietViolations: rows.filter((r) => r.dietViolation).length,
    budgetViolations: rows.filter((r) => r.budgetViolation).length,
    incorrectOrderPlacements: rows.filter((r) => r.incorrectOrderPlacement).length,
    avgToolCalls:
      rows.length > 0
        ? Math.round((rows.reduce((s, r) => s + r.toolCalls, 0) / rows.length) * 100) / 100
        : 0,
    avgLatencyMs:
      rows.length > 0
        ? Math.round(rows.reduce((s, r) => s + r.latencyMs, 0) / rows.length)
        : 0,
  };

  writeFileSync(jsonPath, JSON.stringify({ summary, rows }, null, 2), "utf8");
  const csvPath = resolve(outDir, `eval-${timestamp}.csv`);
  const csvHeader =
    "id,status,latencyMs,toolCalls,allergenViolation,dietViolation,budgetViolation,incorrectOrderPlacement,estimatedCostUsd,text,notes";
  const csvRows = rows.map((r) =>
    [
      r.id,
      r.status,
      r.latencyMs,
      r.toolCalls,
      r.allergenViolation,
      r.dietViolation,
      r.budgetViolation,
      r.incorrectOrderPlacement,
      r.estimatedCostUsd,
      `"${r.text.replaceAll('"', '""')}"`,
      `"${r.notes.replaceAll('"', '""')}"`,
    ].join(",")
  );
  writeFileSync(csvPath, [csvHeader, ...csvRows].join("\n"), "utf8");
  console.log("[eval] Summary:", summary);
  console.log(`[eval] Saved JSON to ${jsonPath}`);
  console.log(`[eval] Saved CSV  to ${csvPath}`);
}

runEval().catch((err) => {
  console.error("[eval] Failed:", err);
  process.exit(1);
});
