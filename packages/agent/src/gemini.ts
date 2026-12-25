import { GoogleGenAI, Type, type Content, type FunctionDeclaration } from "@google/genai";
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
import { AppError, isExplicitOrderConfirmation, sanitizeUntrustedText } from "@twiggy/shared";
import type { AgentRunResult, AgentStreamEvent, AgentToolTraceEvent } from "./index.js";

const TWIGGY_GEMINI_TOOLS: FunctionDeclaration[] = [
  {
    name: "search_restaurants",
    description:
      "Search open restaurants and safe dishes matching user constraints (city, cuisine, diet, budget, spice, allergens, ETA).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING },
        city: { type: Type.STRING },
        cuisine: { type: Type.STRING },
        diet: { type: Type.STRING, enum: ["veg", "nonveg", "jain", "eggetarian"] },
        maxPrice: { type: Type.NUMBER },
        minSpiceLevel: { type: Type.INTEGER },
        maxSpiceLevel: { type: Type.INTEGER },
        excludeAllergens: { type: Type.ARRAY, items: { type: Type.STRING } },
        jainFriendly: { type: Type.BOOLEAN },
        maxEtaMinutes: { type: Type.INTEGER },
        limit: { type: Type.INTEGER },
      },
    },
  },
  {
    name: "get_menu",
    description: "Get a restaurant's menu with dish IDs, prices, spice, allergens, and ETA.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        restaurantId: { type: Type.STRING },
        diet: { type: Type.STRING, enum: ["veg", "nonveg", "jain", "eggetarian"] },
        maxPrice: { type: Type.NUMBER },
        query: { type: Type.STRING },
      },
      required: ["restaurantId"],
    },
  },
  {
    name: "add_to_cart",
    description: "Add a dish to the user's cart (strict backend guardrails enforced).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        dishId: { type: Type.STRING },
        quantity: { type: Type.INTEGER },
        allowOverBudget: { type: Type.BOOLEAN },
      },
      required: ["dishId"],
    },
  },
  {
    name: "view_cart",
    description: "View the authenticated user's current cart.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "preview_order",
    description: "Generate a single-use confirmationId and cart preview before ordering.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        deliveryAddress: { type: Type.STRING },
        maxBudget: { type: Type.NUMBER },
      },
    },
  },
  {
    name: "place_order",
    description:
      "Place an order ONLY after explicit user confirmation with confirmationId from preview_order.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        confirmationId: { type: Type.STRING },
        highValueConfirmed: { type: Type.BOOLEAN },
      },
      required: ["confirmationId"],
    },
  },
  {
    name: "track_order",
    description: "Track an existing order by ID.",
    parameters: {
      type: Type.OBJECT,
      properties: { orderId: { type: Type.STRING } },
      required: ["orderId"],
    },
  },
  {
    name: "cancel_order",
    description: "Cancel an eligible order by ID.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ["orderId"],
    },
  },
];

/**
 * Native @google/genai runner that preserves `thoughtSignature` parts verbatim
 * across multi-step tool calls (required by Gemini 3.5+ models).
 */
export async function runWithNativeGemini(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  user: User;
  message: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  tracedExecute: <T>(
    toolName: string,
    inputSummary: Record<string, unknown>,
    fn: () => Promise<T>
  ) => Promise<T>;
  toolCalls: AgentToolTraceEvent[];
  onEvent?: (event: AgentStreamEvent) => void;
  startedAt: number;
}): Promise<AgentRunResult> {
  const {
    apiKey,
    model,
    systemInstruction,
    user,
    message,
    history,
    tracedExecute,
    toolCalls,
    onEvent,
    startedAt,
  } = params;

  const ai = new GoogleGenAI({ apiKey });
  const userExplicitlyConfirmed = isExplicitOrderConfirmation(message);

  const contents: Content[] = [
    ...(history ?? []).slice(-12).map((h) => ({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.content }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];

  let latestPreview: Record<string, unknown> | null = null;
  let latestOrder: Record<string, unknown> | null = null;
  let finalText = "";

  for (let step = 0; step < 6; step++) {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: TWIGGY_GEMINI_TOOLS }],
      },
    });

    const candidateContent = response.candidates?.[0]?.content;
    const parts = candidateContent?.parts ?? [];
    const fnCalls = parts
      .filter((p) => p.functionCall && typeof p.functionCall.name === "string")
      .map((p) => p.functionCall!);

    if (fnCalls.length === 0) {
      finalText =
        response.text ??
        parts
          .map((p) => p.text ?? "")
          .join("")
          .trim();
      break;
    }

    // Preserve the exact model content object (including thoughtSignature!)
    contents.push(candidateContent!);

    const responseParts = [];
    for (const fc of fnCalls) {
      const name = fc.name!;
      const args = (fc.args ?? {}) as Record<string, unknown>;
      let output: unknown;

      try {
        switch (name) {
          case "search_restaurants":
            output = await tracedExecute("search_restaurants", args, () =>
              searchRestaurants(
                {
                  query: args.query as string | undefined,
                  city: args.city as string | undefined,
                  cuisine: args.cuisine as string | undefined,
                  diet: args.diet as "veg" | "nonveg" | "jain" | "eggetarian" | undefined,
                  maxPrice: args.maxPrice as number | undefined,
                  minSpiceLevel: args.minSpiceLevel as number | undefined,
                  maxSpiceLevel: args.maxSpiceLevel as number | undefined,
                  excludeAllergens: args.excludeAllergens as string[] | undefined,
                  jainFriendly: args.jainFriendly as boolean | undefined,
                  maxEtaMinutes: args.maxEtaMinutes as number | undefined,
                  limit: (args.limit as number | undefined) ?? 8,
                },
                user
              )
            );
            break;
          case "get_menu":
            output = await tracedExecute("get_menu", args, () =>
              getMenu(
                {
                  restaurantId: String(args.restaurantId ?? ""),
                  diet: args.diet as "veg" | "nonveg" | "jain" | "eggetarian" | undefined,
                  maxPrice: args.maxPrice as number | undefined,
                  query: args.query as string | undefined,
                },
                user
              )
            );
            break;
          case "add_to_cart":
            output = await tracedExecute("add_to_cart", args, () =>
              addToCart(user, {
                dishId: String(args.dishId ?? ""),
                quantity: Number(args.quantity ?? 1),
                allowOverBudget: Boolean(args.allowOverBudget),
              })
            );
            break;
          case "view_cart":
            output = await tracedExecute("view_cart", {}, () => viewCart(user));
            break;
          case "preview_order": {
            const prev = await tracedExecute("preview_order", args, () =>
              previewOrder(user, {
                deliveryAddress: args.deliveryAddress as string | undefined,
                maxBudget: args.maxBudget as number | undefined,
              })
            );
            latestPreview = prev as unknown as Record<string, unknown>;
            onEvent?.({ type: "preview", data: prev });
            output = prev;
            break;
          }
          case "place_order": {
            if (!userExplicitlyConfirmed) {
              throw new AppError(
                "EXPLICIT_CONFIRMATION_REQUIRED",
                "Order was not placed because explicit user confirmation was not given.",
                403
              );
            }
            const ord = await tracedExecute("place_order", args, () =>
              placeOrder(user, {
                confirmationId: String(args.confirmationId ?? ""),
                highValueConfirmed: Boolean(args.highValueConfirmed),
              })
            );
            latestOrder = ord as unknown as Record<string, unknown>;
            onEvent?.({ type: "order", data: ord });
            output = ord;
            break;
          }
          case "track_order":
            output = await tracedExecute("track_order", args, () =>
              trackOrder(user.id, String(args.orderId ?? ""))
            );
            break;
          case "cancel_order":
            output = await tracedExecute("cancel_order", args, () =>
              cancelOrder(user.id, {
                orderId: String(args.orderId ?? ""),
                reason: args.reason as string | undefined,
              })
            );
            break;
          default:
            output = { error: `Unknown tool: ${name}` };
        }
      } catch (err) {
        output = {
          error: {
            code: err instanceof AppError ? err.code : "TOOL_ERROR",
            message: err instanceof Error ? err.message : String(err),
          },
        };
      }

      responseParts.push({
        functionResponse: {
          name,
          response:
            output && typeof output === "object"
              ? (output as Record<string, unknown>)
              : { result: output },
        },
      });
    }

    contents.push({ role: "user", parts: responseParts });
  }

  const rawReply =
    sanitizeUntrustedText(finalText).sanitized ||
    finalText ||
    "I've checked your request—let me know how you'd like to proceed.";
  // Strip raw Markdown formatting symbols so clients rendering plain text stay clean
  const reply = rawReply
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "");

  onEvent?.({ type: "text", data: reply });
  const done: AgentRunResult = {
    reply,
    toolCalls,
    preview: latestPreview,
    order: latestOrder,
    needsClarification: /\?$/.test(reply.trim()) && !latestPreview && !latestOrder,
    needsConfirmation: Boolean(latestPreview) && !latestOrder,
    providerUsed: `gemini:${model}`,
    latencyMs: Date.now() - startedAt,
  };
  onEvent?.({ type: "done", data: done });
  return done;
}
