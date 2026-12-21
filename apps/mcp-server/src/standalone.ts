import http from "node:http";
import { handleMcpHttpRequest } from "./http.js";
import { TWIGGY_MCP_TOOL_NAMES } from "./server.js";

const PORT = Number(process.env.MCP_PORT ?? 4100);
const HOST = process.env.MCP_HOST ?? "0.0.0.0";

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (url.pathname === "/health" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        status: "ok",
        service: "twiggy-genie-mcp-server",
        transport: "streamable-http",
        endpoint: "/mcp",
        tools: TWIGGY_MCP_TOOL_NAMES,
      })
    );
    return;
  }

  if (url.pathname === "/mcp") {
    await handleMcpHttpRequest(req, res);
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Not found. Use POST /mcp or GET /health." }));
});

server.listen(PORT, HOST, () => {
  console.log(`[twiggy-mcp-server] Streamable HTTP MCP listening on http://${HOST}:${PORT}/mcp`);
  console.log(`[twiggy-mcp-server] Registered tools (${TWIGGY_MCP_TOOL_NAMES.length}): ${TWIGGY_MCP_TOOL_NAMES.join(", ")}`);
});
