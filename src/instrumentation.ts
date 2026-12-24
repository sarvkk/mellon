/**
 * Next.js instrumentation hook: installs the loopback-only WebSocket RPC
 * upgrade handler into the running Next server process (dev and standalone),
 * then schedules non-blocking background pre-warming of the local SQLite DB,
 * ACP binary detection, and primary installed stdio ACP agent handshake so
 * renderer hydration and agent startup overlap instead of running serially.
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
      setImmediate(() => {
        void (async () => {
          try {
            const [
              { getLocalDatabase },
              { detectInstalledAcpAgents, probeAcpSessionInfo },
              { loadAcpRegistry },
              { isHttpAgentId },
            ] = await Promise.all([
              import("./lib/local-db"),
              import("./lib/acp/manager"),
              import("./lib/acp/registry"),
              import("./lib/llm/providers"),
            ]);
            // Open SQLite and probe installed ACP binaries concurrently while
            // the client fetches HTML/JS chunks.
            const [, agents] = await Promise.all([
              getLocalDatabase().catch(() => null),
              detectInstalledAcpAgents(),
            ]);
            const preferred = loadAcpRegistry().defaultAgent;
            const target =
              (preferred &&
                preferred !== "grok" &&
                !isHttpAgentId(preferred) &&
                agents.find((a) => a.id === preferred && a.installed)) ||
              agents.find((a) => a.installed && a.id !== "grok" && !isHttpAgentId(a.id));
            if (target) {
              const cwd = process.env.ACP_DEFAULT_CWD || process.cwd();
              await probeAcpSessionInfo(target.id, cwd);
            }
          } catch {
            // Best-effort boot pre-warm; never interfere with live requests.
          }
        })();
      });
    }
  }
}
