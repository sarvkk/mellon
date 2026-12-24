import { parseSseFrames } from "./reconcile";
import {
  TransportRpcError,
  type ClientTransport,
  type TurnStreamFrame,
  type TurnStreamHandle,
} from "./types";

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
    // keep status message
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
        // ignore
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
        // ignore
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

    async loadWorkspace() {
      const res = await fetch("/api/workspace", { cache: "no-store" });
      if (!res.ok) throw await errorFromResponse(res);
      return (await res.json()) as Awaited<ReturnType<ClientTransport["loadWorkspace"]>>;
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

    flushWorkspaceBeacon(workspace) {
      if (typeof navigator === "undefined") return;
      try {
        const blob = new Blob([JSON.stringify({ workspace })], { type: "application/json" });
        navigator.sendBeacon("/api/workspace", blob);
      } catch {
        // best-effort flush
      }
    },

    async listTurns() {
      try {
        const res = await fetch("/api/acp/turns", { cache: "no-store" });
        if (!res.ok) return [];
        const data = (await res.json()) as { turns?: unknown[] };
        return Array.isArray(data.turns) ? (data.turns as Awaited<ReturnType<ClientTransport["listTurns"]>>) : [];
      } catch {
        return [];
      }
    },

    startTurn(params) {
      const turnId = params.turnId?.trim() || `turn-${Date.now()}`;
      return postTurn({ ...params, turnId }, turnId);
    },

    resumeTurn(turnId, cursor = 0) {
      return postTurn({ resumeTurnId: turnId, cursor }, turnId);
    },

    async cancelTurn(params) {
      try {
        const res = await fetch("/api/acp/abort", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        });
        if (!res.ok) return { cancelled: false };
        const data = (await res.json()) as { cancelled?: boolean };
        return { cancelled: Boolean(data.cancelled) };
      } catch {
        return { cancelled: false };
      }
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
          // ignore
        }
      }
      openControllers.clear();
    },
  };
}
