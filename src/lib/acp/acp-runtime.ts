import { configureStudyCodex, type AcpRuntimeLane } from "./study-lane";
import type { PersistentCodexAppServerRuntime } from "./codex-app-server-runtime";
import { withoutStudyBase, prepareTutorTurn, type TutorContext } from "./tutor-context";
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
  acpInstallHint,
  TEXT_ATTACHMENT_NAME_RE,
  type AcpAgentId,
  type AcpAttachment,
  type AcpConfigOption,
  type AcpSessionInfo,
  type AcpSessionMode,
  type JsonRpcResponse,
} from "./protocol";
import { AcpSessionManager, isModelConfigOption, type SessionRequest } from "./session-manager";
import { AcpStdioTransport } from "./transport";
import { parseAcpUsagePayload } from "./usage-parser";
import { parseAcpV2ToolEvent } from "./v2-events";
import type { AcpProviderHooks, LiveAcpCallbacks, LiveToolEvent } from "./provider-hooks";

export { AcpRpcError };
export { resolveAcpPermissionRequest } from "./permission-broker";
export type { AcpProviderHooks, LiveAcpCallbacks, LiveToolEvent };

function hasModelConfigOption(info: AcpSessionInfo | null | undefined): info is AcpSessionInfo {
  return Boolean(info?.configOptions.some(isModelConfigOption));
}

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
  private probePromise: Promise<AcpSessionInfo> | null = null;
  private probeModelWaiter: {
    resolve: () => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  private handshakeWireLog: Array<{ direction: "out" | "in"; payload: unknown }> = [];
  private activeTracks = new Set<string>();
  private wireListeners = new Set<(direction: "out" | "in", payload: unknown) => void>();
  private lastUsedAt = Date.now();

  constructor(agentId: AcpAgentId, cwd: string, hooks: AcpProviderHooks = {}, readonly lane: AcpRuntimeLane = "code") {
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

  isIdle(): boolean {
    return this.activeTracks.size === 0 && this.probePromise === null;
  }

  getLastUsedAt(): number {
    return this.lastUsedAt;
  }

  touch(now = Date.now()): void {
    this.lastUsedAt = now;
  }

  canServeProbe(): boolean {
    return this.probePromise !== null || (this.sessions.getLastKnownSessionInfo() !== null && this.transport.isAlive());
  }

  getWarmSessionInfo(): AcpSessionInfo | null {
    if ((this.probePromise && !this.sessions.hasNonProbeSessions()) || !this.transport.isAlive()) return null;
    const lastKnown = this.sessions.getLastKnownSessionInfo();
    // Provider normalization can synthesize defaults before live options arrive.
    if (!hasModelConfigOption(lastKnown)) return null;
    return this.normalizeInfo(lastKnown);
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
      if (this.probePromise && this.handshakeWireLog.length < 16) {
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
      const configOptions = update.configOptions as AcpConfigOption[];
      this.sessions.handleConfigOptionUpdate(sid, configOptions);
      if (configOptions.some(isModelConfigOption)) {
        this.clearProbeModelWaiter();
      }
      return;
    }

    if (kind === "current_mode_update" && typeof update.currentModeId === "string") {
      this.sessions.handleCurrentModeUpdate(sid, update.currentModeId);
      return;
    }

    const cb = this.sessions.resolveCallbacks(sid);
    if (!cb) return;

    if (kind === "usage_update") {
      const parsed = parseAcpUsagePayload(update, this.agentId);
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

  private clearProbeModelWaiter() {
    const waiter = this.probeModelWaiter;
    if (!waiter) return;
    this.probeModelWaiter = null;
    clearTimeout(waiter.timer);
    waiter.resolve();
  }

  private waitForProbeModelOption(timeoutMs = 350): Promise<void> {
    this.clearProbeModelWaiter();
    return new Promise<void>((resolve) => {
      const waiter = {
        resolve,
        timer: setTimeout(() => {
          if (this.probeModelWaiter === waiter) {
            this.clearProbeModelWaiter();
          }
        }, timeoutMs),
      };
      this.probeModelWaiter = waiter;
    });
  }

  private resetState() {
    const sessionIds = this.sessions.sessionIds();
    for (const sid of sessionIds) {
      cancelPendingPermissionsForSession(sid);
    }
    this.sessions.resetAll();
    this.initPromise = null;
    this.clearProbeModelWaiter();
    this.probePromise = null;
    this.handshakeWireLog = [];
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
          `${cfg.shortLabel} is not installed yet. Run \`${acpInstallHint(this.agentId, process.platform)}\` (or set ${cfg.envVar}) and click Recheck.`,
        );
      }

      if (this.transport.isAlive()) return;

      const agentEnvironment = { ...process.env, ...cfg.env, ...this.hooks.env };
      delete agentEnvironment.MELLON_ACP_MCP_BEARER_TOKEN;
      delete agentEnvironment.MELLON_SESSION_TOKEN;
      if (this.lane === "study" && this.agentId === "codex") {
        await configureStudyCodex(agentEnvironment, agentEnvironment.CODEX_PATH || "codex", this.cwd);
      }
      this.transport.start({
        bin: resolved.bin,
        args: [...(resolved.prefixArgs ?? []), ...cfg.args, ...(this.hooks.extraArgs ?? [])],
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
      this.mcpServers = this.lane === "study" ? [] : configuredMcpServers(initRes.result);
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

  private sessionKey(trackId: string) {
    // Keep existing persisted code sessions addressable across the upgrade.
    const parts = this.lane === "code" ? [this.agentId, this.cwd, trackId]
      : [this.agentId, this.lane, this.cwd, trackId];
    return "acpSession:" + JSON.stringify(parts);
  }

  private async ensureSession(trackId: string) {
    await this.ensureStarted();
    const existing = this.sessions.getSessionForTrack(trackId);
    if (existing) return existing;

    // Wait for an in-flight probe session/new so the first track adopts it cleanly.
    if (trackId !== "__probe__" && this.probePromise) {
      await this.probePromise.catch(() => {});
    }

    const mcpServers = this.mcpServers;
    const db = this.canLoadSession && trackId !== "__probe__" ? await getLocalDatabase() : null;
    const key = this.sessionKey(trackId);
    const saved = db?.get<{ value: string }>("SELECT value FROM app_state WHERE key = ?", [key]);
    if (saved) {
      const restored = await this.transport.request("session/load", {
        cwd: this.cwd,
        sessionId: saved.value,
        mcpServers,
      }).catch(() => null);
      if (restored && !restored.error) {
        this.handshakeWireLog = [];
        const result = (restored.result ?? {}) as Record<string, unknown>;
        return this.sessions.registerSession(trackId, { ...result, sessionId: saved.value });
      }
    }

    if (trackId !== "__probe__") {
      const adopted = this.sessions.adoptProbeSession(trackId);
      if (adopted) {
        db?.run(
          `INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          [key, adopted.sessionId, new Date().toISOString()],
        );
        return adopted;
      }
    }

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
  }

  async probeSessionInfo(): Promise<AcpSessionInfo> {
    this.touch();
    // Share the entire handshake, including the async configuration window.
    // A track may take ownership of this runtime while the probe is pending.
    if (this.probePromise) return this.probePromise;
    const warm = this.getWarmSessionInfo();
    if (warm) return warm;
    const pending = this.readProbeInfo();
    this.probePromise = pending;
    try {
      return await pending;
    } finally {
      if (this.probePromise === pending) this.probePromise = null;
    }
  }

  private async readProbeInfo(): Promise<AcpSessionInfo> {
    const lastKnown = this.transport.isAlive() && this.sessions.getLastKnownSessionInfo();
    const initial = lastKnown || (await this.ensureSession("__probe__")).info;
    // Some agents (e.g. Copilot CLI) send config_option_update after session/new.
    if (!hasModelConfigOption(initial) && !hasModelConfigOption(this.sessions.getLastKnownSessionInfo())) {
      try {
        await this.waitForProbeModelOption(350);
      } finally {
        this.clearProbeModelWaiter();
      }
    }
    return this.normalizeInfo(this.sessions.getLastKnownSessionInfo() ?? initial);
  }

  async runPrompt(options: {
    trackId: string;
    prompt: string;
    systemContext?: string;
    tutorContext?: TutorContext;
    sessionMode: AcpSessionMode;
    model?: string;
    effort?: string;
    speed?: string;
    serviceTier?: string;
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
    this.touch();
    this.activeTracks.add(trackId);
    const wireListener = (dir: "out" | "in", payload: unknown) => {
      const params = (payload as JsonRpcResponse)?.params;
      const sid = params?.sessionId ?? params?.session_id;
      if (!sid || sid === this.sessions.getSessionForTrack(trackId)?.sessionId) callbacks.onWire(dir, payload);
    };
    // Drain the prefix synchronously before subscribing to live responses.
    for (const frame of this.handshakeWireLog.splice(0)) {
      try {
        wireListener(frame.direction, frame.payload);
      } catch {
        // Inspector failures must not interrupt a turn.
      }
    }
    this.wireListeners.add(wireListener);

    const usedSessionIds = new Set<string>();
    try {
      const executeOnce = async () => {
        const entry = await this.ensureSession(trackId);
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

        await this.sessions.applyMode(trackId, sessionId, sessionMode, this.sendRequest, this.lane === "study" && this.agentId === "opencode");
        if (sessionMode === "accept-edits") {
          await this.sessions.applyAcceptEditsPermissions(sessionId, this.sendRequest);
        }
        await this.sessions.applyModel(sessionId, model, this.sendRequest, this.hooks.alwaysSetModel);
        await this.sessions.applyEffort(sessionId, effort, this.sendRequest);

        const tutorMode = entry.info.currentModeId === "tutor" ||
          entry.info.configOptions.some(c => (c.id === "mode" || c.category === "mode") && c.currentValue === "tutor");
        const native = this.lane === "study" &&
          (this.agentId === "codex" || (this.agentId === "opencode" && tutorMode));
        const prepared = prepareTutorTurn(prompt, native ? withoutStudyBase(systemContext) : systemContext, options.tutorContext, this.sessions.getContext(sessionId));
        const promptBlocks: unknown[] = [{ type: "text", text: prepared.text }];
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
            TEXT_ATTACHMENT_NAME_RE.test(attachment.name)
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
        this.sessions.markPrimed(sessionId, prepared.snapshot);
        if (promptRes.result && typeof promptRes.result === "object") {
          const parsed = parseAcpUsagePayload(promptRes.result as Record<string, unknown>, this.agentId);
          if (parsed) callbacks.onUsage?.(parsed);
        }
      };

      try {
        await executeOnce();
      } catch (err) {
        if (err instanceof AcpRpcError && this.hooks.shouldRestartAfterError?.(err)) {
          // Recover from lost session (e.g., Copilot CLI session lock timeout / session not found).
          this.sessions.resetTrack(trackId);
          if (this.activeTracks.size === 1) this.dispose();
          if (this.canLoadSession) {
            const db = await getLocalDatabase();
            const key = this.sessionKey(trackId);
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
      this.touch();
      this.wireListeners.delete(wireListener);
      if (process.env.MELLON_ACP_WARM_SPARE === "1" && this.isIdle() && this.transport.isAlive() &&
          !this.sessions.getSessionForTrack("__probe__")) {
        const spare = this.ensureSession("__probe__").then(entry => this.normalizeInfo(entry.info));
        this.probePromise = spare;
        void spare.catch(() => {}).finally(() => {
          if (this.probePromise === spare) this.probePromise = null;
        });
      }
    }
  }

  cancelTrack(trackId: string): boolean {
    const entry = this.sessions.getSessionForTrack(trackId);
    if (!this.activeTracks.has(trackId) || !entry || !this.transport.isAlive()) return false;
    cancelPendingPermissionsForSession(entry.sessionId);
    this.transport.notify("session/cancel", { sessionId: entry.sessionId });
    return true;
  }

  dispose(): void {
    const sessionIds = this.sessions.sessionIds();
    for (const sid of sessionIds) cancelPendingPermissionsForSession(sid);
    this.sessions.resetAll();
    this.initPromise = null;
    this.clearProbeModelWaiter();
    this.probePromise = null;
    this.handshakeWireLog = [];
    this.transport.dispose("ACP runtime disposed");
  }

  childPid(): number | null {
    return this.transport.pid();
  }
}

const GLOBAL_POOL_KEY = "__mellon_acp_pool_v1__";
const GLOBAL_SWEEP_KEY = "__mellon_acp_pool_sweep_v1__";
const DEFAULT_IDLE_TTL_MS = 20 * 60 * 1000;
const DEFAULT_POOL_MAX_SIZE = 6;
const SWEEP_INTERVAL_MS = 60 * 1000;

function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function evictIdleAcpRuntimes(
  now = Date.now(),
  opts?: { idleTtlMs?: number; maxSize?: number },
): number {
  const pool = getPool();
  const idleTtlMs =
    opts?.idleTtlMs ?? readPositiveIntEnv("MELLON_ACP_IDLE_TTL_MS", DEFAULT_IDLE_TTL_MS);
  const maxSize =
    opts?.maxSize ?? readPositiveIntEnv("MELLON_ACP_POOL_MAX", DEFAULT_POOL_MAX_SIZE);
  let evicted = 0;

  // 1. Evict any idle runtime whose last activity exceeded the idle TTL.
  for (const [key, runtime] of pool.entries()) {
    if (runtime.isIdle() && now - runtime.getLastUsedAt() >= idleTtlMs) {
      pool.delete(key);
      runtime.dispose();
      evicted += 1;
    }
  }

  // 2. If still above maxSize, evict oldest idle runtimes (LRU) without touching active turns.
  if (pool.size > maxSize) {
    const idleEntries = Array.from(pool.entries())
      .filter(([, runtime]) => runtime.isIdle())
      .toSorted((a, b) => a[1].getLastUsedAt() - b[1].getLastUsedAt());
    for (const [key, runtime] of idleEntries) {
      if (pool.size <= maxSize) break;
      pool.delete(key);
      runtime.dispose();
      evicted += 1;
    }
  }

  return evicted;
}

export type PooledRuntime = PersistentAcpRuntime | PersistentCodexAppServerRuntime;

function getPool(): Map<string, PooledRuntime> {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_POOL_KEY]) {
    const pool = new Map<string, PooledRuntime>();
    g[GLOBAL_POOL_KEY] = pool;
    const shutdown = () => {
      const timer = g[GLOBAL_SWEEP_KEY] as ReturnType<typeof setInterval> | undefined;
      if (timer) {
        clearInterval(timer);
        delete g[GLOBAL_SWEEP_KEY];
      }
      for (const runtime of pool.values()) runtime.dispose();
      pool.clear();
    };
    process.once("exit", shutdown);
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);

    const sweep = setInterval(() => {
      evictIdleAcpRuntimes();
    }, SWEEP_INTERVAL_MS);
    if (typeof sweep.unref === "function") sweep.unref();
    g[GLOBAL_SWEEP_KEY] = sweep;
  }
  return g[GLOBAL_POOL_KEY] as Map<string, PooledRuntime>;
}

export function getPersistentAcpRuntime(
  agentId: AcpAgentId,
  cwd: string,
  hooks: AcpProviderHooks = {},
  _trackId?: string,
  lane: AcpRuntimeLane = "code",
): PersistentAcpRuntime {
  return pooledRuntime(agentId, cwd, lane, () => new PersistentAcpRuntime(agentId, cwd, hooks, lane));
}

export function pooledRuntime<T extends PooledRuntime>(
  agentId: AcpAgentId, cwd: string, lane: AcpRuntimeLane, create: () => T,
): T {
  const pool = getPool();
  const key = JSON.stringify([agentId, lane, cwd]);
  const existing = pool.get(key);
  if (existing) {
    existing.touch();
    return existing as T;
  }
  evictIdleAcpRuntimes(Date.now(), {
    maxSize: Math.max(1, readPositiveIntEnv("MELLON_ACP_POOL_MAX", DEFAULT_POOL_MAX_SIZE) - 1),
  });
  const runtime = create();
  pool.set(key, runtime);
  return runtime;
}

export function listPersistentAcpRuntimes(): PooledRuntime[] {
  return Array.from(getPool().values());
}

export function clearPersistentAcpPoolForTests(): void {
  const pool = getPool();
  for (const runtime of pool.values()) runtime.dispose();
  pool.clear();
}
