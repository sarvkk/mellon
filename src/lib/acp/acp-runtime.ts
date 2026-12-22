import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { resolveAcpBinary } from "./binaries";
import {
  ACP_AGENTS,
  type AcpAgentId,
  type AcpAttachment,
  type AcpConfigOption,
  type AcpSessionInfo,
  type AcpSessionMode,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type UsageSnapshot,
} from "./protocol";

export interface LiveToolEvent {
  id: string;
  title: string;
  kind?: string;
  status: "running" | "done" | "error";
  detail?: string;
}

export interface LivePermissionOption {
  optionId: string;
  kind?: string;
  name: string;
}

export interface LivePermissionRequest {
  requestId: string;
  sessionId?: string;
  title: string;
  description?: string;
  toolKind?: string;
  options: LivePermissionOption[];
}

export interface LiveAcpCallbacks {
  onWire: (direction: "out" | "in", payload: unknown) => void;
  onThinking: (text: string) => void;
  onTextDelta: (chunk: string) => void;
  onToolEvent: (event: LiveToolEvent) => void;
  onPermissionRequest?: (request: LivePermissionRequest) => void;
  onSession?: (info: AcpSessionInfo) => void;
  onUsage?: (usage: Partial<UsageSnapshot>) => void;
  onDone: () => void;
  onError: (message: string) => void;
}

export interface AcpProviderHooks {
  /** Extra environment variables passed to the spawned ACP child process */
  env?: Record<string, string>;
  /** Extra _meta sent inside initialize.params.clientCapabilities */
  clientCapabilitiesMeta?: Record<string, unknown>;
  /** Always explicitly apply selected model on each turn (e.g. Copilot CLI) */
  alwaysSetModel?: boolean;
  /** Return true when a session/prompt error means the runtime lost its session and should restart */
  shouldRestartAfterError?: (err: AcpRpcError) => boolean;
  /** Optional provider-specific normalization for tool_call / tool_call_update */
  normalizeToolEvent?: (update: Record<string, unknown>, base: LiveToolEvent) => LiveToolEvent;
}

export class AcpRpcError extends Error {
  code?: number;
  method: string;
  data?: unknown;

  constructor(method: string, message: string, code?: number, data?: unknown) {
    super(message);
    this.name = "AcpRpcError";
    this.method = method;
    this.code = code;
    this.data = data;
  }
}

type PendingRequest = {
  resolve: (msg: JsonRpcResponse) => void;
  reject: (err: Error) => void;
  method: string;
};

interface TrackSessionEntry {
  sessionId: string;
  info: AcpSessionInfo;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function parseAcpUsagePayload(raw: Record<string, unknown>): Partial<UsageSnapshot> | null {
  const usage = (
    typeof raw.usage === "object" && raw.usage ? raw.usage : raw
  ) as Record<string, unknown>;
  const costObj =
    typeof raw.cost === "object" && raw.cost
      ? (raw.cost as Record<string, unknown>)
      : typeof usage.cost === "object" && usage.cost
        ? (usage.cost as Record<string, unknown>)
        : undefined;

  const inputTokens = num(usage.inputTokens) ?? num(usage.input_tokens) ?? num(usage.promptTokens);
  const outputTokens =
    num(usage.outputTokens) ?? num(usage.output_tokens) ?? num(usage.completionTokens);
  const reasoningTokens =
    num(usage.thoughtTokens) ?? num(usage.reasoningTokens) ?? num(usage.reasoning_tokens);
  const cachedReadTokens =
    num(usage.cachedReadTokens) ?? num(usage.cacheReadTokens) ?? num(usage.cached_read_tokens);
  const totalTokens = num(usage.totalTokens) ?? num(usage.total_tokens);
  const contextUsed = num(raw.used) ?? num(usage.used) ?? totalTokens;
  const contextLimit =
    num(raw.size) ?? num(usage.size) ?? num(raw.limit) ?? num(usage.contextWindow);
  const costUsd =
    num(costObj?.amount) ??
    num(raw.costUsd) ??
    (typeof raw.cost === "number" ? raw.cost : undefined) ??
    (typeof usage.cost === "number" ? usage.cost : undefined);
  const currency = typeof costObj?.currency === "string" ? costObj.currency : undefined;

  if (
    inputTokens === undefined &&
    outputTokens === undefined &&
    totalTokens === undefined &&
    contextUsed === undefined &&
    contextLimit === undefined &&
    costUsd === undefined
  ) {
    return null;
  }

  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
    ...(cachedReadTokens !== undefined ? { cachedReadTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(contextUsed !== undefined ? { contextUsed } : {}),
    ...(contextLimit !== undefined ? { contextLimit } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
    ...(currency ? { currency } : {}),
    estimated: false,
  };
}

function normalizeToolStatus(status: unknown): "running" | "done" | "error" {
  const s = String(status || "pending").toLowerCase();
  if (s === "completed" || s === "complete" || s === "done" || s === "success") return "done";
  if (s === "failed" || s === "error" || s === "cancelled") return "error";
  return "running";
}

function findModeId(
  sessionMode: AcpSessionMode,
  modes: { id: string; name: string }[],
): string | undefined {
  const pick = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const found = modes.find((m) => pattern.test(m.id) || pattern.test(m.name));
      if (found) return found.id;
    }
    return undefined;
  };
  if (sessionMode === "plan") return pick([/plan/i]);
  if (sessionMode === "accept-edits") {
    return (
      pick([/accept[-_ ]?edits/i, /#autopilot/i, /autopilot/i, /\bauto\b/i]) ??
      pick([/default/i, /#agent/i, /\bbuild\b/i])
    );
  }
  return pick([/\bdefault\b/i, /#agent/i, /\bbuild\b/i]);
}

function findModeConfigValue(
  sessionMode: AcpSessionMode,
  options: { value: string; name: string }[],
): string | undefined {
  const pick = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const found = options.find((o) => pattern.test(o.value) || pattern.test(o.name));
      if (found) return found.value;
    }
    return undefined;
  };
  if (sessionMode === "plan") return pick([/plan/i]);
  if (sessionMode === "accept-edits") {
    return (
      pick([/accept[-_ ]?edits/i, /#autopilot/i, /autopilot/i, /\bauto\b/i]) ??
      pick([/default/i, /#agent/i, /\bbuild\b/i])
    );
  }
  return pick([/\bdefault\b/i, /#agent/i, /\bbuild\b/i]);
}

/**
 * Persistent stdio ACP process manager for a single (agentId, cwd) pair.
 * Reuses the child process and keeps per-track sessionIds alive across turns.
 */
export class PersistentAcpRuntime {
  readonly agentId: AcpAgentId;
  readonly cwd: string;
  private readonly hooks: AcpProviderHooks;
  private child: ChildProcessWithoutNullStreams | null = null;
  private initPromise: Promise<void> | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private sessionsByTrack = new Map<string, TrackSessionEntry>();
  private trackBySessionId = new Map<string, string>();
  private primedSessionIds = new Set<string>();
  private activeCallbacks = new Map<string, LiveAcpCallbacks>();
  private activeTracks = new Set<string>();
  private lastKnownSessionInfo: AcpSessionInfo | null = null;
  private wireListeners = new Set<(direction: "out" | "in", payload: unknown) => void>();

  constructor(agentId: AcpAgentId, cwd: string, hooks: AcpProviderHooks = {}) {
    this.agentId = agentId;
    this.cwd = cwd;
    this.hooks = hooks;
  }

  private emitWire(direction: "out" | "in", payload: unknown) {
    for (const listener of this.wireListeners) {
      try {
        listener(direction, payload);
      } catch {
        // ignore
      }
    }
  }

  private isAlive(): boolean {
    return this.child !== null && this.child.exitCode === null && !this.child.killed;
  }

  private writeRaw(payload: unknown) {
    if (!this.isAlive() || !this.child) return;
    try {
      this.child.stdin.write(JSON.stringify(payload) + "\n");
    } catch {
      // process already gone
    }
  }

  private sendNotification(method: string, params?: Record<string, unknown>) {
    const msg = { jsonrpc: "2.0" as const, method, params };
    this.emitWire("out", msg);
    this.writeRaw(msg);
  }

  private sendRequest(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 30_000,
  ): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    const req: JsonRpcRequest = { jsonrpc: "2.0", id, method, params };
    this.emitWire("out", req);
    this.writeRaw(req);
    return new Promise<JsonRpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new AcpRpcError(method, `ACP request "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, {
        method,
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });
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

        const cb =
          (sid && this.activeCallbacks.get(sid)) ||
          (this.activeCallbacks.size === 1 ? Array.from(this.activeCallbacks.values())[0] : undefined);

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
        const resp = { jsonrpc: "2.0", id, result };
        this.emitWire("out", resp);
        this.writeRaw(resp);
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
        const resp = { jsonrpc: "2.0", id, result: { content: sliced } };
        this.emitWire("out", resp);
        this.writeRaw(resp);
        return;
      }
      const resp = {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Client method not supported: ${method}` },
      };
      this.emitWire("out", resp);
      this.writeRaw(resp);
    } catch (err) {
      const resp = {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32000,
          message: err instanceof Error ? err.message : "Client method failed",
        },
      };
      this.emitWire("out", resp);
      this.writeRaw(resp);
    }
  }

  private handleSessionUpdate(params: Record<string, unknown>) {
    const sid = String(params.sessionId || params.session_id || "");
    const update = (params.update ?? params) as Record<string, unknown>;
    const kind = String(update.sessionUpdate || update.type || update.kind || "");

    const trackId = this.trackBySessionId.get(sid);
    const cb =
      (sid && this.activeCallbacks.get(sid)) ||
      (this.activeCallbacks.size === 1 ? Array.from(this.activeCallbacks.values())[0] : undefined);

    if (kind === "config_option_update" && Array.isArray(update.configOptions)) {
      const configOptions = update.configOptions as AcpConfigOption[];
      if (trackId) {
        const entry = this.sessionsByTrack.get(trackId);
        if (entry) {
          entry.info = { ...entry.info, configOptions };
          this.lastKnownSessionInfo = entry.info;
          cb?.onSession?.(entry.info);
        }
      } else if (this.lastKnownSessionInfo) {
        this.lastKnownSessionInfo = { ...this.lastKnownSessionInfo, configOptions };
        cb?.onSession?.(this.lastKnownSessionInfo);
      }
      return;
    }

    if (kind === "current_mode_update" && typeof update.currentModeId === "string") {
      if (trackId) {
        const entry = this.sessionsByTrack.get(trackId);
        if (entry) {
          entry.info = { ...entry.info, currentModeId: update.currentModeId };
          this.lastKnownSessionInfo = entry.info;
          cb?.onSession?.(entry.info);
        }
      }
      return;
    }

    if (!cb) return;

    if (kind === "usage_update") {
      const parsed = parseAcpUsagePayload(update);
      if (parsed) cb.onUsage?.(parsed);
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
      const id = String(update.toolCallId || update.id || `tool-${this.nextId++}`);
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

  private resetState(reason: string) {
    for (const [, p] of this.pending) {
      p.reject(new AcpRpcError(p.method, reason));
    }
    this.pending.clear();
    for (const sid of this.trackBySessionId.keys()) {
      cancelPendingPermissionsForSession(sid);
    }
    this.sessionsByTrack.clear();
    this.trackBySessionId.clear();
    this.primedSessionIds.clear();
    this.lastKnownSessionInfo = null;
    this.initPromise = null;
    this.child = null;
  }

  async ensureStarted(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }

    const startPromise = (async () => {
      const cfg = ACP_AGENTS[this.agentId];
      const resolved = await resolveAcpBinary(this.agentId);
      if (!resolved.installed) {
        throw new Error(
          `${cfg.shortLabel} is not installed yet. Run \`${cfg.installHint}\` (or set ${cfg.envVar}) and click Recheck.`,
        );
      }

      if (this.isAlive()) return;

      const child = spawn(resolved.bin, cfg.args, {
        cwd: this.cwd,
        env: { ...process.env, ...(this.hooks.env ?? {}) },
        stdio: ["pipe", "pipe", "pipe"],
      });
      this.child = child;

      child.stderr.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf8").trim();
        if (text) this.emitWire("in", { stderr: text.slice(0, 4000) });
      });

      const rl = readline.createInterface({ input: child.stdout });
      rl.on("line", (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let msg: JsonRpcResponse;
        try {
          msg = JSON.parse(trimmed) as JsonRpcResponse;
        } catch {
          this.emitWire("in", { raw: trimmed.slice(0, 4000) });
          return;
        }

        this.emitWire("in", msg);

        if (msg.method && msg.id !== undefined) {
          void this.handleServerRequest(msg);
          return;
        }

        if (msg.id !== undefined && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(
              new AcpRpcError(
                entry.method,
                msg.error.message || `ACP ${entry.method} failed`,
                msg.error.code,
                msg.error.data,
              ),
            );
          } else {
            entry.resolve(msg);
          }
          return;
        }

        if (msg.method === "session/update" && msg.params) {
          this.handleSessionUpdate(msg.params as Record<string, unknown>);
        }
      });

      child.on("close", () => {
        if (this.child === child) {
          this.resetState(`ACP process for ${this.agentId} exited`);
        }
      });

      child.on("error", (err) => {
        if (this.child === child) {
          this.resetState(`Failed to spawn ${resolved.bin}: ${err.message}`);
        }
      });

      const clientCapabilities: Record<string, unknown> = {
        fs: { readTextFile: true, writeTextFile: false },
        terminal: false,
      };
      if (this.hooks.clientCapabilitiesMeta) {
        clientCapabilities._meta = this.hooks.clientCapabilitiesMeta;
      }
      const initRes = await this.sendRequest("initialize", {
        protocolVersion: 1,
        clientCapabilities,
        clientInfo: { name: "Mellon", version: "0.2.0" },
      });
      if (initRes.error) {
        throw new AcpRpcError("initialize", initRes.error.message || "ACP initialize failed");
      }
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

  private async ensureSession(trackId: string): Promise<TrackSessionEntry> {
    await this.ensureStarted();
    const existing = this.sessionsByTrack.get(trackId);
    if (existing) return existing;

    const sessionRes = await this.sendRequest("session/new", {
      cwd: this.cwd,
      mcpServers: [],
    });
    const result = (sessionRes.result || {}) as Record<string, unknown>;
    const sessionId = String(result.sessionId || result.session_id || `session-${Date.now()}`);
    const configOptions = (
      Array.isArray(result.configOptions) ? result.configOptions : []
    ) as AcpConfigOption[];
    const modesObj = result.modes as
      | { currentModeId?: string; availableModes?: { id: string; name: string; description?: string }[] }
      | undefined;
    const availableModes = modesObj?.availableModes || [];
    const currentModeId = modesObj?.currentModeId;
    const info: AcpSessionInfo = { sessionId, configOptions, currentModeId, availableModes };

    const entry: TrackSessionEntry = { sessionId, info };
    this.sessionsByTrack.set(trackId, entry);
    this.trackBySessionId.set(sessionId, trackId);
    this.lastKnownSessionInfo = info;
    return entry;
  }

  async probeSessionInfo(trackId = "__probe__"): Promise<AcpSessionInfo> {
    if (this.lastKnownSessionInfo && this.isAlive()) {
      return this.lastKnownSessionInfo;
    }
    const entry = await this.ensureSession(trackId);
    // Give async config_option_update notifications a brief beat to arrive (e.g. Copilot CLI).
    if (!entry.info.configOptions.some((c) => c.id === "model" || c.category === "model")) {
      await new Promise((r) => setTimeout(r, 350));
    }
    return this.sessionsByTrack.get(trackId)?.info ?? entry.info;
  }

  private async applyConfigOption(sessionId: string, configId: string, value: string): Promise<boolean> {
    try {
      await this.sendRequest("session/set_config_option", { sessionId, configId, value }, 15_000);
      return true;
    } catch {
      return false;
    }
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
        const entry = await this.ensureSession(trackId);
        const sessionId = entry.sessionId;
        usedSessionIds.add(sessionId);
        this.activeCallbacks.set(sessionId, callbacks);
        callbacks.onSession?.(entry.info);

        const { configOptions, availableModes, currentModeId } = entry.info;

        // Apply requested mode via session/set_mode or config option "mode".
        if (availableModes.length > 0) {
          const targetModeId = findModeId(sessionMode, availableModes);
          if (targetModeId && targetModeId !== currentModeId) {
            try {
              const modeRes = await this.sendRequest(
                "session/set_mode",
                { sessionId, modeId: targetModeId },
                15_000,
              );
              if (modeRes.error) throw new Error(modeRes.error.message);
              entry.info = { ...entry.info, currentModeId: targetModeId };
            } catch {
              const modeConfig = configOptions.find((c) => c.id === "mode" || c.category === "mode");
              const matchingVal = modeConfig?.options
                ? findModeConfigValue(sessionMode, modeConfig.options)
                : undefined;
              if (modeConfig && matchingVal) {
                await this.applyConfigOption(sessionId, modeConfig.id, matchingVal);
              }
            }
          }
        } else {
          const modeConfig = configOptions.find((c) => c.id === "mode" || c.category === "mode");
          const matchingVal = modeConfig?.options
            ? findModeConfigValue(sessionMode, modeConfig.options)
            : undefined;
          if (modeConfig && matchingVal && modeConfig.currentValue !== matchingVal) {
            await this.applyConfigOption(sessionId, modeConfig.id, matchingVal);
          }
        }

        if (sessionMode === "accept-edits") {
          const permissions = configOptions.find((c) => c.category === "permissions");
          const assisted = permissions?.options?.find((o) => /auto|allow/i.test(o.value));
          if (permissions && permissions.currentValue === "off" && assisted) {
            await this.applyConfigOption(sessionId, permissions.id, assisted.value);
          }
        }

        // Apply requested model via ACP config options or session/set_model.
        if (model && model !== "auto") {
          const modelConfig = configOptions.find((c) => c.id === "model" || c.category === "model");
          const needsApply =
            this.hooks.alwaysSetModel || !modelConfig || modelConfig.currentValue !== model;
          if (needsApply) {
            const ok = modelConfig
              ? await this.applyConfigOption(sessionId, modelConfig.id, model)
              : false;
            if (!ok) {
              try {
                await this.sendRequest("session/set_model", { sessionId, modelId: model }, 15_000);
              } catch {
                // Model switching is best-effort.
              }
            }
          }
        }

        // Apply requested reasoning effort via ACP config options (opencode, agy, etc.).
        if (effort && effort !== "default") {
          const effortConfig = configOptions.find(
            (c) => c.id === "effort" || c.category === "thought_level" || c.category === "effort",
          );
          if (effortConfig && effortConfig.currentValue !== effort) {
            await this.applyConfigOption(sessionId, effortConfig.id, effort);
          }
        }

        let effectivePrompt = prompt;
        if (systemContext?.trim() && !this.primedSessionIds.has(sessionId)) {
          this.primedSessionIds.add(sessionId);
          effectivePrompt = `[Mellon Learner Profile & Tutoring Instructions]\n${systemContext.trim()}\n\n[Learner Prompt]\n${prompt}`;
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
            /\.(txt|md|markdown|json|csv|yaml|yml|xml|html|css|js|jsx|ts|tsx|py|go|rs|java|c|cpp|h|sql)$/i.test(attachment.name)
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

        const promptRes = await this.sendRequest(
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
        this.activeCallbacks.delete(sid);
        cancelPendingPermissionsForSession(sid);
      }
      this.activeTracks.delete(trackId);
      this.wireListeners.delete(wireListener);
    }
  }

  cancelTrack(trackId: string): boolean {
    const entry = this.sessionsByTrack.get(trackId);
    if (!entry || !this.isAlive()) return false;
    cancelPendingPermissionsForSession(entry.sessionId);
    this.sendNotification("session/cancel", { sessionId: entry.sessionId });
    return true;
  }

  resetTrack(trackId: string): void {
    const entry = this.sessionsByTrack.get(trackId);
    if (entry) {
      this.trackBySessionId.delete(entry.sessionId);
      this.primedSessionIds.delete(entry.sessionId);
      this.sessionsByTrack.delete(trackId);
    }
  }

  dispose(): void {
    const child = this.child;
    this.resetState("ACP runtime disposed");
    if (child && child.exitCode === null && !child.killed) {
      try {
        child.stdin.end();
      } catch {
        // ignore
      }
      child.kill("SIGTERM");
    }
  }
}

const GLOBAL_POOL_KEY = "__mellon_acp_pool_v1__";
const GLOBAL_PERMISSIONS_KEY = "__mellon_acp_permissions_v1__";

interface PendingPermissionEntry {
  sessionId: string;
  resolve: (optionId: string | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

function getPendingPermissions(): Map<string, PendingPermissionEntry> {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_PERMISSIONS_KEY]) {
    g[GLOBAL_PERMISSIONS_KEY] = new Map<string, PendingPermissionEntry>();
  }
  return g[GLOBAL_PERMISSIONS_KEY] as Map<string, PendingPermissionEntry>;
}

function waitForPermissionDecision(
  requestId: string,
  sessionId: string,
  emit: () => void,
  timeoutMs = 120_000,
): Promise<string | null> {
  const map = getPendingPermissions();
  return new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => {
      if (!map.has(requestId)) return;
      map.delete(requestId);
      resolve(null);
    }, timeoutMs);
    map.set(requestId, {
      sessionId,
      timer,
      resolve: (optionId) => {
        clearTimeout(timer);
        resolve(optionId);
      },
    });
    emit();
  });
}

function cancelPendingPermissionsForSession(sessionId: string): void {
  const map = getPendingPermissions();
  for (const [reqId, entry] of map.entries()) {
    if (entry.sessionId === sessionId) {
      map.delete(reqId);
      entry.resolve(null);
    }
  }
}

export function resolveAcpPermissionRequest(requestId: string, optionId: string | null): boolean {
  const map = getPendingPermissions();
  const entry = map.get(requestId);
  if (!entry) return false;
  map.delete(requestId);
  entry.resolve(optionId);
  return true;
}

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
): PersistentAcpRuntime {
  const pool = getPool();
  const key = `${agentId}::${cwd}`;
  let runtime = pool.get(key);
  if (!runtime) {
    runtime = new PersistentAcpRuntime(agentId, cwd, hooks);
    pool.set(key, runtime);
  }
  return runtime;
}
