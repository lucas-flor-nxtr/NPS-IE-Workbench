// NPS/IE Workbench server: the API (/api, Azure SQL) and the built web app,
// on one port (8080) inside the container.
import { createServer } from "node:http";
import { handleApi } from "./api";
import { config, missingConfig } from "./config";
import { ensureSchema } from "./db";
import { SECURITY_HEADERS, staticHandler } from "./static";

const serveStatic = staticHandler(config.staticDir);
let schemaReady = false;

const server = createServer((req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end("ok");
  }
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    if (!schemaReady) {
      res.writeHead(503, { "Content-Type": "application/json", "Retry-After": "5" });
      return res.end(JSON.stringify({ error: { message: "Database is not ready yet." } }));
    }
    void handleApi(req, res, url);
    return;
  }
  void serveStatic(req, res, url).catch((e) => {
    console.error("[static] failed:", url.pathname, e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});

async function prepareDatabase(attempt = 1): Promise<void> {
  const missing = missingConfig();
  if (missing.length) {
    console.error("[db] missing configuration:", missing.join(", "));
    return;
  }
  try {
    await ensureSchema();
    schemaReady = true;
    console.log("[db] schema ready");
  } catch (e) {
    const wait = Math.min(60, 5 * attempt);
    console.error("[db] schema setup failed; retrying in seconds:", wait, e);
    setTimeout(() => void prepareDatabase(attempt + 1), wait * 1000);
  }
}

server.listen(config.port, () => {
  console.log("[server] listening on port", config.port);
  void prepareDatabase();
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
