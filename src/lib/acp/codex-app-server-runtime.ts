import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getLocalDatabase } from "../local-db";
import type { PersistentAcpRuntime } from "./acp-runtime";
import { configuredMcpServers } from "./mcp-config";
import { resolveCodexBinary } from "./binaries";
import { cancelPendingPermissionsForSession, waitForPermissionDecision } from "./permission-broker";
import { TEXT_ATTACHMENT_NAME_RE, type AcpSessionInfo, type JsonRpcResponse } from "./protocol";
import type { LiveAcpCallbacks } from "./provider-hooks";
import { configureStudyCodex, studyConfig, type AcpRuntimeLane } from "./study-lane";
import { AcpStdioTransport } from "./transport";
import {
  MELLON_STUDY_BASE_INSTRUCTIONS,
  prepareTutorTurn,
  withoutStudyBase,
  type SessionContext,
} from "./tutor-context";

type Prompt = Parameters<PersistentAcpRuntime["runPrompt"]>[0];
const modelSchema = z.object({
  model: z.string(),
  displayName: z.string(),
  isDefault: z.boolean().optional(),
  supportedReasoningEfforts: z.array(
    z.object({ reasoningEffort: z.string(), description: z.string().optional() }),
  ),
  defaultReasoningEffort: z.string(),
  serviceTiers: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
  additionalSpeedTiers: z.array(z.string()).optional(),
});
type Model = z.infer<typeof modelSchema>;
const modelsPage = z.object({ data: z.array(modelSchema), nextCursor: z.string().nullish() });
const threadResponse = z.object({
  thread: z.object({ id: z.string().min(1) }),
  sandbox: z.object({ type: z.string() }).passthrough().optional(),
  approvalPolicy: z.unknown().optional(),
});
const turnResponse = z.object({
  turn: z.object({
    id: z.string(),
    status: z.string().optional(),
    error: z.object({ message: z.string() }).nullish(),
  }),
});
const breakdown = z.object({
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  outputTokens: z.number(),
  reasoningOutputTokens: z.number(),
  totalTokens: z.number(),
});
const usageSchema = z.object({
  last: breakdown,
  total: breakdown.optional(),
  modelContextWindow: z.number().nullish(),
});
const itemSchema = z.object({
  id: z.string(),
  type: z.string(),
  command: z.string().optional(),
  tool: z.string().optional(),
  status: z.string().optional(),
});
type Thread = {
  id: string;
  context?: SessionContext;
  defaults: { sandboxPolicy?: unknown; approvalPolicy?: unknown };
};

function codeConfig() {
  const servers = configuredMcpServers({ agentCapabilities: { mcpCapabilities: { http: true } } });
  if (!servers.length) return;
  return {
    mcp_servers: Object.fromEntries(
      servers.map((server) => [
        server.name,
        {
          url: server.url,
          http_headers: Object.fromEntries(server.headers.map((h) => [h.name, h.value])),
        },
      ]),
    ),
  };
}

type Active = {
  usage?: z.infer<typeof breakdown>;
  lastTotal?: number;
  callbacks: LiveAcpCallbacks;
  turnId?: string;
  finish: (error?: string) => void;
};

function tierFor(options?: Prompt) {
  const tier = options?.serviceTier || options?.speed || process.env.MELLON_CODEX_SERVICE_TIER;
  return !tier || tier === "off" ? "default" : tier;
}

function turnInput(text: string, attachments: Prompt["attachments"] = []) {
  const block = (value: string) => ({ type: "text", text: value, text_elements: [] });
  return [
    block(text),
    ...attachments.map((a) => {
      if (a.mimeType.startsWith("image/"))
        return { type: "image", url: "data:" + a.mimeType + ";base64," + a.data };
      if (a.mimeType.startsWith("text/") || TEXT_ATTACHMENT_NAME_RE.test(a.name))
        return block("[Attachment: " + a.name + "]\n" + Buffer.from(a.data, "base64").toString("utf8"));
      throw new Error("Unsupported Codex attachment: " + a.name);
    }),
  ];
}

export class PersistentCodexAppServerRuntime {
  readonly agentId = "codex";
  private models: Model[] = [];
  private started?: Promise<AcpSessionInfo>;
  private useAdapter = false;
  private disposed = false;
  private lastUsed = Date.now();
  private threads = new Map<string, Thread>();
  private active = new Map<string, Active>();
  private tracks = new Set<string>();
  private cancelled = new Set<string>();
  private transport = new AcpStdioTransport({
    onNotification: (msg) => this.notify(msg),
    onServerRequest: (msg) => {
      void this.approve(msg);
    },
    onProcessClosed: (reason) => this.reset(reason),
    onWire: (dir, payload) => {
      const id = (payload as JsonRpcResponse).params?.threadId;
      if (typeof id === "string") {
        try {
          this.active.get(id)?.callbacks.onWire(dir, payload);
        } catch {
          /* Inspector is optional. */
        }
      }
    },
  });

  constructor(
    readonly cwd: string,
    readonly lane: AcpRuntimeLane,
    private readonly adapter: PersistentAcpRuntime,
  ) {}

  touch(now = Date.now()) {
    this.lastUsed = now;
  }
  getLastUsedAt() {
    return this.lastUsed;
  }
  childPid() {
    return this.useAdapter ? this.adapter.childPid() : this.transport.pid();
  }
  isIdle() {
    return (
      !this.tracks.size &&
      this.adapter.isIdle() &&
      (!this.started || this.models.length > 0 || this.useAdapter)
    );
  }
  canServeProbe() {
    return !!this.started || this.adapter.canServeProbe();
  }
  getWarmSessionInfo() {
    return this.useAdapter ? this.adapter.getWarmSessionInfo() : this.models.length ? this.info() : null;
  }
  dispose() {
    this.disposed = true;
    this.adapter.dispose();
    this.transport.dispose();
    this.reset("Codex runtime disposed");
  }
  private reset(reason: string) {
    this.started = undefined;
    this.models = [];
    this.threads.clear();
    for (const [id, turn] of this.active) {
      cancelPendingPermissionsForSession(id);
      turn.finish(reason);
    }
    this.active.clear();
  }

  private info(sessionId = "__probe__", options?: Prompt): AcpSessionInfo {
    const current =
      this.models.find((m) => m.model === options?.model) ??
      this.models.find((m) => m.isDefault) ??
      this.models[0];
    const speeds = new Map([["default", "Default"]]);
    for (const tier of current.additionalSpeedTiers ?? []) speeds.set(tier, tier);
    for (const tier of current.serviceTiers ?? []) speeds.set(tier.id, tier.name);
    return {
      sessionId,
      availableModes: [],
      configOptions: [
        {
          id: "model",
          name: "Model",
          type: "select",
          category: "model",
          currentValue: current.model,
          options: this.models.map((m) => ({ value: m.model, name: m.displayName })),
        },
        {
          id: "reasoning_effort",
          name: "Reasoning effort",
          type: "select",
          category: "effort",
          currentValue:
            options?.effort && options.effort !== "default"
              ? options.effort
              : current.defaultReasoningEffort,
          options: current.supportedReasoningEfforts.map((e) => ({
            value: e.reasoningEffort,
            name: e.reasoningEffort,
            description: e.description,
          })),
        },
        {
          id: "speed",
          name: "Speed",
          type: "select",
          currentValue: tierFor(options),
          options: Array.from(speeds, ([value, name]) => ({ value, name })),
        },
      ],
    };
  }

  probeSessionInfo() {
    this.touch();
    if (this.disposed) throw new Error("Codex runtime disposed");
    if (this.useAdapter) return this.adapter.probeSessionInfo();
    return (this.started ??= this.start());
  }

  private async start() {
    try {
      const binary = await resolveCodexBinary();
      if (!binary) throw new Error("No direct Codex binary");
      const env = { ...process.env };
      delete env.MELLON_ACP_MCP_BEARER_TOKEN;
      delete env.MELLON_SESSION_TOKEN;
      if (this.lane === "study") await configureStudyCodex(env, binary.bin, this.cwd);
      if (this.disposed) throw new Error("Codex runtime disposed");
      this.transport.start({ bin: binary.bin, args: ["app-server"], cwd: this.cwd, env });
      await this.transport.request(
        "initialize",
        {
          clientInfo: { name: "Mellon", title: "Mellon", version: "0.7.0" },
          capabilities: { experimentalApi: true },
        },
        5000,
      );
      this.transport.notify("initialized", {});
      const models: Model[] = [];
      let cursor: string | null | undefined;
      do {
        const page = modelsPage.parse(
          (await this.transport.request("model/list", { cursor }, 5000)).result,
        );
        models.push(...page.data);
        cursor = page.nextCursor;
      } while (cursor);
      if (!models.length) throw new Error("Empty Codex model list");
      this.models = models;
      return this.info();
    } catch {
      // Only retry the handshake. Replaying an accepted turn could repeat side effects.
      this.transport.dispose();
      if (this.disposed) throw new Error("Codex runtime disposed");
      this.useAdapter = true;
      return this.adapter.probeSessionInfo();
    }
  }

  private async thread(options: Prompt, policy?: string): Promise<Thread> {
    const { trackId, model } = options;
    const existing = this.threads.get(trackId);
    if (existing) return existing;
    const db = await getLocalDatabase();
    const key = "codexThread:" + JSON.stringify([this.lane, this.cwd, trackId]);
    const saved = db.get<{ value: string }>("SELECT value FROM app_state WHERE key = ?", [key]);
    const params = {
      cwd: this.cwd,
      model: model === "auto" ? undefined : model,
      serviceTier: tierFor(options),
      ...(this.lane === "study"
        ? {
            sandbox: "read-only",
            approvalPolicy: "never",
            config: studyConfig,
            baseInstructions: MELLON_STUDY_BASE_INSTRUCTIONS,
            developerInstructions: policy,
          }
        : { config: codeConfig() }),
    };
    const request = async (method: string, extra: Record<string, unknown> = {}) =>
      threadResponse.parse((await this.transport.request(method, { ...params, ...extra })).result);
    const result = saved
      ? await request("thread/resume", { threadId: saved.value, excludeTurns: true }).catch(() =>
          request("thread/start"),
        )
      : await request("thread/start");
    const id = result.thread.id;
    db.run(
      "INSERT INTO app_state (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
      [key, id, new Date().toISOString()],
    );
    const thread = {
      id,
      defaults: { sandboxPolicy: result.sandbox, approvalPolicy: result.approvalPolicy },
    };
    this.threads.set(trackId, thread);
    return thread;
  }

  async runPrompt(options: Prompt) {
    const { trackId, callbacks, model, effort, sessionMode } = options;
    if (this.tracks.has(trackId)) return callbacks.onError("A prompt is already running on this track.");
    this.tracks.add(trackId);
    let thread: Thread | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await this.probeSessionInfo();
      if (this.cancelled.has(trackId)) return callbacks.onDone();
      if (this.useAdapter) return await this.adapter.runPrompt(options);
      const study = this.lane === "study";
      const policy = study ? withoutStudyBase(options.systemContext) : options.systemContext;
      thread = await this.thread(options, policy);
      if (this.cancelled.has(trackId)) return callbacks.onDone();
      const prepared = prepareTutorTurn(
        options.prompt,
        study && !thread.context ? undefined : policy,
        options.tutorContext,
        thread.context,
      );
      callbacks.onSession?.(this.info(thread.id, options));
      let resolve!: (error?: string) => void;
      const promise = new Promise<string | undefined>((finish) => {
        resolve = finish;
      });
      const active: Active = { callbacks, finish: resolve };
      this.active.set(thread.id, active);
      const response = await this.transport.request("turn/start", {
        threadId: thread.id,
        environments: study ? [] : undefined,
        input: turnInput(prepared.text, options.attachments),
        model: model === "auto" ? undefined : model,
        effort: effort === "default" ? undefined : effort,
        serviceTier: tierFor(options),
        ...(!study && sessionMode === "plan" && !options.tutorContext?.notes
          ? { sandboxPolicy: { type: "readOnly", networkAccess: false }, approvalPolicy: "on-request" }
          : !study && sessionMode === "accept-edits"
            ? {
                sandboxPolicy: {
                  type: "workspaceWrite",
                  writableRoots: [this.cwd],
                  networkAccess: false,
                  excludeTmpdirEnvVar: true,
                  excludeSlashTmp: true,
                },
                approvalPolicy: "on-request",
              }
            : study
              ? {}
              : thread.defaults),
      });
      active.turnId = turnResponse.parse(response.result).turn.id;
      if (this.cancelled.has(trackId)) this.cancelTrack(trackId);
      timer = setTimeout(() => {
        this.cancelTrack(trackId);
        resolve("Codex turn timed out");
      }, 600_000);
      const error = await promise;
      if (error) throw new Error(error);
      thread.context = { ...prepared.snapshot, policy };
      callbacks.onDone();
    } catch (error) {
      callbacks.onError(error instanceof Error ? error.message : "Codex turn failed");
    } finally {
      clearTimeout(timer);
      if (thread) {
        this.active.delete(thread.id);
        cancelPendingPermissionsForSession(thread.id);
      }
      this.tracks.delete(trackId);
      this.cancelled.delete(trackId);
      this.touch();
    }
  }

  cancelTrack(trackId: string) {
    if (!this.tracks.has(trackId)) return false;
    this.cancelled.add(trackId);
    if (this.useAdapter) {
      this.adapter.cancelTrack(trackId);
      return true;
    }
    const threadId = this.threads.get(trackId)?.id;
    const active = threadId ? this.active.get(threadId) : undefined;
    if (threadId) cancelPendingPermissionsForSession(threadId);
    if (active?.turnId)
      void this.transport
        .request("turn/interrupt", { threadId, turnId: active.turnId })
        .catch(() => active.finish("Codex interrupt failed"));
    return true;
  }

  private notify({ method, params: p }: JsonRpcResponse) {
    if (!p || typeof p.threadId !== "string") return;
    const active = this.active.get(p.threadId);
    if (!active || (active.turnId && p.turnId && active.turnId !== p.turnId)) return;
    const cb = active.callbacks;
    switch (method) {
      case "item/agentMessage/delta":
        if (typeof p.delta === "string") cb.onTextDelta(p.delta);
        break;
      case "item/reasoning/summaryTextDelta":
      case "item/reasoning/textDelta":
        if (typeof p.delta === "string") cb.onThinking(p.delta);
        break;
      case "item/started":
      case "item/completed": {
        const item = itemSchema.safeParse(p.item).data;
        if (!item || ["userMessage", "agentMessage", "reasoning", "plan"].includes(item.type)) return;
        cb.onToolEvent({
          id: item.id,
          kind: item.type === "commandExecution" ? "terminal" : item.type,
          title: item.command ?? item.tool ?? item.type,
          status:
            method === "item/started"
              ? "running"
              : ["failed", "declined"].includes(item.status ?? "")
                ? "error"
                : "done",
        });
        break;
      }
      case "thread/tokenUsage/updated": {
        const usage = usageSchema.safeParse(p.tokenUsage).data;
        if (!usage) return;
        // A tool-using turn can make multiple model calls. Sum their distinct
        // last-call snapshots, keeping context occupancy at the latest call.
        if (usage.total && active.lastTotal === usage.total.totalTokens) return;
        active.lastTotal = usage.total?.totalTokens;
        const sum = (active.usage ??= {
          inputTokens: 0,
          cachedInputTokens: 0,
          outputTokens: 0,
          reasoningOutputTokens: 0,
          totalTokens: 0,
        });
        sum.inputTokens += usage.last.inputTokens;
        sum.cachedInputTokens += usage.last.cachedInputTokens;
        sum.outputTokens += usage.last.outputTokens;
        sum.reasoningOutputTokens += usage.last.reasoningOutputTokens;
        sum.totalTokens += usage.last.totalTokens;
        cb.onUsage?.({
          inputTokens: sum.inputTokens,
          cachedReadTokens: sum.cachedInputTokens,
          outputTokens: sum.outputTokens,
          reasoningTokens: sum.reasoningOutputTokens,
          totalTokens: sum.totalTokens,
          contextUsed: usage.last.totalTokens,
          contextLimit: usage.modelContextWindow ?? undefined,
          estimated: false,
        });
        break;
      }
      case "turn/completed": {
        const turn = turnResponse.safeParse(p).data?.turn;
        if (!turn) return active.finish("Malformed Codex turn completion");
        if (active.turnId && turn.id !== active.turnId) return;
        active.finish(
          turn.error?.message ?? (turn.status === "failed" ? "Codex turn failed" : undefined),
        );
      }
    }
  }

  private async approve({ id, method, params: p = {} }: JsonRpcResponse) {
    if (id === undefined) return;
    if (
      ![
        "item/commandExecution/requestApproval",
        "item/fileChange/requestApproval",
        "item/permissions/requestApproval",
      ].includes(method ?? "")
    ) {
      this.transport.sendResponse(id, { error: { code: -32601, message: "Unsupported Codex request" } });
      return;
    }
    const sid = String(p.threadId);
    const turn = this.active.get(sid);
    const cb = turn?.callbacks;
    const requestId = "perm-" + randomUUID();
    const accepted =
      this.lane === "code" &&
      cb?.onPermissionRequest &&
      (await waitForPermissionDecision(requestId, sid, () =>
        cb.onPermissionRequest?.({
          requestId,
          sessionId: sid,
          title: String(p.command ?? p.reason ?? "Codex permission request"),
          description: JSON.stringify(p.permissions ?? p.reason ?? p.grantRoot ?? ""),
          options: [
            { optionId: "accept", name: "Allow once", kind: "allow_once" },
            { optionId: "decline", name: "Decline", kind: "reject_once" },
          ],
        }),
      )) === "accept";
    if (this.active.get(sid) !== turn) return;
    this.transport.sendResponse(id, {
      result:
        method === "item/permissions/requestApproval"
          ? { permissions: accepted ? p.permissions : {}, scope: "turn" }
          : { decision: accepted ? "accept" : "decline" },
    });
  }
}
