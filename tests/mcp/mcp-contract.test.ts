import { describe, expect, it } from "vitest";
import { TWIGGY_MCP_TOOL_NAMES } from "../../apps/mcp-server/src/server.js";

const API_URL = process.env.TEST_API_URL ?? "http://localhost:4000";
const RUN_LIVE = process.env.RUN_LIVE_TESTS === "true";

describe("MCP: exact tool contract & remote endpoint", () => {
  it("exposes exactly the eight required MCP tool names", () => {
    expect([...TWIGGY_MCP_TOOL_NAMES]).toEqual([
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ]);
  });

  it.skipIf(!RUN_LIVE)("rejects unauthenticated requests to /mcp", async () => {
    const res = await fetch(`${API_URL}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });
    expect(res.status).toBe(401);
  });

  it.skipIf(!RUN_LIVE)("discovers all 8 tools with a valid eval bearer token", async () => {
    const tokenRes = await fetch(`${API_URL}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
    });
    expect(tokenRes.status).toBe(200);
    const { token } = (await tokenRes.json()) as { token: string };
    expect(typeof token).toBe("string");

    const listRes = await fetch(`${API_URL}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });
    expect(listRes.status).toBe(200);
    const text = await listRes.text();
    for (const toolName of TWIGGY_MCP_TOOL_NAMES) {
      expect(text).toContain(toolName);
    }
  });
});
