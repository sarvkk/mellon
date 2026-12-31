import { createHttpTransport } from "./http-transport";
import {
  TransportRpcError,
  type ClientTransport,
} from "./types";
import { createWsTransport } from "./ws-transport";

const CONNECTION_ERROR_CODES = new Set(["ws_unavailable", "ws_closed", "ws_timeout"]);

function isConnectionError(err: unknown): boolean {
  return (
    err instanceof TransportRpcError &&
    typeof err.code === "string" &&
    CONNECTION_ERROR_CODES.has(err.code)
  );
}

/**
 * Prefers the typed WebSocket RPC channel and transparently falls back to the
 * HTTP/SSE transport only when the socket itself is unavailable.
 */
export function createBrowserTransport(): ClientTransport {
  const http = createHttpTransport();
  if (typeof window === "undefined" || typeof WebSocket === "undefined") {
    return http;
  }
  const ws = createWsTransport();

  const fallback = async <T>(
    wsCall: () => Promise<T>,
    httpCall: () => Promise<T>,
  ): Promise<T> => {
    try {
      return await wsCall();
    } catch (err) {
      if (!isConnectionError(err)) throw err;
      return httpCall();
    }
  };

  return {
    kind: "ws",
    loadWorkspace: (options) =>
      fallback(() => ws.loadWorkspace(options), () => http.loadWorkspace(options)),
    loadTrackTurns: (trackId) =>
      fallback(
        () => (ws.loadTrackTurns ? ws.loadTrackTurns(trackId) : http.loadTrackTurns!(trackId)),
        () => http.loadTrackTurns!(trackId),
      ),
    saveWorkspace: (workspace) =>
      fallback(() => ws.saveWorkspace(workspace), () => http.saveWorkspace(workspace)),
    flushWorkspaceBeacon: (workspace) => ws.flushWorkspaceBeacon(workspace),
    listTurns: () => fallback(() => ws.listTurns(), () => http.listTurns()),
    startTurn: (params) => fallback(() => ws.startTurn(params), () => http.startTurn(params)),
    resumeTurn: (turnId, cursor) =>
      fallback(() => ws.resumeTurn(turnId, cursor), () => http.resumeTurn(turnId, cursor)),
    cancelTurn: (params) => fallback(() => ws.cancelTurn(params), () => http.cancelTurn(params)),
    resolvePermission: (requestId, optionId) =>
      fallback(
        () => ws.resolvePermission(requestId, optionId),
        () => http.resolvePermission(requestId, optionId),
      ),
    dispose: () => {
      ws.dispose();
      http.dispose();
    },
  };
}
