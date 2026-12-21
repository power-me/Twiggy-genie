import type { IncomingMessage, ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { authenticateBearerToken } from "@twiggy/commerce";
import { AppError } from "@twiggy/shared";
import { createTwiggyMcpServer } from "./server.js";

/**
 * Stateless Streamable HTTP MCP handler.
 * Every request is authenticated with a Bearer JWT token and gets an isolated
 * MCP server instance scoped strictly to that user.
 */
export async function handleMcpHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  parsedBody?: unknown
): Promise<void> {
  // CORS preflight support for MCP Inspector / browser clients
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, mcp-session-id, Last-Event-ID"
  );
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  let user;
  try {
    const authHeader =
      typeof req.headers.authorization === "string" ? req.headers.authorization : undefined;
    user = await authenticateBearerToken(authHeader);
  } catch (err) {
    const status = err instanceof AppError ? err.statusCode : 401;
    const code = err instanceof AppError ? err.code : "UNAUTHORIZED";
    const message = err instanceof AppError ? err.message : "Authentication required";
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32001, message, data: { code } },
        id: null,
      })
    );
    return;
  }

  if (req.method !== "POST") {
    res.writeHead(405, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed. Use POST for stateless Streamable HTTP MCP." },
        id: null,
      })
    );
    return;
  }

  const server = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : "Internal MCP server error",
          },
          id: null,
        })
      );
    }
  }
}
