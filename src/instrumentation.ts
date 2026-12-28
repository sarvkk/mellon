/**
 * Next.js instrumentation hook: installs the loopback-only WebSocket RPC
 * upgrade handler into the running Next server process (dev and standalone),
 * then warms SQLite and binary discovery. Only the client knows which
 * agent and project to launch, so session creation waits for its request.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [{ installWsRpcServer }, { logInfo }] = await Promise.all([
      import("./lib/ws-server"),
      import("./lib/logger"),
    ]);
    installWsRpcServer();
    logInfo("server", "instrumentation registered", { node: process.version });

    const g = globalThis as Record<string, unknown>;
    const PREWARM_KEY = "__mellon_boot_prewarm_started_v1__";
    if (!g[PREWARM_KEY] && process.env.NEXT_PHASE !== "phase-production-build") {
      g[PREWARM_KEY] = true;
      (await import("./lib/telemetry")).track();
      setImmediate(() => {
        void (async () => {
          try {
            const [{ getLocalDatabase }, { detectInstalledAcpAgents }] = await Promise.all([
              import("./lib/local-db"),
              import("./lib/acp/manager"),
            ]);
            await Promise.all([getLocalDatabase(), detectInstalledAcpAgents()]);
          } catch {
            // Best-effort boot pre-warm; never interfere with live requests.
          }
        })();
      });
    }
  }
}
