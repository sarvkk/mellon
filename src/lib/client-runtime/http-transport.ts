import { parseSseFrames } from "./reconcile";
import {
  TransportRpcError,
  type ClientTransport,
  type TurnStreamFrame,
  type TurnStreamHandle,
} from "./types";
import { flushWorkspaceBeacon } from "./workspace-beacon";

async function errorFromResponse(res: Response): Promise<TransportRpcError> {
  let message = `HTTP ${res.status} ${res.statusText}`;
  try {
    const text = await res.text();
    if (text) {
      try {
        const parsed = JSON.parse(text) as { error?: string; message?: string };
        message = parsed.error || parsed.message || text.slice(0, 300);
      } catch {
        message = text.slice(0, 300);
      }
    }
  } catch {
  }
  return new TransportRpcError(message, { status: res.status });
}

function createSseHandle(
  res: Response,
  turnId: string,
  controller: AbortController,
): TurnStreamHandle {
  async function* frames(): AsyncGenerator<TurnStreamFrame> {
    if (!res.body) throw new Error("No response stream returned");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const parsed = parseSseFrames(decoder.decode(value, { stream: true }), buffer);
        buffer = parsed.rest;
        for (const frame of parsed.frames) yield frame;
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
      }
    }
  }
  return {
    turnId,
    frames: frames(),
    close: () => {
      try {
        controller.abort();
      } catch {
      }
    },
  };
}

export function createHttpTransport(): ClientTransport {
  const openControllers = new Set<AbortController>();

  const postTurn = async (
    body: Record<string, unknown>,
    fallbackTurnId: string,
  ): Promise<TurnStreamHandle> => {
    const controller = new AbortController();
    openControllers.add(controller);
    let res: Response;
    try {
      res = await fetch("/api/acp/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(body),
      });
    } catch (err) {
      openControllers.delete(controller);
      throw err;
    }
    if (!res.ok) {
      openControllers.delete(controller);
      throw await errorFromResponse(res);
    }
    const turnId = res.headers.get("X-Mellon-Turn-Id") || fallbackTurnId;
    const handle = createSseHandle(res, turnId, controller);
    const close = handle.close;
    handle.close = () => {
      openControllers.delete(controller);
      close();
    };
    return handle;
  };

  return {
    kind: "http",

    async loadWorkspace(options) {
      const url = options?.lazyTurns ? "/api/workspace?mode=light" : "/api/workspace";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw await errorFromResponse(res);
      return (await res.json()) as Awaited<ReturnType<ClientTransport["loadWorkspace"]>>;
    },

    async loadTrackTurns(trackId) {
      const res = await fetch(`/api/workspace/tracks/${encodeURIComponent(trackId)}`, {
        cache: "no-store",
      });
      if (!res.ok) throw await errorFromResponse(res);
      const data = (await res.json()) as { turns?: unknown[] };
      return Array.isArray(data.turns)
        ? (data.turns as Awaited<ReturnType<NonNullable<ClientTransport["loadTrackTurns"]>>>)
        : [];
    },

    async saveWorkspace(workspace) {
      const res = await fetch("/api/workspace", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace }),
      });
      if (!res.ok) throw await errorFromResponse(res);
      return (await res.json()) as { savedAt?: string; revision?: string };
    },

    flushWorkspaceBeacon,

    async listTurns() {
      const res = await fetch("/api/acp/turns", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`Failed to list turns (HTTP ${res.status})`);
      }
      const data = (await res.json()) as { turns?: unknown[] };
      return Array.isArray(data.turns) ? (data.turns as Awaited<ReturnType<ClientTransport["listTurns"]>>) : [];
    },

    startTurn(params) {
      const turnId = params.turnId?.trim() || `turn-${Date.now()}`;
      return postTurn({ ...params, turnId }, turnId);
    },

    resumeTurn(turnId, cursor = 0) {
      return postTurn({ resumeTurnId: turnId, cursor }, turnId);
    },

    async cancelTurn(params) {
      const res = await fetch("/api/acp/abort", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      if (!res.ok) {
        throw new Error(`Failed to cancel turn (HTTP ${res.status})`);
      }
      const data = (await res.json()) as { cancelled?: boolean };
      return { cancelled: Boolean(data.cancelled) };
    },

    async resolvePermission(requestId, optionId) {
      try {
        const res = await fetch("/api/acp/permission", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId, optionId }),
        });
        return { ok: res.ok };
      } catch {
        return { ok: false };
      }
    },

    dispose() {
      for (const controller of openControllers) {
        try {
          controller.abort();
        } catch {
        }
      }
      openControllers.clear();
    },
  };
}
