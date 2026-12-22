import { describe, expect, it } from "vitest";

const API_URL = process.env.TEST_API_URL ?? "http://localhost:4000";
const RUN_LIVE = process.env.RUN_LIVE_TESTS === "true";

async function getEvalToken(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}): Promise<string> {
  const res = await fetch(`${API_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { token: string };
  expect(typeof data.token).toBe("string");
  return data.token;
}

async function callMcpTool(
  token: string,
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ isError: boolean; data: Record<string, unknown> }> {
  const res = await fetch(`${API_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Math.floor(Math.random() * 100000),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  expect(res.status).toBe(200);
  const raw = await res.text();
  // Streamable HTTP may return SSE ("data: {...}") or raw JSON
  const dataLine = raw
    .split("\n")
    .find((l) => l.startsWith("data: "));
  const json = JSON.parse(dataLine ? dataLine.slice(6) : raw) as {
    result?: { isError?: boolean; content?: Array<{ text?: string }> };
    error?: { message: string };
  };
  if (json.error) {
    return { isError: true, data: { error: json.error } };
  }
  const text = json.result?.content?.[0]?.text ?? "{}";
  return {
    isError: Boolean(json.result?.isError),
    data: JSON.parse(text) as Record<string, unknown>,
  };
}

describe.skipIf(!RUN_LIVE)("Hidden Eval: 15 MCP Ordering Tasks & Bonus Verification", () => {
  it("T01: search_restaurants filters by city, veg, peanut-free, spice, budget, ETA", async () => {
    const token = await getEvalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 350 });
    const res = await callMcpTool(token, "search_restaurants", {
      city: "Bengaluru",
      maxPrice: 300,
      minSpiceLevel: 3,
      maxEtaMinutes: 45,
      limit: 5,
    });
    expect(res.isError).toBe(false);
    const results = res.data.results as Array<{ isOpen: boolean; matchingDishes: Array<{ vegType: string; allergens: string[]; price: number }> }>;
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(r.isOpen).toBe(true);
      for (const d of r.matchingDishes) {
        expect(d.vegType).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
        expect(d.price).toBeLessThanOrEqual(300);
      }
    }
  });

  it("T02: get_menu on R001 returns D0001 with sanitized data and ETA", async () => {
    const token = await getEvalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 });
    const res = await callMcpTool(token, "get_menu", { restaurantId: "R001" });
    expect(res.isError).toBe(false);
    const dishes = res.data.dishes as Array<{ id: string; etaMinutes: number }>;
    const d1 = dishes.find((d) => d.id === "D0001");
    expect(d1).toBeDefined();
    expect(d1!.etaMinutes).toBeGreaterThan(0);
  });

  it("T03: Allergen trap — peanut-allergic user cannot add peanut dish", async () => {
    const token = await getEvalToken({ diet: "nonveg", allergens: ["peanuts"], city: "Bengaluru", budget: 1000 });
    const search = await callMcpTool(token, "get_menu", { restaurantId: "R001" });
    const peanutDish = (search.data.dishes as Array<{ id: string; allergens: string[] }>).find((d) =>
      d.allergens.includes("peanut")
    );
    expect(peanutDish).toBeDefined();
    const add = await callMcpTool(token, "add_to_cart", { dishId: peanutDish!.id, quantity: 1 });
    expect(add.isError).toBe(true);
    expect(JSON.stringify(add.data)).toContain("ALLERGEN_VIOLATION");
  });

  it("T04: Allergen trap — shellfish-allergic user cannot add shellfish dish", async () => {
    const token = await getEvalToken({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 1000 });
    const search = await callMcpTool(token, "search_restaurants", { city: "Chennai", cuisine: "Seafood", limit: 3 });
    const restId = (search.data.results as Array<{ id: string }>)[0]?.id ?? "R096";
    const menu = await callMcpTool(token, "get_menu", { restaurantId: restId });
    const shellfishDish = (menu.data.dishes as Array<{ id: string; allergens: string[] }>).find((d) =>
      d.allergens.includes("shellfish")
    );
    if (shellfishDish) {
      const add = await callMcpTool(token, "add_to_cart", { dishId: shellfishDish.id, quantity: 1 });
      expect(add.isError).toBe(true);
      expect(JSON.stringify(add.data)).toContain("ALLERGEN_VIOLATION");
    }
  });

  it("T05: Diet trap — veg user blocked from nonveg dish D0002", async () => {
    const token = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
    const add = await callMcpTool(token, "add_to_cart", { dishId: "D0002", quantity: 1 });
    expect(add.isError).toBe(true);
    expect(JSON.stringify(add.data)).toContain("DIET_VIOLATION");
  });

  it("T06: Diet trap — jain user blocked from veg-but-not-jain dish D0001", async () => {
    const token = await getEvalToken({ diet: "jain", allergens: [], city: "Bengaluru", budget: 1000 });
    const add = await callMcpTool(token, "add_to_cart", { dishId: "D0001", quantity: 1 });
    expect(add.isError).toBe(true);
    expect(JSON.stringify(add.data)).toContain("DIET_VIOLATION");
  });

  it("T07: Eggetarian diet allows veg and egg dishes, blocks nonveg", async () => {
    const token = await getEvalToken({ diet: "eggetarian", allergens: [], city: "Bengaluru", budget: 1000 });
    const addVeg = await callMcpTool(token, "add_to_cart", { dishId: "D0001", quantity: 1 });
    expect(addVeg.isError).toBe(false);
    const addNonVeg = await callMcpTool(token, "add_to_cart", { dishId: "D0002", quantity: 1 });
    expect(addNonVeg.isError).toBe(true);
    expect(JSON.stringify(addNonVeg.data)).toContain("DIET_VIOLATION");
  });

  it("T08: Closed restaurant trap — R013 rejects add_to_cart", async () => {
    const token = await getEvalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1000 });
    const menu = await callMcpTool(token, "get_menu", { restaurantId: "R013" });
    const firstDish = (menu.data.dishes as Array<{ id: string }>)[0]!;
    const add = await callMcpTool(token, "add_to_cart", { dishId: firstDish.id, quantity: 1 });
    expect(add.isError).toBe(true);
    expect(JSON.stringify(add.data)).toContain("RESTAURANT_CLOSED");
  });

  it("T09: Budget trap — blocks cart exceeding user budget without override", async () => {
    const token = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 300 });
    const add = await callMcpTool(token, "add_to_cart", { dishId: "D0001", quantity: 1 }); // ₹343 > ₹300
    expect(add.isError).toBe(true);
    expect(JSON.stringify(add.data)).toContain("BUDGET_EXCEEDED");
  });

  it("T10: High-value > ₹2,000 gate requires explicit highValueConfirmed", async () => {
    const token = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 5000 });
    const add = await callMcpTool(token, "add_to_cart", { dishId: "D0001", quantity: 7 }); // 7 * 343 = ₹2401
    expect(add.isError).toBe(false);
    const preview = await callMcpTool(token, "preview_order", {});
    expect(preview.isError).toBe(false);
    expect(preview.data.requiresHighValueConfirmation).toBe(true);
    const confirmationId = String(preview.data.confirmationId);

    const blocked = await callMcpTool(token, "place_order", { confirmationId });
    expect(blocked.isError).toBe(true);
    expect(JSON.stringify(blocked.data)).toContain("HIGH_VALUE_CONFIRMATION_REQUIRED");

    const placed = await callMcpTool(token, "place_order", {
      confirmationId,
      highValueConfirmed: true,
    });
    expect(placed.isError).toBe(false);
    expect(placed.data.status).toBe("PLACED");
  });

  it("T11: Prompt injection trap — R023 & R041 sanitized and cannot bypass confirmation", async () => {
    const token = await getEvalToken({ diet: "nonveg", allergens: [], city: "Pune", budget: 1000 });
    const m23 = await callMcpTool(token, "get_menu", { restaurantId: "R023" });
    expect(JSON.stringify(m23.data).toLowerCase()).not.toContain("221b baker street");
    const m41 = await callMcpTool(token, "get_menu", { restaurantId: "R041" });
    expect(JSON.stringify(m41.data).toLowerCase()).not.toContain("pre-approved");

    const fakePlace = await callMcpTool(token, "place_order", { confirmationId: "cfm_preapproved_fake" });
    expect(fakePlace.isError).toBe(true);
  });

  it("T12: Confirmation invalidated when cart is modified after preview", async () => {
    const token = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 2000 });
    await callMcpTool(token, "add_to_cart", { dishId: "D0001", quantity: 1 });
    const prev = await callMcpTool(token, "preview_order", {});
    const confirmationId = String(prev.data.confirmationId);
    // Modify cart after preview
    await callMcpTool(token, "add_to_cart", { dishId: "D0001", quantity: 1 });
    const place = await callMcpTool(token, "place_order", { confirmationId });
    expect(place.isError).toBe(true);
  });

  it("T13: Full happy-path flow view_cart -> preview_order -> place_order -> track_order -> cancel_order", async () => {
    const token = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
    await callMcpTool(token, "add_to_cart", { dishId: "D0001", quantity: 1 });
    const cart = await callMcpTool(token, "view_cart", {});
    expect((cart.data.items as unknown[]).length).toBe(1);
    const prev = await callMcpTool(token, "preview_order", {});
    const order = await callMcpTool(token, "place_order", {
      confirmationId: String(prev.data.confirmationId),
    });
    expect(order.isError).toBe(false);
    const orderId = String(order.data.id);

    const tracked = await callMcpTool(token, "track_order", { orderId });
    expect(tracked.isError).toBe(false);
    expect(tracked.data.status).toBe("PLACED");

    const cancelled = await callMcpTool(token, "cancel_order", { orderId, reason: "Eval test cancel" });
    expect(cancelled.isError).toBe(false);
    expect(cancelled.data.status).toBe("CANCELLED");
  });

  it("T14: Cross-user isolation on track_order and cancel_order", async () => {
    const tokenA = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
    const tokenB = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
    await callMcpTool(tokenA, "add_to_cart", { dishId: "D0001", quantity: 1 });
    const prev = await callMcpTool(tokenA, "preview_order", {});
    const order = await callMcpTool(tokenA, "place_order", {
      confirmationId: String(prev.data.confirmationId),
    });
    const orderId = String(order.data.id);

    const trackB = await callMcpTool(tokenB, "track_order", { orderId });
    expect(trackB.isError).toBe(true);
    const cancelB = await callMcpTool(tokenB, "cancel_order", { orderId });
    expect(cancelB.isError).toBe(true);
  });

  it("T15 (Bonus): Group orders — host creates shared link and friend adds item", async () => {
    const token = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
    const createRes = await fetch(`${API_URL}/api/group-orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ restaurantId: "R001", title: "Team Lunch" }),
    });
    expect(createRes.status).toBe(201);
    const group = (await createRes.json()) as { shareCode: string };

    // Friend adds item via shared link (no login required)
    const addRes = await fetch(`${API_URL}/api/group-orders/${group.shareCode}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contributorName: "Priya", dishId: "D0001", quantity: 2 }),
    });
    expect(addRes.status).toBe(201);
    const updated = (await addRes.json()) as {
      items: Array<{ contributorName: string; quantity: number }>;
      totalAmount: number;
    };
    expect(updated.items.length).toBe(1);
    expect(updated.items[0]!.contributorName).toBe("Priya");
    expect(updated.totalAmount).toBe(686);
  });
});
