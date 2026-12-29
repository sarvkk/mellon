// Preloaded before Next's HTTP server is created (dev via `node -r`, standalone
// via a prepended require in server.js). Routes `/api/ws` upgrades to the
// handler registered later by src/instrumentation.ts -> src/lib/ws-server.ts.
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomBytes } = require("node:crypto");

function loadOrCreateLocalSessionToken() {
  const mellonHome = (process.env.MELLON_HOME || "").trim() || path.join(os.homedir(), ".mellon");
  const tokenPath = path.join(mellonHome, "session-token");
  try {
    const existing = fs.readFileSync(tokenPath, "utf8").trim();
    if (existing.length >= 32) return existing;
  } catch {
    // Token file does not exist yet.
  }
  const generated = randomBytes(24).toString("hex");
  try {
    fs.mkdirSync(mellonHome, { recursive: true });
    fs.writeFileSync(tokenPath, `${generated}\n`, { mode: 0o600, flag: "wx" });
    return generated;
  } catch (err) {
    if (err && err.code === "EEXIST") {
      try {
        const raced = fs.readFileSync(tokenPath, "utf8").trim();
        if (raced.length >= 32) return raced;
      } catch {
        // Fall back to generated token in memory.
      }
    }
    return generated;
  }
}

if (!process.argv.includes("dev") && !process.env.MELLON_SESSION_TOKEN?.trim()) {
  process.env.MELLON_SESSION_TOKEN = loadOrCreateLocalSessionToken();
  if (process.stdout.isTTY) {
    const port = Number(process.env.PORT) || 3000;
    console.info(`Open http://localhost:${port}/?token=${process.env.MELLON_SESSION_TOKEN} to pair this browser.`);
  }
}

const g = globalThis;
if (!g.__mellon_ws_bridge_installed__) {
  g.__mellon_ws_bridge_installed__ = true;
  const originalCreateServer = http.createServer;
  http.createServer = function patchedCreateServer(...args) {
    const server = originalCreateServer.apply(this, args);
    // HTTP shutdown waits for upgraded sockets. Electron keeps its window
    // open until Next exits, so drain RPC connections before SQLite shutdown.
    const rpcSockets = new Set();
    const close = server.close;
    server.close = function closeWithRpc(...closeArgs) {
      const result = close.apply(this, closeArgs);
      for (const socket of rpcSockets) socket.destroy();
      return result;
    };
    const originalEmit = server.emit.bind(server);
    server.emit = function patchedEmit(event, ...eventArgs) {
      if (event === "upgrade") {
        const [req, socket] = eventArgs;
        try {
          const url = new URL(req.url || "/", "http://127.0.0.1");
          if (url.pathname === "/api/ws") {
            const handler = g.__mellon_ws_upgrade_handler__;
            if (typeof handler === "function") {
              rpcSockets.add(socket);
              socket.once("close", () => rpcSockets.delete(socket));
              handler(req, socket, eventArgs[2], url);
            } else {
              try {
                socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
              } catch {
                // ignore
              }
              socket.destroy();
            }
            return true;
          }
        } catch {
          // fall through to Next's handler
        }
      }
      return originalEmit(event, ...eventArgs);
    };
    return server;
  };
}
