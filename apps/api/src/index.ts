import { buildApiServer } from "./app.js";

const PORT = Number(process.env.API_PORT ?? 4000);
const HOST = process.env.API_HOST ?? "0.0.0.0";

async function start() {
  const app = await buildApiServer({ enableSimulator: true });
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`Twiggy Genie API running at http://${HOST}:${PORT}`);
  app.log.info(`Remote MCP endpoint mounted at http://${HOST}:${PORT}/mcp`);
}

start().catch((err) => {
  console.error("[twiggy-api] Failed to start:", err);
  process.exit(1);
});
