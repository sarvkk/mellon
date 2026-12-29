import { prepareTutorTurn, type TutorContext, type SessionContext } from "./tutor-context";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  AgentModeOption,
  ModelSelection,
  Run,
  SDKAgent,
  SDKImage,
  SDKMessage,
  SDKModel,
  ToolApprovalDecision,
  ToolApprovalRequest,
} from "@cursor/sdk";
import {
  cancelPendingPermissionsForSession,
  waitForPermissionDecision,
  type LivePermissionRequest,
} from "./permission-broker";
import {
  DEFAULT_EFFORT_OPTIONS,
  DEFAULT_MODELS_BY_AGENT,
  type AcpAttachment,
  type AcpConfigOptionValue,
  type AcpSessionInfo,
  type AcpSessionMode,
} from "./protocol";
import type { LiveAcpCallbacks } from "./provider-hooks";

let cursorSdkPromise: Promise<typeof import("@cursor/sdk")> | null = null;
const GROK_SESSION_PROBE_TTL_MS = 30_000;
let grokSessionProbeCache: {
  key: string;
  at: number;
  value: AcpSessionInfo;
} | null = null;
let grokSessionProbeInFlight: {
  key: string;
  promise: Promise<AcpSessionInfo>;
} | null = null;
let grokProbeGeneration = 0;

function loadCursorSdk(): Promise<typeof import("@cursor/sdk")> {
  if (!cursorSdkPromise) {
    cursorSdkPromise = import("@cursor/sdk").catch((err) => {
      cursorSdkPromise = null;
      throw err;
    });
  }
  return cursorSdkPromise;
}

/**
 * Non-secret revision for Grok auth/model state: env key presence booleans plus
 * file stat metadata only (never key values or auth file contents).
 */
export function grokProbeRevision(env: NodeJS.ProcessEnv = process.env): string {
  const homeDir = env.HOME || env.USERPROFILE || os.homedir();
  const authPath = path.join(homeDir, ".cursor", "sdk", "auth.json");
  let authStamp = "missing";
  try {
    const stat = fs.statSync(authPath);
    authStamp = `${stat.mtimeMs}:${stat.size}`;
  } catch {
    // Not signed in through the SDK auth file.
  }
  const keyFile = env.CURSOR_API_KEY_FILE?.trim();
  let keyFileStamp = "";
  if (keyFile) {
    try {
      const stat = fs.statSync(keyFile);
      keyFileStamp = `${stat.mtimeMs}:${stat.size}`;
    } catch {
      keyFileStamp = "missing";
    }
  }
  const envMask = [
    env.GROK_BUILD_API_KEY?.trim(),
    env.CURSOR_API_KEY?.trim(),
    keyFile,
    env.CURSOR_SERVICE_ACCOUNT_KEY?.trim(),
  ]
    .map((value) => (value ? "1" : "0"))
    .join("");
  return `${envMask}:${authStamp}:${keyFileStamp}`;
}

export function clearGrokProbeCache(): void {
  grokProbeGeneration += 1;
  grokSessionProbeCache = null;
  grokSessionProbeInFlight = null;
}

interface GrokSessionEntry {
  agent: SDKAgent;
  cwd: string;
  context?: SessionContext;
  activeRun?: Run;
}

const GLOBAL_GROK_SESSIONS_KEY = "__mellon_grok_sdk_sessions_v1__";

function getGrokSessions(): Map<string, GrokSessionEntry> {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_GROK_SESSIONS_KEY]) {
    g[GLOBAL_GROK_SESSIONS_KEY] = new Map<string, GrokSessionEntry>();
  }
  return g[GLOBAL_GROK_SESSIONS_KEY] as Map<string, GrokSessionEntry>;
}

function sessionKey(cwd: string, trackId: string): string {
  return `${cwd}::${trackId}`;
}

export function hasGrokSdkEnvKey(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    env.GROK_BUILD_API_KEY?.trim() ||
      env.CURSOR_API_KEY?.trim() ||
      env.CURSOR_API_KEY_FILE?.trim() ||
      env.CURSOR_SERVICE_ACCOUNT_KEY?.trim(),
  );
}

export async function probeGrokSdkBinaryStatus(): Promise<{
  bin: string;
  path: string;
  version: string;
  installed: boolean;
}> {
  if (hasGrokSdkEnvKey()) {
    return {
      bin: "@cursor/sdk",
      path: "@cursor/sdk",
      version: "sdk (api key)",
      installed: true,
    };
  }
  const authPath = path.join(os.homedir(), ".cursor", "sdk", "auth.json");
  if (fs.existsSync(authPath)) {
    try {
      const { Cursor } = await loadCursorSdk();
      const auth = await Cursor.auth.status();
      if (auth.status === "logged-in") {
        return {
          bin: "@cursor/sdk",
          path: "@cursor/sdk",
          version: auth.email ? `sdk (${auth.email})` : "sdk (signed in)",
          installed: true,
        };
      }
    } catch {
      // fall through to sign-in hint
    }
  }
  return {
    bin: "@cursor/sdk",
    path: "@cursor/sdk",
    version: "sdk (sign in)",
    installed: true,
  };
}

export function normalizeGrokSdkToolKind(name: string): string | undefined {
  const lower = name.trim().toLowerCase();
  if (lower === "shell" || lower === "bash" || lower === "exec" || lower === "command") {
    return "terminal";
  }
  if (
    lower === "read" ||
    lower === "grep" ||
    lower === "glob" ||
    lower === "ls" ||
    lower === "semsearch" ||
    lower === "websearch" ||
    lower === "webfetch" ||
    lower === "readlints"
  ) {
    return "search";
  }
  if (lower === "mcp") return "mcp";
  return undefined;
}

export function mapGrokSdkModelsToSessionInfo(models: readonly SDKModel[]): AcpSessionInfo {
  const mapped: AcpConfigOptionValue[] =
    models.length > 0
      ? models.map((m) => ({
          value: m.id,
          name: m.displayName || m.id,
          description: m.description,
        }))
      : DEFAULT_MODELS_BY_AGENT.grok;

  return {
    sessionId: "grok-sdk",
    configOptions: [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: mapped[0]?.value,
        options: mapped,
      },
      {
        id: "reasoning_effort",
        name: "Reasoning effort",
        category: "thought_level",
        type: "select",
        currentValue: "default",
        options: DEFAULT_EFFORT_OPTIONS,
      },
    ],
    currentModeId: "default",
    availableModes: [
      { id: "default", name: "Agent", description: "Full Grok Build agent mode" },
      { id: "plan", name: "Plan", description: "Read-only planning mode" },
      { id: "accept-edits", name: "Accept Edits", description: "Auto-approve edits and commands" },
    ],
  };
}

export async function probeGrokSdkSessionInfo(
  options: { refresh?: boolean } = {},
): Promise<AcpSessionInfo> {
  const key = grokProbeRevision();
  if (
    !options.refresh &&
    grokSessionProbeCache?.key === key &&
    Date.now() - grokSessionProbeCache.at < GROK_SESSION_PROBE_TTL_MS
  ) {
    return grokSessionProbeCache.value;
  }
  if (!options.refresh && grokSessionProbeInFlight?.key === key) {
    return grokSessionProbeInFlight.promise;
  }
  const generation = grokProbeGeneration;
  const promise = (async () => {
    const { Cursor } = await loadCursorSdk();
    const models = await Cursor.models.list();
    const info = mapGrokSdkModelsToSessionInfo(models);
    if (generation === grokProbeGeneration) {
      grokSessionProbeCache = { key, at: Date.now(), value: info };
    }
    return info;
  })().finally(() => {
    if (grokSessionProbeInFlight?.promise === promise) {
      grokSessionProbeInFlight = null;
    }
  });
  grokSessionProbeInFlight = { key, promise };
  return promise;
}

export function formatToolApprovalRequest(
  requestId: string,
  sessionId: string,
  request: ToolApprovalRequest,
): LivePermissionRequest {
  let title = "Grok Build permission request";
  let description = "reason" in request ? request.reason : undefined;
  let toolKind: string | undefined;

  switch (request.kind) {
    case "shell":
      title = `Run shell command: ${request.command.slice(0, 80)}`;
      description = request.reason || `cwd: ${request.workingDirectory}`;
      toolKind = "terminal";
      break;
    case "write":
      title = `${request.isNewFile ? "Create" : "Edit"} ${request.path}`;
      description = request.reason || request.diff.slice(0, 280);
      toolKind = "edit";
      break;
    case "delete":
      title = `Delete ${request.path}`;
      toolKind = "delete";
      break;
    case "read":
      title = `Read outside workspace: ${request.path}`;
      description = request.reason;
      toolKind = "search";
      break;
    case "mcp":
      title = `MCP tool: ${request.serverName} · ${request.toolName}`;
      description = request.reason || JSON.stringify(request.args).slice(0, 280);
      toolKind = "mcp";
      break;
  }

  return {
    requestId,
    sessionId,
    title,
    description,
    toolKind,
    options: [
      { optionId: "approve", kind: "allow_once", name: "Allow" },
      { optionId: "reject", kind: "reject_once", name: "Reject" },
    ],
  };
}

function buildUserMessage(
  prompt: string,
  attachments: AcpAttachment[] | undefined,
): { text: string; images?: SDKImage[] } {
  const parts = [prompt];
  const images: SDKImage[] = [];
  if (attachments?.length) {
    for (const att of attachments) {
      if (att.mimeType.startsWith("image/")) {
        images.push({ data: att.data, mimeType: att.mimeType });
      } else {
        try {
          const decoded = Buffer.from(att.data, "base64").toString("utf8");
          parts.push(`\n--- Attached file: ${att.name} ---\n${decoded.slice(0, 40_000)}`);
        } catch {
          parts.push(`\n[Attached file: ${att.name}]`);
        }
      }
    }
  }

  const text = parts.join("\n\n");
  return images.length > 0 ? { text, images } : { text };
}

function toSdkMode(sessionMode: AcpSessionMode): AgentModeOption {
  return sessionMode === "plan" ? "plan" : "agent";
}

function toModelSelection(model?: string): ModelSelection {
  const id = model?.trim() || DEFAULT_MODELS_BY_AGENT.grok[0]?.value || "composer-2";
  return { id };
}

function summarizeToolArgs(args: unknown): string | undefined {
  if (args == null) return undefined;
  if (typeof args === "string") return args.slice(0, 200);
  if (typeof args === "object") {
    const obj = args as Record<string, unknown>;
    const summary =
      (typeof obj.command === "string" && obj.command) ||
      (typeof obj.path === "string" && obj.path) ||
      (typeof obj.pattern === "string" && obj.pattern) ||
      (typeof obj.query === "string" && obj.query);
    if (summary) return summary.slice(0, 200);
    try {
      return JSON.stringify(obj).slice(0, 200);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export async function runGrokSdkPrompt(options: {
  trackId: string;
  prompt: string;
  systemContext?: string;
  tutorContext?: TutorContext;
  sessionMode: AcpSessionMode;
  model?: string;
  effort?: string;
  cwd: string;
  attachments?: AcpAttachment[];
  callbacks: LiveAcpCallbacks;
}): Promise<void> {
  const { trackId, prompt, systemContext, sessionMode, model, cwd, attachments, callbacks } = options;
  const key = sessionKey(cwd, trackId);
  const sessions = getGrokSessions();
  const modelSelection = toModelSelection(model);
  const sdkMode = toSdkMode(sessionMode);

  let entry = sessions.get(key);
  try {
    if (!entry) {
      const { Agent } = await loadCursorSdk();
      const agent = await Agent.create({
        model: modelSelection,
        mode: sdkMode,
        local: {
          cwd,
          settingSources: ["project", "user"],
        },
      });
      entry = { agent, cwd };
      sessions.set(key, entry);
      callbacks.onWire("in", {
        sdk: "@cursor/sdk",
        event: "agent.created",
        agentId: agent.agentId,
        model: modelSelection,
        mode: sdkMode,
      });
    }

    const prepared = prepareTutorTurn(prompt, systemContext, options.tutorContext, entry.context);
    const userMessage = buildUserMessage(prepared.text, attachments);
    callbacks.onWire("out", {
      sdk: "@cursor/sdk",
      event: "agent.send",
      agentId: entry.agent.agentId,
      model: modelSelection,
      mode: sdkMode,
      imageCount: userMessage.images?.length ?? 0,
    });

    let streamedTextViaDelta = false;
    let streamedThinkingViaDelta = false;
    let sawTerminalError = false;

    const approvalSessionId = entry.agent.agentId || key;
    const onToolApproval =
      sessionMode === "accept-edits"
        ? undefined
        : async (request: ToolApprovalRequest, ctx: { signal: AbortSignal }): Promise<ToolApprovalDecision> => {
            if (ctx.signal.aborted) {
              return { kind: "rejected", reason: "Run cancelled", interrupt: true };
            }
            const requestId = `grok-perm-${crypto.randomUUID()}`;
            const payload = formatToolApprovalRequest(requestId, approvalSessionId, request);
            const decision = await waitForPermissionDecision(requestId, approvalSessionId, () => {
              callbacks.onPermissionRequest?.(payload);
            });
            if (decision === "approve") {
              return { kind: "approved" };
            }
            return { kind: "rejected", reason: "User denied permission in Mellon." };
          };

    const run = await entry.agent.send(userMessage, {
      model: modelSelection,
      mode: sdkMode,
      local: onToolApproval ? { onToolApproval } : undefined,
      onDelta: ({ update }) => {
        if (update.type === "text-delta" && update.text) {
          streamedTextViaDelta = true;
          callbacks.onTextDelta(update.text);
        } else if (update.type === "thinking-delta" && update.text) {
          streamedThinkingViaDelta = true;
          callbacks.onThinking(update.text);
        }
      },
    });
    entry.activeRun = run;

    for await (const msg of run.stream()) {
      callbacks.onWire("in", { sdk: "@cursor/sdk", event: msg.type, runId: msg.run_id });
      handleSdkMessage(msg, callbacks, {
        streamedTextViaDelta,
        streamedThinkingViaDelta,
        onError: () => {
          sawTerminalError = true;
        },
      });
    }

    if (!sawTerminalError) {
      entry.context = prepared.snapshot;
      callbacks.onDone();
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Grok Build SDK request failed";
    callbacks.onError(message);
  } finally {
    if (entry) {
      entry.activeRun = undefined;
      cancelPendingPermissionsForSession(entry.agent.agentId || key);
    }
  }
}

function handleSdkMessage(
  msg: SDKMessage,
  callbacks: LiveAcpCallbacks,
  state: {
    streamedTextViaDelta: boolean;
    streamedThinkingViaDelta: boolean;
    onError: () => void;
  },
): void {
  switch (msg.type) {
    case "assistant": {
      if (state.streamedTextViaDelta) return;
      for (const block of msg.message.content) {
        if (block.type === "text" && block.text) {
          callbacks.onTextDelta(block.text);
        }
      }
      return;
    }
    case "thinking": {
      if (state.streamedThinkingViaDelta) return;
      if (msg.text) callbacks.onThinking(msg.text);
      return;
    }
    case "tool_call": {
      const status =
        msg.status === "completed" ? "done" : msg.status === "error" ? "error" : "running";
      callbacks.onToolEvent({
        id: msg.call_id,
        title: msg.name,
        kind: normalizeGrokSdkToolKind(msg.name),
        status,
        detail: summarizeToolArgs(msg.args),
      });
      return;
    }
    case "usage": {
      const u = msg.usage;
      callbacks.onUsage?.({
        inputTokens: u.inputTokens,
        outputTokens: u.outputTokens,
        cachedReadTokens: u.cacheReadTokens,
        reasoningTokens: u.reasoningTokens ?? 0,
        totalTokens: u.totalTokens,
      });
      return;
    }
    case "status": {
      if (msg.status === "ERROR") {
        state.onError();
        callbacks.onError(msg.message || "Grok Build run ended with an error.");
      }
      return;
    }
    default:
      return;
  }
}

export function cancelGrokSdkPrompt(trackId: string, cwd: string): boolean {
  const key = sessionKey(cwd, trackId);
  const entry = getGrokSessions().get(key);
  if (!entry?.activeRun) return false;
  cancelPendingPermissionsForSession(entry.agent.agentId || key);
  void entry.activeRun.cancel().catch(() => {
    // ignore cancel errors
  });
  return true;
}
