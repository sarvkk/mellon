import { getMellonHome } from "@/lib/backup";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { resolveAcpPermissionRequest } from "@/lib/acp/acp-runtime";
import { getTurn, initializeTurnJournal, subscribeTurn, type LiveTurn } from "@/lib/acp/turn-broker";
import { cancelAcpTurn, openAcpTurn, TurnStartError } from "@/lib/acp/turn-service";
import {
  acpTurnsResponseSchema,
  abortRequestSchema,
  permissionResolveRequestSchema,
  rpcRequestEnvelopeSchema,
  rpcTurnDetachParamsSchema,
  rpcTurnEndNotificationSchema,
  rpcTurnEventNotificationSchema,
  rpcTurnResumeParamsSchema,
  rpcTurnsListParamsSchema,
  rpcWorkspaceGetParamsSchema,
  rpcWorkspaceTrackTurnsParamsSchema,
  streamRequestSchema,
  workspaceGetResponseSchema,
  workspaceTrackTurnsResponseSchema,
  WORKSPACE_RPC_VERSION,
  workspaceWriteRequestSchema,
} from "@/lib/wire";
import {
  loadTrackTurnsForClient,
  loadWorkspaceForClient,
  saveWorkspaceForClient,
  listRecoverableTurns,
  UnsupportedDbSchemaError,
} from "@/lib/workspace-service";
import {
  getConfiguredSessionToken,
  hasValidSessionToken,
  isLoopbackHostname,
} from "@/lib/auth";
import { WorkspaceConflictError, type WorkspaceSnapshot } from "@/lib/workspace-store";

const GLOBAL_HANDLER_KEY = "__mellon_ws_upgrade_handler__";
const GLOBAL_WSS_KEY = "__mellon_ws_rpc_server_v1__";

function headerValue(req: IncomingMessage, name: string): string | undefined {
  const raw = req.headers[name.toLowerCase()];
  return Array.isArray(raw) ? raw[0] : raw;
}

function isAllowedUpgrade(req: IncomingMessage): boolean {
  const hostHeader = req.headers.host || "";
  if (!hostHeader) return false;
  let hostname: string;
  try {
    hostname = new URL(`http://${hostHeader}`).hostname.toLowerCase();
  } catch {
    return false;
  }
  const loopback = isLoopbackHostname(hostname);
  if (!loopback && !getConfiguredSessionToken()) return false;

  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.host.toLowerCase() !== hostHeader.toLowerCase()) return false;
      if (!parsed.protocol.startsWith("http")) return false;
    } catch {
      return false;
    }
  }
  if (req.headers["sec-fetch-site"] === "cross-site") return false;
  if (!hasValidSessionToken((name) => headerValue(req, name))) return false;
  return true;
}

type SendFn = (payload: unknown) => void;

interface RpcContext {
  id: string | number;
  method: string;
  params: unknown;
  send: SendFn;
  subscribe: (turn: LiveTurn, fromSeq: number) => void;
  detach: (turnId: string) => void;
}

function rpcError(id: string | number, message: string, code?: string, details?: unknown) {
  return {
    id,
    ok: false as const,
    error: {
      message,
      ...(code ? { code } : {}),
      ...(details !== undefined ? { details } : {}),
    },
  };
}

function ok(id: string | number, result?: unknown) {
  return { id, ok: true as const, ...(result !== undefined ? { result } : {}) };
}

async function handleRpc(ctx: RpcContext): Promise<unknown> {
  const { id, method, params, send, subscribe, detach } = ctx;

  if (method === "workspace.get") {
    const parsed = rpcWorkspaceGetParamsSchema.safeParse(params ?? {});
    if (!parsed.success) {
      return rpcError(id, "Invalid workspace.get params.", "invalid_params", parsed.error.issues);
    }
    const result = await loadWorkspaceForClient(
      parsed.data.lazyTurns ? { lazyTurns: true } : undefined,
    );
    const checked = workspaceGetResponseSchema.safeParse(result);
    if (!checked.success) {
      return rpcError(id, "Workspace response failed validation.", "internal");
    }
    return ok(id, checked.data);
  }

  if (method === "workspace.trackTurns") {
    const parsed = rpcWorkspaceTrackTurnsParamsSchema.safeParse(params);
    if (!parsed.success) {
      return rpcError(
        id,
        "Invalid workspace.trackTurns params.",
        "invalid_params",
        parsed.error.issues,
      );
    }
    const result = await loadTrackTurnsForClient(parsed.data.trackId);
    const checked = workspaceTrackTurnsResponseSchema.safeParse(result);
    if (!checked.success) {
      return rpcError(id, "Track turns response failed validation.", "internal");
    }
    return ok(id, checked.data);
  }

  if (method === "workspace.save") {
    const parsed = workspaceWriteRequestSchema.safeParse(params);
    if (!parsed.success) {
      return rpcError(id, "Invalid workspace payload.", "invalid_params", parsed.error.issues);
    }
    const record = "workspace" in parsed.data ? parsed.data.workspace : parsed.data;
    try {
      const saved = await saveWorkspaceForClient(record as Partial<WorkspaceSnapshot>);
      return ok(id, { ...saved, storage: "sqlite" });
    } catch (err) {
      if (err instanceof WorkspaceConflictError) return rpcError(id, err.message, "409");
      throw err;
    }
  }

  if (method === "turns.list") {
    const parsed = rpcTurnsListParamsSchema.safeParse(params ?? {});
    if (!parsed.success) {
      return rpcError(id, "Invalid turns.list params.", "invalid_params", parsed.error.issues);
    }
    const turns = await listRecoverableTurns({
      trackId: parsed.data.trackId,
      activeOnly: parsed.data.activeOnly === true,
    });
    const checked = acpTurnsResponseSchema.safeParse({ turns });
    if (!checked.success) {
      return rpcError(id, "Turn list response failed validation.", "internal");
    }
    return ok(id, checked.data);
  }

  if (method === "turn.start") {
    const parsed = streamRequestSchema.safeParse(params);
    if (!parsed.success) {
      return rpcError(id, "Invalid turn.start params.", "invalid_params", parsed.error.issues);
    }
    try {
      const { turn, fromSeq } = await openAcpTurn(parsed.data);
      send(ok(id, { turnId: turn.turnId, fromSeq }));
      subscribe(turn, fromSeq);
      return undefined;
    } catch (err) {
      if (err instanceof TurnStartError) {
        return rpcError(
          id,
          err.message,
          String(err.status),
          err.activeTurnId ? { activeTurnId: err.activeTurnId } : undefined,
        );
      }
      throw err;
    }
  }

  if (method === "turn.resume") {
    const parsed = rpcTurnResumeParamsSchema.safeParse(params);
    if (!parsed.success) {
      return rpcError(id, "Invalid turn.resume params.", "invalid_params", parsed.error.issues);
    }
    initializeTurnJournal(getMellonHome());
    const turn = getTurn(parsed.data.turnId);
    if (!turn) return rpcError(id, "Turn not found or expired.", "404");
    const fromSeq = Math.max(0, Math.floor(parsed.data.cursor ?? 0));
    send(ok(id, { turnId: turn.turnId, fromSeq }));
    subscribe(turn, fromSeq);
    return undefined;
  }

  if (method === "turn.detach") {
    const parsed = rpcTurnDetachParamsSchema.safeParse(params);
    if (!parsed.success) {
      return rpcError(id, "Invalid turn.detach params.", "invalid_params", parsed.error.issues);
    }
    detach(parsed.data.turnId);
    return ok(id, { ok: true });
  }

  if (method === "turn.cancel") {
    const parsed = abortRequestSchema.safeParse(params ?? {});
    if (!parsed.success) {
      return rpcError(id, "Invalid turn.cancel params.", "invalid_params", parsed.error.issues);
    }
    const cancelled = cancelAcpTurn(
      parsed.data.agentId || "agy",
      parsed.data.trackId?.trim() || "default",
      parsed.data.cwd,
    );
    return ok(id, { cancelled });
  }

  if (method === "permission.resolve") {
    const parsed = permissionResolveRequestSchema.safeParse(params);
    if (!parsed.success) {
      return rpcError(id, "Invalid permission.resolve params.", "invalid_params", parsed.error.issues);
    }
    const optionId =
      typeof parsed.data.optionId === "string" && parsed.data.optionId.trim()
        ? parsed.data.optionId.trim()
        : null;
    const resolved = resolveAcpPermissionRequest(parsed.data.requestId, optionId);
    if (!resolved) return rpcError(id, "Permission request expired or already handled.", "404");
    return ok(id, { ok: true });
  }

  return rpcError(id, `Unknown RPC method: ${method}`, "not_found");
}

function handleConnection(ws: WebSocket): void {
  const subscriptions = new Map<string, () => void>();
  let closed = false;

  const send: SendFn = (payload) => {
    if (closed || ws.readyState !== ws.OPEN) return;
    try {
      const serialized = JSON.stringify(payload);
      if (ws.bufferedAmount + Buffer.byteLength(serialized) > 8 * 1024 * 1024) {
        ws.terminate();
        return;
      }
      ws.send(serialized);
    } catch {
      // socket closing
    }
  };

  const detach = (turnId: string) => {
    const unsubscribe = subscriptions.get(turnId);
    if (unsubscribe) {
      subscriptions.delete(turnId);
      unsubscribe();
    }
  };

  const subscribe = (turn: LiveTurn, fromSeq: number) => {
    detach(turn.turnId);
    const subscription = subscribeTurn(turn.turnId, fromSeq, {
      onEvent: (entry) =>
        send({
          method: "turn.event",
          params: rpcTurnEventNotificationSchema.parse({
            turnId: turn.turnId,
            seq: entry.seq,
            event: entry.event,
            data: entry.data,
          }),
        }),
      onEnd: (status) => {
        subscriptions.delete(turn.turnId);
        send({
          method: "turn.end",
          params: rpcTurnEndNotificationSchema.parse({ turnId: turn.turnId, status }),
        });
      },
    });
    if (subscription.found) {
      subscriptions.set(turn.turnId, subscription.unsubscribe);
    }
  };

  ws.on("message", (raw) => {
    let envelope: unknown;
    try {
      envelope = JSON.parse(raw.toString());
    } catch {
      send(rpcError("?", "Invalid JSON RPC message.", "invalid_json"));
      return;
    }
    const parsed = rpcRequestEnvelopeSchema.safeParse(envelope);
    if (!parsed.success) {
      send(rpcError("?", "Invalid RPC request envelope.", "invalid_request", parsed.error.issues));
      return;
    }
    const { id, method, params, protocolVersion } = parsed.data;
    if (protocolVersion !== undefined && protocolVersion !== WORKSPACE_RPC_VERSION) {
      send(rpcError(id, "This client and server use different workspace RPC versions.", "unsupported_version", {
        supportedVersions: [WORKSPACE_RPC_VERSION],
      }));
      return;
    }
    void handleRpc({
      id,
      method,
      params,
      send,
      subscribe,
      detach,
    })
      .then((response) => {
        if (response !== undefined) send(response);
      })
      .catch((err) => {
        const code =
          err instanceof UnsupportedDbSchemaError
            ? "conflict"
            : err instanceof TurnStartError
              ? String(err.status)
              : "internal";
        send(
          rpcError(id, err instanceof Error ? err.message : "RPC request failed", code),
        );
      });
  });

  ws.on("close", () => {
    closed = true;
    for (const unsubscribe of subscriptions.values()) unsubscribe();
    subscriptions.clear();
  });

  ws.on("error", () => {
    closed = true;
    for (const unsubscribe of subscriptions.values()) unsubscribe();
    subscriptions.clear();
  });
}

/**
 * Registers the WebSocket upgrade handler used by the preload bridge in
 * `scripts/mellon-ws-bridge.cjs` (dev, Electron, and standalone server).
 */
export function installWsRpcServer(): void {
  const g = globalThis as Record<string, unknown>;
  if (g[GLOBAL_HANDLER_KEY]) return;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 });
  g[GLOBAL_WSS_KEY] = wss;

  const upgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (!isAllowedUpgrade(req)) {
      try {
        socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      } catch {
        // ignore
      }
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => handleConnection(ws));
  };

  g[GLOBAL_HANDLER_KEY] = upgradeHandler;
}
