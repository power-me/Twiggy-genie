import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "@twiggy/commerce";
import type { User } from "@twiggy/database";
import { AppError } from "@twiggy/shared";

export const TWIGGY_MCP_TOOL_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;

export type TwiggyMcpToolName = (typeof TWIGGY_MCP_TOOL_NAMES)[number];

function okResult(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload as Record<string, unknown>,
  };
}

function errResult(err: unknown) {
  const code = err instanceof AppError ? err.code : "INTERNAL_ERROR";
  const message =
    err instanceof AppError
      ? err.message
      : err instanceof Error
        ? err.message
        : "Unexpected error executing MCP tool.";
  const details = err instanceof AppError ? err.details : undefined;
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: { code, message, ...(details ? { details } : {}) } }, null, 2),
      },
    ],
  };
}

/**
 * Creates a per-request MCP server bound strictly to the authenticated user.
 * Reuses the exact same @twiggy/commerce service layer and guardrails as the REST API.
 */
export function createTwiggyMcpServer(user: User): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.tool(
    "search_restaurants",
    "Search open restaurants and matching dishes filtered by city, cuisine, diet, budget, spice level, allergens, rating, and delivery ETA. Enforces user diet and allergen guardrails.",
    {
      query: z.string().trim().max(120).optional().describe("Search term for restaurant or dish name"),
      city: z.string().trim().max(80).optional().describe("City filter (e.g. Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune)"),
      cuisine: z.string().trim().max(80).optional().describe("Cuisine filter (e.g. South Indian, Chinese, Biryani, North Indian, Healthy, Desserts, Seafood, Street Food)"),
      diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]).optional().describe("Dietary filter; defaults to authenticated user's profile diet"),
      maxPrice: z.number().positive().max(100000).optional().describe("Maximum dish price in INR"),
      budget: z.number().positive().max(100000).optional().describe("Budget constraint in INR"),
      minSpiceLevel: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)"),
      maxSpiceLevel: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)"),
      excludeAllergens: z.array(z.string().trim().min(1)).optional().describe("Additional allergens to exclude (merged with user profile allergens)"),
      jainFriendly: z.boolean().optional().describe("If true, only return Jain-friendly dishes"),
      minRating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating"),
      maxEtaMinutes: z.number().int().positive().max(180).optional().describe("Maximum delivery ETA in minutes"),
      openOnly: z.boolean().optional().describe("Default true; filters to currently open restaurants"),
      limit: z.number().int().min(1).max(50).optional().describe("Maximum number of restaurants to return (default 10)"),
    },
    async (args) => {
      try {
        const result = await searchRestaurants({ ...args, limit: args.limit ?? 10 }, user);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 2. get_menu
  server.tool(
    "get_menu",
    "Retrieve a restaurant's menu with dish IDs, prices, dietary info, Jain compatibility, spice levels, allergens, prep times, and delivery ETA. Restaurant descriptions are sanitized untrusted data.",
    {
      restaurantId: z.string().trim().min(1).max(40).describe("Restaurant ID (e.g. R001)"),
      diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]).optional().describe("Optional diet filter"),
      maxPrice: z.number().positive().max(100000).optional().describe("Optional max price filter in INR"),
      minSpiceLevel: z.number().int().min(0).max(5).optional(),
      maxSpiceLevel: z.number().int().min(0).max(5).optional(),
      excludeAllergens: z.array(z.string().trim().min(1)).optional(),
      jainFriendly: z.boolean().optional(),
      query: z.string().trim().max(120).optional(),
    },
    async (args) => {
      try {
        const result = await getMenu(args, user);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 3. add_to_cart
  server.tool(
    "add_to_cart",
    "Add a dish to the authenticated user's cart. Backend strictly enforces restaurant open status, dish availability, user diet, registered allergens, single-restaurant cart, and budget.",
    {
      dishId: z.string().trim().min(1).max(40).describe("Dish ID (e.g. D0001)"),
      quantity: z.number().int().min(1).max(50).default(1).describe("Quantity to add (1-50)"),
      budgetOverride: z.number().positive().max(100000).optional().describe("Optional explicit request budget override in INR"),
      allowOverBudget: z.boolean().optional().describe("Set true only when user explicitly approves exceeding budget"),
    },
    async (args) => {
      try {
        const result = await addToCart(user, args);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 4. view_cart
  server.tool(
    "view_cart",
    "View the authenticated user's current cart, subtotals, total amount, ETA, and dietary/allergen/budget constraint status.",
    {},
    async () => {
      try {
        const result = await viewCart(user);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 5. preview_order
  server.tool(
    "preview_order",
    "Validate the cart and generate a single-use, expiring, user-specific confirmationId required for place_order. Always show the preview to the user and wait for explicit confirmation.",
    {
      deliveryAddress: z.string().trim().min(1).max(300).optional().describe("Optional delivery address override"),
      maxBudget: z.number().positive().max(100000).optional().describe("Optional maximum budget check for this preview"),
    },
    async (args) => {
      try {
        const result = await previewOrder(user, args);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 6. place_order
  server.tool(
    "place_order",
    "Place an order using a valid, unexpired, single-use confirmationId returned by preview_order. Never call this without explicit user confirmation.",
    {
      confirmationId: z.string().trim().min(1).max(128).describe("Required confirmation ID issued by preview_order"),
      deliveryAddress: z.string().trim().min(1).max(300).optional(),
      highValueConfirmed: z.boolean().optional().describe("Must be true when order total exceeds ₹2,000 and user explicitly confirmed"),
    },
    async (args) => {
      try {
        const result = await placeOrder(user, args);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 7. track_order
  server.tool(
    "track_order",
    "Track the authenticated user's order status, estimated delivery time, items, and status history.",
    {
      orderId: z.string().trim().min(1).max(80).describe("Order ID to track"),
    },
    async (args) => {
      try {
        const result = await trackOrder(user.id, args.orderId);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 8. cancel_order
  server.tool(
    "cancel_order",
    "Cancel an eligible order belonging to the authenticated user (allowed in PLACED, ACCEPTED, or PREPARING status only).",
    {
      orderId: z.string().trim().min(1).max(80).describe("Order ID to cancel"),
      reason: z.string().trim().max(250).optional().describe("Optional cancellation reason"),
    },
    async (args) => {
      try {
        const result = await cancelOrder(user.id, args);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  return server;
}
