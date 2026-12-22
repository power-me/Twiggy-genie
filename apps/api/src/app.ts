import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { ZodError } from "zod";
import {
  addGroupOrderItem,
  addToCart,
  authenticateBearerToken,
  cancelOrder,
  clearCart,
  createEvalUserAndToken,
  createGroupOrder,
  getGroupOrderByCode,
  getMenu,
  getRestaurantById,
  getUserPreferences,
  getUserProfile,
  getUserUsualOrderSuggestion,
  listUserOrders,
  loginUser,
  OrderLifecycleSimulator,
  placeOrder,
  previewOrder,
  registerUser,
  removeCartItem,
  removeGroupOrderItem,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  updateUserProfile,
  viewCart,
} from "@twiggy/commerce";
import { runGenieAgent } from "@twiggy/agent";
import { prisma, type User } from "@twiggy/database";
import { handleMcpHttpRequest, TWIGGY_MCP_TOOL_NAMES } from "@twiggy/mcp-server";
import { AppError } from "@twiggy/shared";
import {
  addToCartInputSchema,
  agentChatRequestSchema,
  cancelOrderInputSchema,
  evalTokenRequestSchema,
  getMenuInputSchema,
  loginSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  registerSchema,
  searchRestaurantsInputSchema,
  updateCartItemSchema,
  updateProfileSchema,
} from "@twiggy/validation";

declare module "fastify" {
  interface FastifyRequest {
    authUser?: User;
  }
}

async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  try {
    const authHeader = request.headers.authorization;
    request.authUser = await authenticateBearerToken(authHeader);
  } catch (err) {
    const status = err instanceof AppError ? err.statusCode : 401;
    const code = err instanceof AppError ? err.code : "UNAUTHORIZED";
    const message = err instanceof AppError ? err.message : "Authentication required.";
    return reply.status(status).send({ error: { code, message } });
  }
}

async function optionalAuth(request: FastifyRequest) {
  const authHeader = request.headers.authorization;
  if (!authHeader) return;
  try {
    request.authUser = await authenticateBearerToken(authHeader);
  } catch {
    request.authUser = undefined;
  }
}

export async function buildApiServer(options?: { enableSimulator?: boolean }) {
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
    trustProxy: true,
  });

  const allowedOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:3000")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const isAllowedOrigin = (origin?: string): boolean => {
    if (!origin) return true;
    const normalized = origin.replace(/\/+$/, "");
    if (allowedOrigins.includes("*") || allowedOrigins.includes(normalized)) return true;
    // Allow this project's own Vercel preview & production deployments
    if (/^https:\/\/twiggy-genie(-[a-z0-9-]+)?\.vercel\.app$/i.test(normalized)) return true;
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) return true;
    return false;
  };

  await app.register(cors, {
    origin: (origin, cb) => {
      cb(null, isAllowedOrigin(origin));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "mcp-session-id", "Last-Event-ID"],
    exposedHeaders: ["mcp-session-id"],
  });

  await app.register(rateLimit, {
    max: Number(process.env.RATE_LIMIT_MAX ?? 300),
    timeWindow: "1 minute",
  });

  // Centralized safe error handler
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload.",
          details: error.flatten().fieldErrors,
        },
      });
    }
    const statusCode =
      typeof (error as { statusCode?: number }).statusCode === "number"
        ? (error as { statusCode: number }).statusCode
        : 500;
    app.log.error(error);
    return reply.status(statusCode).send({
      error: {
        code: statusCode >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
        message:
          statusCode >= 500
            ? "An unexpected server error occurred."
            : error instanceof Error
              ? error.message
              : "Bad request.",
      },
    });
  });

  // Health check
  app.get("/health", async () => {
    let dbOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }
    return {
      status: dbOk ? "ok" : "degraded",
      service: "twiggy-genie-api",
      database: dbOk ? "connected" : "disconnected",
      mcpEndpoint: "/mcp",
      mcpTools: TWIGGY_MCP_TOOL_NAMES,
      timestamp: new Date().toISOString(),
    };
  });

  // ---------------------------------------------------------------------------
  // Remote MCP Server endpoint (Streamable HTTP) mounted at /mcp
  // ---------------------------------------------------------------------------
  app.all("/mcp", async (request, reply) => {
    reply.hijack();
    await handleMcpHttpRequest(request.raw, reply.raw, request.body);
  });

  // ---------------------------------------------------------------------------
  // Mandatory Automated Evaluation Endpoint
  // POST /api/eval/token -> { token: "..." }
  // ---------------------------------------------------------------------------
  app.post("/api/eval/token", async (request, reply) => {
    const parsed = evalTokenRequestSchema.parse(request.body);
    const { token } = await createEvalUserAndToken(parsed);
    return reply.status(200).send({ token });
  });

  // ---------------------------------------------------------------------------
  // Authentication & Profile
  // ---------------------------------------------------------------------------
  app.post("/api/auth/register", async (request, reply) => {
    const parsed = registerSchema.parse(request.body);
    const result = await registerUser(parsed);
    return reply.status(201).send(result);
  });

  app.post("/api/auth/login", async (request) => {
    const parsed = loginSchema.parse(request.body);
    return loginUser(parsed);
  });

  app.get("/api/profile", { preHandler: [requireAuth] }, async (request) => {
    const user = await getUserProfile(request.authUser!.id);
    const [preferences, usualOrder] = await Promise.all([
      getUserPreferences(request.authUser!.id, 10),
      getUserUsualOrderSuggestion(request.authUser!.id),
    ]);
    return { user, preferences, usualOrder };
  });

  app.patch("/api/profile", { preHandler: [requireAuth] }, async (request) => {
    const parsed = updateProfileSchema.parse(request.body);
    const user = await updateUserProfile(request.authUser!.id, parsed);
    return { user };
  });

  // ---------------------------------------------------------------------------
  // Restaurants & Menus (Commerce API)
  // ---------------------------------------------------------------------------
  app.get("/api/restaurants", { preHandler: [optionalAuth] }, async (request) => {
    const q = request.query as Record<string, string | undefined>;
    const parsed = searchRestaurantsInputSchema.parse({
      query: q.query,
      city: q.city,
      cuisine: q.cuisine,
      diet: q.diet,
      maxPrice: q.maxPrice ? Number(q.maxPrice) : undefined,
      budget: q.budget ? Number(q.budget) : undefined,
      minSpiceLevel: q.minSpiceLevel ? Number(q.minSpiceLevel) : undefined,
      maxSpiceLevel: q.maxSpiceLevel ? Number(q.maxSpiceLevel) : undefined,
      excludeAllergens: q.excludeAllergens
        ? q.excludeAllergens.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined,
      jainFriendly: q.jainFriendly === "true" ? true : q.jainFriendly === "false" ? false : undefined,
      minRating: q.minRating ? Number(q.minRating) : undefined,
      maxEtaMinutes: q.maxEtaMinutes ? Number(q.maxEtaMinutes) : undefined,
      openOnly: q.openOnly === "false" ? false : true,
      limit: q.limit ? Number(q.limit) : 10,
    });
    return searchRestaurants(parsed, request.authUser);
  });

  app.get("/api/restaurants/:id", { preHandler: [optionalAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    return getRestaurantById(id, request.authUser);
  });

  app.get("/api/restaurants/:id/menu", { preHandler: [optionalAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    const q = request.query as Record<string, string | undefined>;
    const parsed = getMenuInputSchema.parse({
      restaurantId: id,
      diet: q.diet,
      maxPrice: q.maxPrice ? Number(q.maxPrice) : undefined,
      minSpiceLevel: q.minSpiceLevel ? Number(q.minSpiceLevel) : undefined,
      maxSpiceLevel: q.maxSpiceLevel ? Number(q.maxSpiceLevel) : undefined,
      excludeAllergens: q.excludeAllergens
        ? q.excludeAllergens.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined,
      jainFriendly: q.jainFriendly === "true" ? true : undefined,
      query: q.query,
    });
    return getMenu(parsed, request.authUser);
  });

  // ---------------------------------------------------------------------------
  // Cart Management (Strictly User-Isolated)
  // ---------------------------------------------------------------------------
  app.get("/api/cart", { preHandler: [requireAuth] }, async (request) => {
    return viewCart(request.authUser!);
  });

  app.post("/api/cart/items", { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = addToCartInputSchema.parse(request.body);
    const cart = await addToCart(request.authUser!, parsed);
    return reply.status(201).send(cart);
  });

  app.patch("/api/cart/items/:dishId", { preHandler: [requireAuth] }, async (request) => {
    const { dishId } = request.params as { dishId: string };
    const parsed = updateCartItemSchema.parse(request.body);
    return updateCartItemQuantity(
      request.authUser!,
      dishId,
      parsed.quantity,
      parsed.allowOverBudget ?? false
    );
  });

  app.delete("/api/cart/items/:dishId", { preHandler: [requireAuth] }, async (request) => {
    const { dishId } = request.params as { dishId: string };
    return removeCartItem(request.authUser!, dishId);
  });

  app.delete("/api/cart", { preHandler: [requireAuth] }, async (request) => {
    return clearCart(request.authUser!);
  });

  // ---------------------------------------------------------------------------
  // Order Preview, Placement, Tracking & Cancellation
  // ---------------------------------------------------------------------------
  app.post("/api/orders/preview", { preHandler: [requireAuth] }, async (request) => {
    const parsed = previewOrderInputSchema.parse(request.body ?? {});
    return previewOrder(request.authUser!, parsed);
  });

  app.post("/api/orders", { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = placeOrderInputSchema.parse(request.body);
    const order = await placeOrder(request.authUser!, parsed);
    return reply.status(201).send(order);
  });

  app.get("/api/orders", { preHandler: [requireAuth] }, async (request) => {
    const orders = await listUserOrders(request.authUser!.id);
    return { orders };
  });

  app.get("/api/orders/:orderId", { preHandler: [requireAuth] }, async (request) => {
    const { orderId } = request.params as { orderId: string };
    return trackOrder(request.authUser!.id, orderId);
  });

  app.post("/api/orders/:orderId/cancel", { preHandler: [requireAuth] }, async (request) => {
    const { orderId } = request.params as { orderId: string };
    const body = (request.body ?? {}) as { reason?: string };
    const parsed = cancelOrderInputSchema.parse({ orderId, reason: body.reason });
    return cancelOrder(request.authUser!.id, parsed);
  });

  // ---------------------------------------------------------------------------
  // Group Orders (Shared link where friends add items)
  // ---------------------------------------------------------------------------
  app.post("/api/group-orders", { preHandler: [requireAuth] }, async (request, reply) => {
    const body = (request.body ?? {}) as { restaurantId: string; title?: string };
    const group = await createGroupOrder(request.authUser!, {
      restaurantId: String(body.restaurantId ?? ""),
      title: body.title,
    });
    return reply.status(201).send(group);
  });

  app.get("/api/group-orders/:shareCode", async (request) => {
    const { shareCode } = request.params as { shareCode: string };
    return getGroupOrderByCode(shareCode);
  });

  app.post("/api/group-orders/:shareCode/items", async (request, reply) => {
    const { shareCode } = request.params as { shareCode: string };
    const body = (request.body ?? {}) as {
      contributorName: string;
      dishId: string;
      quantity?: number;
    };
    const updated = await addGroupOrderItem(shareCode, {
      contributorName: String(body.contributorName ?? ""),
      dishId: String(body.dishId ?? ""),
      quantity: body.quantity,
    });
    return reply.status(201).send(updated);
  });

  app.delete(
    "/api/group-orders/:shareCode/items/:itemId",
    { preHandler: [requireAuth] },
    async (request) => {
      const { shareCode, itemId } = request.params as { shareCode: string; itemId: string };
      return removeGroupOrderItem(request.authUser!, shareCode, itemId);
    }
  );

  // ---------------------------------------------------------------------------
  // Genie AI Agent (SSE Streaming + Tool-Call Traces)
  // ---------------------------------------------------------------------------
  app.post("/api/agent/chat", { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = agentChatRequestSchema.parse(request.body);
    const acceptsSse = request.headers.accept?.includes("text/event-stream");

    if (acceptsSse) {
      const origin = typeof request.headers.origin === "string" ? request.headers.origin : undefined;
      const corsHeaders: Record<string, string> =
        origin && isAllowedOrigin(origin)
          ? {
              "Access-Control-Allow-Origin": origin,
              "Access-Control-Allow-Credentials": "true",
              Vary: "Origin",
            }
          : {};

      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        ...corsHeaders,
      });

      const sendEvent = (event: string, data: unknown) => {
        reply.raw.write(`event: ${event}\n`);
        reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
      };

      try {
        await runGenieAgent({
          user: request.authUser!,
          message: parsed.message,
          history: parsed.history,
          confirmationId: parsed.confirmationId,
          highValueConfirmed: parsed.highValueConfirmed,
          onEvent: (ev) => sendEvent(ev.type, ev.data),
        });
      } catch (err) {
        sendEvent("error", {
          message: err instanceof Error ? err.message : "Agent execution error",
        });
      } finally {
        reply.raw.end();
      }
      return reply;
    }

    return runGenieAgent({
      user: request.authUser!,
      message: parsed.message,
      history: parsed.history,
      confirmationId: parsed.confirmationId,
      highValueConfirmed: parsed.highValueConfirmed,
    });
  });

  // Lifecycle simulator
  const simulator = options?.enableSimulator !== false ? new OrderLifecycleSimulator() : null;
  if (simulator) {
    app.addHook("onReady", async () => {
      simulator.start();
    });
    app.addHook("onClose", async () => {
      simulator.stop();
    });
  }

  return app;
}
