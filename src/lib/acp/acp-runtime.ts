import { getLocalDatabase } from "@/lib/local-db";
import { configuredMcpServers } from "./mcp-config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveAcpBinary } from "./binaries";
import { getAcpAgentConfig } from "./registry";
import { AcpRpcError } from "./errors";
import { cancelPendingPermissionsForSession, waitForPermissionDecision } from "./permission-broker";
import type { LivePermissionOption } from "./permission-broker";
import {
  type AcpAgentId,
  type AcpAttachment,
  type AcpConfigOption,
  type AcpSessionInfo,
  type AcpSessionMode,
  type JsonRpcResponse,
} from "./protocol";
import { AcpSessionManager, type SessionRequest } from "./session-manager";
import { AcpStdioTransport } from "./transport";
import { parseAcpUsagePayload } from "./usage-parser";
import { parseAcpV2ToolEvent } from "./v2-events";
import type { AcpProviderHooks, LiveAcpCallbacks, LiveToolEvent } from "./provider-hooks";

export { AcpRpcError };
export { resolveAcpPermissionRequest } from "./permission-broker";
export type { AcpProviderHooks, LiveAcpCallbacks, LiveToolEvent };

function normalizeToolStatus(status: unknown): "running" | "done" | "error" {
  const s = String(status || "pending").toLowerCase();
  if (s === "completed" || s === "complete" || s === "done" || s === "success") return "done";
  if (s === "failed" || s === "error" || s === "cancelled") return "error";
  return "running";
}

/**
 * Persistent stdio ACP runtime for a single (agentId, cwd) pair. Delegates
 * process framing to AcpStdioTransport, session state to AcpSessionManager,
 * permissions to the permission broker, and usage parsing to usage-parser.
 */
export class PersistentAcpRuntime {
  readonly agentId: AcpAgentId;
  readonly cwd: string;
  private readonly hooks: AcpProviderHooks;
  private readonly transport: AcpStdioTransport;
  private readonly sessions = new AcpSessionManager();
  private canLoadSession = false;
  private mcpServers: ReturnType<typeof configuredMcpServers> = [];
  private initPromise: Promise<void> | null = null;
  private probeSessionPromise: Promise<void> | null = null;
  private handshakeWireLog: Array<{ direction: "out" | "in"; payload: unknown }> = [];
  private activeTracks = new Set<string>();
  private wireListeners = new Set<(direction: "out" | "in", payload: unknown) => void>();

  constructor(agentId: AcpAgentId, cwd: string, hooks: AcpProviderHooks = {}) {
    this.agentId = agentId;
    this.cwd = cwd;
    this.hooks = hooks;
    this.transport = new AcpStdioTransport({
      onWire: (direction, payload) => this.emitWire(direction, payload),
      onNotification: (msg) => {
        if (msg.method === "session/update" && msg.params) {
          this.handleSessionUpdate(msg.params as Record<string, unknown>);
        }
      },
      onServerRequest: (msg) => {
        void this.handleServerRequest(msg);
      },
      onProcessClosed: () => {
        this.resetState();
      },
    });
  }

  canBeAdopted(): boolean {
    return this.activeTracks.size === 0 && !this.sessions.hasNonProbeSessions();
  }

  hasWarmSessionInfo(): boolean {
    return this.sessions.getLastKnownSessionInfo() !== null && this.transport.isAlive();
  }

  getWarmSessionInfo(): AcpSessionInfo | null {
    if (!this.transport.isAlive()) return null;
    const lastKnown = this.sessions.getLastKnownSessionInfo();
    return lastKnown ? this.normalizeInfo(lastKnown) : null;
  }

  private readonly sendRequest: SessionRequest = (method, params, timeoutMs) =>
    this.transport.request(method, params, timeoutMs);

  private normalizeInfo(info: AcpSessionInfo): AcpSessionInfo {
    return this.hooks.normalizeSessionInfo ? this.hooks.normalizeSessionInfo(info) : info;
  }

  private emitWire(direction: "out" | "in", payload: unknown) {
    const message = payload as { method?: string; params?: Record<string, unknown> } | null;
    const inspected = message?.method === "session/new" && message.params?.mcpServers
      ? { ...message, params: { ...message.params, mcpServers: "[omitted]" } }
      : payload;
    if (this.wireListeners.size === 0) {
      if (this.handshakeWireLog.length < 16) {
        this.handshakeWireLog.push({ direction, payload: inspected });
      }
      return;
    }
    for (const listener of this.wireListeners) {
      try {
        listener(direction, inspected);
      } catch {
        // ignore
      }
    }
  }

  private async handleServerRequest(msg: JsonRpcResponse) {
    const method = msg.method || "";
    const id = msg.id;
    if (id === undefined) return;
    const params = (msg.params || {}) as Record<string, unknown>;
    try {
      if (method === "session/request_permission") {
        const sid = String(params.sessionId || params.session_id || "");
        const rawOptions =
          (params.options as { optionId?: string; kind?: string; name?: string }[]) || [];
        const options: LivePermissionOption[] = rawOptions
          .filter((o): o is { optionId: string; kind?: string; name?: string } => Boolean(o?.optionId))
          .map((o) => ({
            optionId: o.optionId,
            kind: o.kind,
            name: o.name || o.kind || o.optionId,
          }));
        const toolCall = (params.toolCall ?? {}) as Record<string, unknown>;
        const title = String(toolCall.title || params.title || "Agent permission request");
        const toolKind = typeof toolCall.kind === "string" ? toolCall.kind : undefined;
        const description =
          typeof toolCall.rawInput === "object" && toolCall.rawInput
            ? JSON.stringify(toolCall.rawInput).slice(0, 280)
            : typeof params.description === "string"
              ? params.description
              : undefined;

        const cb = this.sessions.resolveCallbacks(sid);

        let chosenOptionId: string | null = null;
        if (cb?.onPermissionRequest && options.length > 0) {
          const requestId = `perm-${crypto.randomUUID()}`;
          chosenOptionId = await waitForPermissionDecision(requestId, sid, () => {
            cb.onPermissionRequest?.({
              requestId,
              sessionId: sid || undefined,
              title,
              description,
              toolKind,
              options,
            });
          });
        }

        const result = chosenOptionId
          ? { outcome: { outcome: "selected", optionId: chosenOptionId } }
          : { outcome: { outcome: "cancelled" } };
        this.transport.sendResponse(id, { result });
        return;
      }
      if (method === "fs/read_text_file") {
        const filePath = String(params.path || "");
        const realRoot = fs.realpathSync(path.resolve(this.cwd));
        const realTarget = fs.realpathSync(path.resolve(realRoot, filePath));
        if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
          throw new Error("Access denied: path must stay inside the active project directory.");
        }
        const content = await fs.promises.readFile(realTarget, "utf8");
        const lines = content.split("\n");
        const start = typeof params.line === "number" ? Math.max(0, params.line - 1) : 0;
        const limit = typeof params.limit === "number" ? params.limit : lines.length;
        const sliced = lines.slice(start, start + limit).join("\n");
        this.transport.sendResponse(id, { result: { content: sliced } });
        return;
      }
      this.transport.sendResponse(id, {
        error: { code: -32601, message: `Client method not supported: ${method}` },
      });
    } catch (err) {
      this.transport.sendResponse(id, {
        error: {
          code: -32000,
          message: err instanceof Error ? err.message : "Client method failed",
        },
      });
    }
  }

  private handleSessionUpdate(params: Record<string, unknown>) {
    const sid = String(params.sessionId || params.session_id || "");
    const update = (params.update ?? params) as Record<string, unknown>;
    const kind = String(update.sessionUpdate || update.type || update.kind || "");

    if (kind === "config_option_update" && Array.isArray(update.configOptions)) {
      this.sessions.handleConfigOptionUpdate(sid, update.configOptions as AcpConfigOption[]);
      return;
    }

    if (kind === "current_mode_update" && typeof update.currentModeId === "string") {
      this.sessions.handleCurrentModeUpdate(sid, update.currentModeId);
      return;
    }

    const cb = this.sessions.resolveCallbacks(sid);
    if (!cb) return;

    if (kind === "usage_update") {
      const parsed = parseAcpUsagePayload(update);
      if (parsed) cb.onUsage?.(parsed);
      return;
    }

    // ACP v2 lifecycle events (subagents, background shells, terminals).
    const v2Event = parseAcpV2ToolEvent(
      update,
      `v2-${crypto.randomUUID().slice(0, 8)}`,
    );
    if (v2Event) {
      const normalized = this.hooks.normalizeToolEvent
        ? this.hooks.normalizeToolEvent(update, v2Event)
        : v2Event;
      cb.onToolEvent(normalized);
      return;
    }

    const content = update.content as Record<string, unknown> | undefined;
    const text = String(content?.text ?? update.text ?? "");

    if (kind === "agent_thought_chunk" || kind === "thinking" || kind.includes("thought")) {
      if (text) cb.onThinking(text);
      return;
    }
    if (kind === "agent_message_chunk" || kind === "message_chunk" || kind === "agent_message") {
      if (text) cb.onTextDelta(text);
      return;
    }
    if (kind === "tool_call" || kind === "tool_call_update") {
      const id = String(update.toolCallId || update.id || `tool-${crypto.randomUUID().slice(0, 8)}`);
      const title = String(update.title || update.kind || update.toolCallId || "tool");
      const kindLabel = String(update.kind || "tool");
      const status = normalizeToolStatus(update.status);
      const detail =
        typeof update.rawInput === "object" && update.rawInput
          ? JSON.stringify(update.rawInput).slice(0, 160)
          : typeof update.content === "string"
            ? update.content.slice(0, 160)
            : undefined;
      let event: LiveToolEvent = { id, title, kind: kindLabel, status, detail };
      if (this.hooks.normalizeToolEvent) {
        event = this.hooks.normalizeToolEvent(update, event);
      }
      cb.onToolEvent(event);
    }
  }

  private resetState(reason?: string) {
    const sessionIds = this.sessions.sessionIds();
    for (const sid of sessionIds) {
      cancelPendingPermissionsForSession(sid);
    }
    this.sessions.resetAll();
    this.initPromise = null;
    this.probeSessionPromise = null;
    this.handshakeWireLog = [];
    if (reason) this.transport.rejectAllPending(reason);
  }

  async ensureStarted(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }

    const startPromise = (async () => {
      const cfg = getAcpAgentConfig(this.agentId);
      const resolved = await resolveAcpBinary(this.agentId);
      if (!resolved.installed) {
        throw new Error(
          `${cfg.shortLabel} is not installed yet. Run \`${cfg.installHint}\` (or set ${cfg.envVar}) and click Recheck.`,
        );
      }

      if (this.transport.isAlive()) return;

      const agentEnvironment = { ...process.env, ...this.hooks.env, ...cfg.env };
      delete agentEnvironment.MELLON_ACP_MCP_BEARER_TOKEN;
      delete agentEnvironment.MELLON_SESSION_TOKEN;
      this.transport.start({
        bin: resolved.bin,
        args: [...(resolved.prefixArgs ?? []), ...cfg.args],
        cwd: this.cwd,
        env: agentEnvironment,
      });

      const clientCapabilities: Record<string, unknown> = {
        fs: { readTextFile: true, writeTextFile: false },
        terminal: false,
      };
      if (this.hooks.clientCapabilitiesMeta) {
        clientCapabilities._meta = this.hooks.clientCapabilitiesMeta;
      }
      const initRes = await this.transport.request("initialize", {
        protocolVersion: 1,
        clientCapabilities,
        clientInfo: { name: "Mellon", version: "0.2.0" },
      });
      if (initRes.error) {
        throw new AcpRpcError("initialize", initRes.error.message || "ACP initialize failed");
      }
      this.mcpServers = configuredMcpServers(initRes.result);
      const capabilities = (initRes.result as { agentCapabilities?: { loadSession?: boolean } } | undefined)
        ?.agentCapabilities;
      this.canLoadSession = capabilities?.loadSession === true;
    })();

    this.initPromise = startPromise;

    try {
      await startPromise;
    } catch (err) {
      if (this.initPromise === startPromise) {
        this.dispose();
      }
      throw err;
    }
  }

  private async ensureSession(trackId: string, onWire?: (dir: "out" | "in", payload: unknown) => void) {
    await this.ensureStarted();
    const existing = this.sessions.getSessionForTrack(trackId);
    if (existing) return existing;

    // Wait for an in-flight probe session/new so the first track adopts it cleanly.
    if (trackId !== "__probe__" && this.probeSessionPromise) {
      await this.probeSessionPromise.catch(() => {});
    }

    const mcpServers = this.mcpServers;
    const db = this.canLoadSession && trackId !== "__probe__" ? await getLocalDatabase() : null;
    const key = `acpSession:${JSON.stringify([this.agentId, this.cwd, trackId])}`;
    const saved = db?.get<{ value: string }>("SELECT value FROM app_state WHERE key = ?", [key]);
    if (saved) {
      const restored = await this.transport.request("session/load", {
        cwd: this.cwd,
        sessionId: saved.value,
        mcpServers,
      });
      if (!restored.error) {
        this.handshakeWireLog = [];
        const result = (restored.result ?? {}) as Record<string, unknown>;
        return this.sessions.registerSession(trackId, { ...result, sessionId: saved.value });
      }
    }

    if (trackId !== "__probe__") {
      const adopted = this.sessions.adoptProbeSession(trackId);
      if (adopted) {
        if (onWire && this.handshakeWireLog.length > 0) {
          const buffered = this.handshakeWireLog.splice(0);
          for (const frame of buffered) {
            try {
              onWire(frame.direction, frame.payload);
            } catch {
              // ignore
            }
          }
        } else {
          this.handshakeWireLog = [];
        }
        db?.run(
          `INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          [key, adopted.sessionId, new Date().toISOString()],
        );
        return adopted;
      }
    }

    const createSession = async () => {
      const sessionRes = await this.transport.request("session/new", { cwd: this.cwd, mcpServers });
      if (sessionRes.error) {
        throw new AcpRpcError("session/new", sessionRes.error.message || "ACP session creation failed");
      }
      const result = (sessionRes.result ?? {}) as Record<string, unknown>;
      const sessionId = result.sessionId ?? result.session_id;
      if (typeof sessionId !== "string" || !sessionId) throw new Error("ACP agent returned no session ID.");
      db?.run(
        `INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, sessionId, new Date().toISOString()],
      );
      return this.sessions.registerSession(trackId, result);
    };

    if (trackId === "__probe__") {
      if (this.probeSessionPromise) {
        await this.probeSessionPromise;
        const created = this.sessions.getSessionForTrack("__probe__");
        if (created) return created;
      }
      let createdEntry!: Awaited<ReturnType<typeof createSession>>;
      const p = createSession().then((entry) => {
        createdEntry = entry;
      });
      this.probeSessionPromise = p;
      try {
        await p;
        return createdEntry;
      } finally {
        if (this.probeSessionPromise === p) this.probeSessionPromise = null;
      }
    }

    return createSession();
  }

  async probeSessionInfo(trackId = "__probe__"): Promise<AcpSessionInfo> {
    const lastKnown = this.sessions.getLastKnownSessionInfo();
    if (lastKnown && this.transport.isAlive()) {
      return this.normalizeInfo(lastKnown);
    }
    const entry = await this.ensureSession(trackId);
    // Give async config_option_update notifications a brief beat to arrive (e.g. Copilot CLI).
    if (!entry.info.configOptions.some((c) => c.id === "model" || c.category === "model")) {
      await new Promise((r) => setTimeout(r, 350));
    }
    const info =
      this.sessions.getSessionForTrack(trackId)?.info ??
      this.sessions.getLastKnownSessionInfo() ??
      entry.info;
    return this.normalizeInfo(info);
  }

  async runPrompt(options: {
    trackId: string;
    prompt: string;
    systemContext?: string;
    sessionMode: AcpSessionMode;
    model?: string;
    effort?: string;
    attachments?: AcpAttachment[];
    callbacks: LiveAcpCallbacks;
  }): Promise<void> {
    const {
      trackId,
      prompt,
      systemContext,
      sessionMode,
      model,
      effort,
      attachments = [],
      callbacks,
    } = options;
    if (this.activeTracks.has(trackId)) {
      callbacks.onError("A prompt is already running on this track. Wait for it to finish or stop it first.");
      return;
    }
    this.activeTracks.add(trackId);
    const wireListener = (dir: "out" | "in", payload: unknown) => callbacks.onWire(dir, payload);
    this.wireListeners.add(wireListener);

    const usedSessionIds = new Set<string>();
    try {
      const executeOnce = async () => {
        const entry = await this.ensureSession(trackId, wireListener);
        const sessionId = entry.sessionId;
        usedSessionIds.add(sessionId);
        const normalizedCallbacks: LiveAcpCallbacks = {
          ...callbacks,
          onSession: callbacks.onSession
            ? (info) => callbacks.onSession?.(this.normalizeInfo(info))
            : undefined,
        };
        this.sessions.setActiveCallbacks(sessionId, normalizedCallbacks);
        normalizedCallbacks.onSession?.(entry.info);

        await this.sessions.applyMode(trackId, sessionId, sessionMode, this.sendRequest);
        if (sessionMode === "accept-edits") {
          await this.sessions.applyAcceptEditsPermissions(sessionId, this.sendRequest);
        }
        await this.sessions.applyModel(sessionId, model, this.sendRequest, this.hooks.alwaysSetModel);
        await this.sessions.applyEffort(sessionId, effort, this.sendRequest);

        let effectivePrompt = prompt;
        const contextKey = systemContext?.trim();
        if (contextKey && !this.sessions.isPrimed(sessionId, contextKey)) {
          this.sessions.markPrimed(sessionId, contextKey);
          effectivePrompt = `[Mellon Learner Profile & Tutoring Instructions]\n${contextKey}\n\n[Learner Prompt]\n${prompt}`;
        }
        const promptBlocks: unknown[] = [{ type: "text", text: effectivePrompt }];
        for (const attachment of attachments) {
          if (attachment.mimeType.startsWith("image/")) {
            promptBlocks.push({
              type: "image",
              data: attachment.data,
              mimeType: attachment.mimeType,
              annotations: { audience: ["assistant"] },
            });
          } else if (
            attachment.mimeType.startsWith("text/") ||
            /\.(txt|md|markdown|json|csv|yaml|yml|xml|html|css|js|jsx|ts|tsx|py|go|rs|java|c|cpp|h|sql)$/i.test(
              attachment.name,
            )
          ) {
            const text = Buffer.from(attachment.data, "base64").toString("utf8");
            promptBlocks.push({
              type: "resource",
              resource: {
                uri: `attachment:///${encodeURIComponent(attachment.name)}`,
                mimeType: attachment.mimeType,
                text,
              },
            });
          } else {
            promptBlocks.push({
              type: "resource",
              resource: {
                uri: `attachment:///${encodeURIComponent(attachment.name)}`,
                mimeType: attachment.mimeType,
                blob: attachment.data,
              },
            });
          }
        }

        const promptRes = await this.transport.request(
          "session/prompt",
          { sessionId, prompt: promptBlocks },
          10 * 60_000,
        );
        if (promptRes.error) {
          throw new AcpRpcError(
            "session/prompt",
            promptRes.error.message || "ACP session/prompt failed",
            promptRes.error.code,
            promptRes.error.data,
          );
        }
        if (promptRes.result && typeof promptRes.result === "object") {
          const parsed = parseAcpUsagePayload(promptRes.result as Record<string, unknown>);
          if (parsed) callbacks.onUsage?.(parsed);
        }
      };

      try {
        await executeOnce();
      } catch (err) {
        if (err instanceof AcpRpcError && this.hooks.shouldRestartAfterError?.(err)) {
          // Recover from lost session (e.g., Copilot CLI session lock timeout / session not found).
          this.dispose();
          if (this.canLoadSession) {
            const db = await getLocalDatabase();
            const key = `acpSession:${JSON.stringify([this.agentId, this.cwd, trackId])}`;
            db.run("DELETE FROM app_state WHERE key = ?", [key]);
          }
          await executeOnce();
        } else {
          throw err;
        }
      }

      callbacks.onDone();
    } catch (err) {
      callbacks.onError(err instanceof Error ? err.message : "Live ACP bridge error");
    } finally {
      for (const sid of usedSessionIds) {
        this.sessions.removeActiveCallbacks(sid);
        cancelPendingPermissionsForSession(sid);
      }
      this.activeTracks.delete(trackId);
      this.wireListeners.delete(wireListener);
    }
  }

  cancelTrack(trackId: string): boolean {
    const entry = this.sessions.getSessionForTrack(trackId);
    if (!entry || !this.transport.isAlive()) return false;
    cancelPendingPermissionsForSession(entry.sessionId);
    this.transport.notify("session/cancel", { sessionId: entry.sessionId });
    return true;
  }

  resetTrack(trackId: string): void {
    this.sessions.resetTrack(trackId);
  }

  dispose(): void {
    const sessionIds = this.sessions.sessionIds();
    for (const sid of sessionIds) cancelPendingPermissionsForSession(sid);
    this.sessions.resetAll();
    this.initPromise = null;
    this.probeSessionPromise = null;
    this.handshakeWireLog = [];
    this.transport.dispose("ACP runtime disposed");
  }

  /** Live child process pid, or null when the runtime is not running. */
  childPid(): number | null {
    return this.transport.pid();
  }
}

const GLOBAL_POOL_KEY = "__mellon_acp_pool_v1__";

function getPool(): Map<string, PersistentAcpRuntime> {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_POOL_KEY]) {
    const pool = new Map<string, PersistentAcpRuntime>();
    g[GLOBAL_POOL_KEY] = pool;
    const shutdown = () => {
      for (const runtime of pool.values()) runtime.dispose();
      pool.clear();
    };
    process.once("exit", shutdown);
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  }
  return g[GLOBAL_POOL_KEY] as Map<string, PersistentAcpRuntime>;
}

export function getPersistentAcpRuntime(
  agentId: AcpAgentId,
  cwd: string,
  hooks: AcpProviderHooks = {},
  trackId?: string,
): PersistentAcpRuntime {
  const pool = getPool();
  const key = JSON.stringify([agentId, cwd, trackId]);
  let runtime = pool.get(key);
  if (!runtime && trackId !== undefined) {
    // Adopt an already-warmed, idle probe runtime for the first real track so
    // the first prompt skips a second process spawn + initialize + session/new.
    const probeKey = JSON.stringify([agentId, cwd, undefined]);
    const probeRuntime = pool.get(probeKey);
    if (probeRuntime && probeRuntime.canBeAdopted()) {
      pool.delete(probeKey);
      pool.set(key, probeRuntime);
      return probeRuntime;
    }
  }
  if (!runtime && trackId === undefined) {
    // When re-probing models after a track already adopted the probe runtime,
    // reuse any live runtime for (agentId, cwd) that already cached session info.
    for (const existing of pool.values()) {
      if (existing.agentId === agentId && existing.cwd === cwd && existing.hasWarmSessionInfo()) {
        return existing;
      }
    }
  }
  if (!runtime) {
    runtime = new PersistentAcpRuntime(agentId, cwd, hooks);
    pool.set(key, runtime);
  }
  return runtime;
}

/** Snapshot of every warm runtime in the process pool (for resource inspection). */
export function listPersistentAcpRuntimes(): PersistentAcpRuntime[] {
  return Array.from(getPool().values());
}
