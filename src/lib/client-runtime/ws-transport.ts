import type { StreamRequest } from "@/lib/wire";
import { WORKSPACE_RPC_VERSION } from "@/lib/wire-version";
import {
  TransportRpcError,
  type ClientTransport,
  type TurnStreamFrame,
  type TurnStreamHandle,
} from "./types";
import { flushWorkspaceBeacon as sendWorkspaceBeacon } from "./workspace-beacon";

class FrameQueue implements AsyncIterable<TurnStreamFrame> {
  private items: TurnStreamFrame[] = [];
  private waiters: Array<(result: IteratorResult<TurnStreamFrame>) => void> = [];
  private ended = false;

  get isEnded(): boolean {
    return this.ended;
  }

  push(item: TurnStreamFrame): void {
    if (this.ended) return;
    const waiter = this.waiters.shift();
    if (waiter) waiter({ value: item, done: false });
    else this.items.push(item);
  }

  end(): void {
    if (this.ended) return;
    this.ended = true;
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined as unknown as TurnStreamFrame, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<TurnStreamFrame> {
    return {
      next: (): Promise<IteratorResult<TurnStreamFrame>> => {
        if (this.items.length > 0) {
          return Promise.resolve({ value: this.items.shift()!, done: false });
        }
        if (this.ended) {
          return Promise.resolve({ value: undefined as unknown as TurnStreamFrame, done: true });
        }
        return new Promise((resolve) => this.waiters.push(resolve));
      },
      return: (): Promise<IteratorResult<TurnStreamFrame>> => {
        this.end();
        return Promise.resolve({ value: undefined as unknown as TurnStreamFrame, done: true });
      },
    };
  }
}

interface PendingRpc {
  resolve: (result: unknown) => void;
  reject: (err: TransportRpcError) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface StreamEntry {
  queue: FrameQueue;
  turnId: string;
}

const REQUEST_TIMEOUT_MS = 15_000;
const CONNECT_TIMEOUT_MS = 4_000;

function wsEndpoint(): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/api/ws`;
}

export function createWsTransport(): ClientTransport {
  let socket: WebSocket | null = null;
  let connecting: Promise<WebSocket> | null = null;
  let nextId = 1;
  const pending = new Map<string, PendingRpc>();
  const streams = new Map<string, StreamEntry>();

  const failAll = (message: string) => {
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(new TransportRpcError(message, { code: "ws_closed" }));
      pending.delete(id);
    }
    for (const entry of streams.values()) entry.queue.end();
    streams.clear();
  };

  const handleMessage = (raw: string) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if ("id" in msg && msg.id !== undefined && msg.id !== null) {
      const key = String(msg.id);
      const entry = pending.get(key);
      if (!entry) return;
      pending.delete(key);
      clearTimeout(entry.timer);
      if (msg.ok === true) {
        entry.resolve(msg.result);
      } else {
        const err = (msg.error ?? {}) as { message?: string; code?: string; details?: unknown };
        const statusNum = err.code && /^\d+$/.test(err.code) ? Number(err.code) : undefined;
        entry.reject(
          new TransportRpcError(err.message || "RPC request failed", {
            status: statusNum,
            code: err.code,
            details: err.details,
          }),
        );
      }
      return;
    }
    const method = typeof msg.method === "string" ? msg.method : "";
    const params = (msg.params ?? {}) as Record<string, unknown>;
    if (method === "turn.event") {
      const turnId = String(params.turnId || "");
      const entry = streams.get(turnId);
      if (!entry) return;
      entry.queue.push({
        seq: typeof params.seq === "number" ? params.seq : undefined,
        event: String(params.event || ""),
        data: params.data,
      });
      return;
    }
    if (method === "turn.end") {
      const turnId = String(params.turnId || "");
      const entry = streams.get(turnId);
      if (!entry) return;
      streams.delete(turnId);
      entry.queue.end();
    }
  };

  const ensureSocket = (): Promise<WebSocket> => {
    if (socket && socket.readyState === WebSocket.OPEN) return Promise.resolve(socket);
    if (connecting) return connecting;
    connecting = new Promise<WebSocket>((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsEndpoint());
      } catch (err) {
        connecting = null;
        reject(
          new TransportRpcError(err instanceof Error ? err.message : "WebSocket unavailable", {
            code: "ws_unavailable",
          }),
        );
        return;
      }
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        connecting = null;
        reject(new TransportRpcError("WebSocket connection timed out", { code: "ws_unavailable" }));
      }, CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        clearTimeout(timer);
        socket = ws;
        connecting = null;
        resolve(ws);
      };
      ws.onerror = () => {
        // onclose handles rejection; this prevents unhandled error events
      };
      ws.onclose = () => {
        clearTimeout(timer);
        if (socket === ws) socket = null;
        if (connecting) {
          connecting = null;
          reject(new TransportRpcError("WebSocket unavailable", { code: "ws_unavailable" }));
        }
        failAll("WebSocket connection closed");
      };
      ws.onmessage = (event) => {
        if (typeof event.data === "string") handleMessage(event.data);
      };
    });
    return connecting;
  };

  const request = async <T = unknown>(method: string, params?: unknown): Promise<T> => {
    const ws = await ensureSocket();
    const id = String(nextId++);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        reject(new TransportRpcError("RPC request timed out", { code: "ws_timeout" }));
      }, REQUEST_TIMEOUT_MS);
      pending.set(id, {
        resolve: (result) => resolve(result as T),
        reject,
        timer,
      });
      try {
        ws.send(JSON.stringify({ id, method, protocolVersion: WORKSPACE_RPC_VERSION, params }));
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(
          new TransportRpcError(err instanceof Error ? err.message : "WebSocket send failed", {
            code: "ws_closed",
          }),
        );
      }
    });
  };

  const streamVia = async (
    method: "turn.start" | "turn.resume",
    params: Record<string, unknown>,
    turnId: string,
  ): Promise<TurnStreamHandle> => {
    const entry: StreamEntry = { queue: new FrameQueue(), turnId };
    streams.set(turnId, entry);
    try {
      const result = await request<{ turnId?: string }>(method, params);
      const resolvedTurnId = typeof result?.turnId === "string" && result.turnId ? result.turnId : turnId;
      if (resolvedTurnId !== entry.turnId) {
        streams.delete(entry.turnId);
        entry.turnId = resolvedTurnId;
        streams.set(resolvedTurnId, entry);
      }
    } catch (err) {
      streams.delete(turnId);
      entry.queue.end();
      throw err;
    }
    let closed = false;
    return {
      turnId: entry.turnId,
      frames: entry.queue,
      close: () => {
        if (closed) return;
        closed = true;
        const wasEnded = entry.queue.isEnded;
        streams.delete(entry.turnId);
        entry.queue.end();
        if (!wasEnded) {
          void request("turn.detach", { turnId: entry.turnId }).catch(() => undefined);
        }
      },
    };
  };

  return {
    kind: "ws",

    async loadWorkspace(options) {
      return request<Awaited<ReturnType<ClientTransport["loadWorkspace"]>>>(
        "workspace.get",
        options?.lazyTurns ? { lazyTurns: true } : undefined,
      );
    },

    async loadTrackTurns(trackId) {
      const result = await request<{ turns?: unknown[] }>("workspace.trackTurns", { trackId });
      return Array.isArray(result?.turns)
        ? (result.turns as Awaited<ReturnType<NonNullable<ClientTransport["loadTrackTurns"]>>>)
        : [];
    },

    async saveWorkspace(workspace) {
      return request<{ savedAt?: string; revision?: string }>("workspace.save", { workspace });
    },

    flushWorkspaceBeacon(workspace) {
      if (socket && socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(
            JSON.stringify({
              id: `beacon-${Date.now()}`,
              method: "workspace.save",
              protocolVersion: WORKSPACE_RPC_VERSION,
              params: { workspace },
            }),
          );
          return;
        } catch {
        }
      }
      sendWorkspaceBeacon(workspace);
    },

    async listTurns() {
      const result = await request<{ turns?: unknown[] }>("turns.list", {});
      return Array.isArray(result?.turns)
        ? (result.turns as Awaited<ReturnType<ClientTransport["listTurns"]>>)
        : [];
    },

    startTurn(params: StreamRequest) {
      const turnId =
        params.turnId?.trim() || `turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      return streamVia("turn.start", { ...params, turnId }, turnId);
    },

    resumeTurn(turnId, cursor = 0) {
      return streamVia("turn.resume", { turnId, cursor }, turnId);
    },

    async cancelTurn(params) {
      return request<{ cancelled: boolean }>("turn.cancel", params);
    },

    async resolvePermission(requestId, optionId) {
      try {
        await request("permission.resolve", { requestId, optionId });
        return { ok: true };
      } catch (err) {
        if (err instanceof TransportRpcError && err.code && !/^\d+$/.test(err.code) && err.code.startsWith("ws_")) {
          throw err;
        }
        return { ok: false };
      }
    },

    dispose() {
      failAll("WebSocket transport disposed");
      if (socket) {
        try {
          socket.close();
        } catch {
          // ignore
        }
        socket = null;
      }
    },
  };
}
