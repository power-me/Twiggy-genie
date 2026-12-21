import { describe, expect, it } from "vitest";

const API_URL = process.env.TEST_API_URL ?? "http://localhost:4000";
const RUN_LIVE = process.env.RUN_LIVE_TESTS === "true";

async function getToken(diet: "veg" | "nonveg" = "nonveg", allergens: string[] = [], budget = 5000) {
  const res = await fetch(`${API_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet, allergens, city: "Bengaluru", budget }),
  });
  return ((await res.json()) as { token: string }).token;
}

describe.skipIf(!RUN_LIVE)("Security: confirmation IDs, concurrency & user isolation", () => {
  it("rejects missing, invalid, reused, and cross-user confirmation IDs", async () => {
    const tokenA = await getToken("nonveg", [], 2000);
    const tokenB = await getToken("nonveg", [], 2000);

    // Add D0001 to User A's cart
    await fetch(`${API_URL}/api/cart/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ dishId: "D0001", quantity: 1 }),
    });

    // Missing confirmationId
    const missing = await fetch(`${API_URL}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({}),
    });
    expect(missing.status).toBe(400);

    // Invalid confirmationId
    const invalid = await fetch(`${API_URL}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ confirmationId: "cfm_forged_123" }),
    });
    expect(invalid.status).toBe(403);

    // Valid preview for User A
    const prevRes = await fetch(`${API_URL}/api/orders/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({}),
    });
    const preview = (await prevRes.json()) as { confirmationId: string };

    // Wrong user (User B tries to use User A's confirmationId)
    const crossUser = await fetch(`${API_URL}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ confirmationId: preview.confirmationId }),
    });
    expect(crossUser.status).toBe(403);

    // Concurrent double-place by User A -> exactly one succeeds
    const [r1, r2] = await Promise.all([
      fetch(`${API_URL}/api/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ confirmationId: preview.confirmationId }),
      }),
      fetch(`${API_URL}/api/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ confirmationId: preview.confirmationId }),
      }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    // Reuse confirmationId -> rejected
    const reuse = await fetch(`${API_URL}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ confirmationId: preview.confirmationId }),
    });
    expect(reuse.status).toBe(409);
  });
});
