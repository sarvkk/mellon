/**
 * Next.js instrumentation hook: installs the loopback-only WebSocket RPC
 * upgrade handler into the running Next server process (dev and standalone).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [{ installWsRpcServer }, { logInfo }] = await Promise.all([
      import("./lib/ws-server"),
      import("./lib/logger"),
    ]);
    installWsRpcServer();
    logInfo("server", "instrumentation registered", { node: process.version });
  }
}
