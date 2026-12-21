import { describe, expect, it } from "vitest";

const API_URL = process.env.TEST_API_URL ?? "http://localhost:4000";
const RUN_LIVE = process.env.RUN_LIVE_TESTS === "true";

async function createEvalToken(body: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}): Promise<string> {
  const res = await fetch(`${API_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { token: string };
  expect(typeof data.token).toBe("string");
  return data.token;
}

describe.skipIf(!RUN_LIVE)("Integration: auth, eval token, commerce & order lifecycle", () => {
  it("supports all four diet values in POST /api/eval/token", async () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"] as const) {
      const token = await createEvalToken({ diet, allergens: [], city: "Bengaluru", budget: 500 });
      expect(token.length).toBeGreaterThan(20);
    }
  });

  it("retrieves R001 menu with D0001 present", async () => {
    const res = await fetch(`${API_URL}/api/restaurants/R001/menu`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { dishes: Array<{ id: string }> };
    expect(data.dishes.some((d) => d.id === "D0001")).toBe(true);
  });

  it("rejects orders from closed restaurants (R013)", async () => {
    const token = await createEvalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 2000 });
    const menuRes = await fetch(`${API_URL}/api/restaurants/R013/menu`);
    const menu = (await menuRes.json()) as { dishes: Array<{ id: string }> };
    const dishId = menu.dishes[0]!.id;

    const addRes = await fetch(`${API_URL}/api/cart/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dishId, quantity: 1 }),
    });
    expect(addRes.status).toBe(409);
  });
});
