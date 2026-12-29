import { makeTurn } from "./make-turn";
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import {
  ACP_AGENTS,
  type AcpSessionInfo,
} from "@/lib/acp/protocol";
import {
  abortRequestSchema,
  permissionResolveRequestSchema,
  streamRequestSchema,
  usageQuerySchema,
  workspaceWriteRequestSchema,
} from "@/lib/wire";
import { estimateTurnCostUsdForAgent } from "@/lib/acp/manager";
import { OPENCODE_HOOKS } from "@/lib/acp/opencode-module";
import { COPILOT_HOOKS } from "@/lib/acp/copilot-module";
import {
  formatToolApprovalRequest,
  mapGrokSdkModelsToSessionInfo,
  normalizeGrokSdkToolKind,
} from "@/lib/acp/grok-sdk-runtime";
import { AcpStdioTransport } from "@/lib/acp/transport";
import {
  cancelPendingPermissionsForSession,
  resolveAcpPermissionRequest,
  waitForPermissionDecision,
} from "@/lib/acp/permission-broker";
import { parseAcpUsagePayload } from "@/lib/acp/usage-parser";
import { openAcpTurn, TurnStartError } from "@/lib/acp/turn-service";
import { createTurn, resetTurnBrokerForTests } from "@/lib/acp/turn-broker";
import { createClientRuntime, type ClientRuntime } from "@/lib/client-runtime/runtime";
import {
  TransportRpcError,
  type ClientRuntimeHooks,
  type ClientTransport,
  type TurnStreamFrame,
  type TurnStreamHandle,
} from "@/lib/client-runtime/types";
import type { StreamRequest, WorkspaceSnapshotPayload } from "@/lib/wire";

/* --------------------------- controllable test queue --------------------------- */

class TestTurnQueue implements AsyncIterable<TurnStreamFrame> {
  private items: TurnStreamFrame[] = [];
  private waiters: Array<(result: IteratorResult<TurnStreamFrame>) => void> = [];
  private ended = false;
  private error: Error | null = null;

  push(frame: TurnStreamFrame): void {
    if (this.ended) return;
    const waiter = this.waiters.shift();
    if (waiter) waiter({ value: frame, done: false });
    else this.items.push(frame);
  }

  end(): void {
    if (this.ended) return;
    this.ended = true;
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined as unknown as TurnStreamFrame, done: true });
    }
  }

  fail(err: Error): void {
    this.error = err;
    this.end();
  }

  [Symbol.asyncIterator](): AsyncIterator<TurnStreamFrame> {
    return {
      next: (): Promise<IteratorResult<TurnStreamFrame>> => {
        if (this.items.length > 0) {
          return Promise.resolve({ value: this.items.shift()!, done: false });
        }
        if (this.error) {
          const err = this.error;
          this.error = null;
          return Promise.reject(err);
        }
        if (this.ended) {
          return Promise.resolve({ value: undefined as unknown as TurnStreamFrame, done: true });
        }
        return new Promise((resolve) => this.waiters.push(resolve));
      },
    };
  }
}

class FakeTransport implements ClientTransport {
  readonly kind = "http" as const;
  workspace: WorkspaceSnapshotPayload | null = null;
  hasData = false;
  saved: WorkspaceSnapshotPayload[] = [];
  beacons: WorkspaceSnapshotPayload[] = [];
  turns: Awaited<ReturnType<ClientTransport["listTurns"]>> = [];
  cancelCalls: Array<{ trackId?: string; agentId?: string }> = [];
  permissionCalls: Array<{ requestId: string; optionId: string | null }> = [];
  startQueue: TestTurnQueue | null = null;
  resumeQueues: TestTurnQueue[] = [];
  startImpl: ((params: StreamRequest) => Promise<TurnStreamHandle>) | null = null;
  resumeImpl: ((turnId: string, cursor?: number) => Promise<TurnStreamHandle>) | null = null;
  resumed = 0;

  async loadWorkspace() {
    return this.workspace
      ? { storage: "sqlite" as const, workspace: this.workspace, hasData: this.hasData }
      : null;
  }

  async saveWorkspace(workspace: WorkspaceSnapshotPayload) {
    this.saved.push(workspace);
    return { savedAt: "now" };
  }

  flushWorkspaceBeacon(workspace: WorkspaceSnapshotPayload) {
    this.beacons.push(workspace);
  }

  async listTurns() {
    return this.turns;
  }

  async startTurn(params: StreamRequest): Promise<TurnStreamHandle> {
    if (this.startImpl) return this.startImpl(params);
    const queue = this.startQueue ?? new TestTurnQueue();
    this.startQueue = queue;
    const turnId = params.turnId || "turn-1";
    return { turnId, frames: queue, close: () => queue.end() };
  }

  async resumeTurn(turnId: string, cursor?: number): Promise<TurnStreamHandle> {
    this.resumed += 1;
    if (this.resumeImpl) return this.resumeImpl(turnId, cursor);
    const queue = this.resumeQueues.shift() ?? new TestTurnQueue();
    queue.end();
    return { turnId, frames: queue, close: () => queue.end() };
  }

  async cancelTurn(params: { trackId?: string; agentId?: string }) {
    this.cancelCalls.push(params);
    return { cancelled: true };
  }

  async resolvePermission(requestId: string, optionId: string | null) {
    this.permissionCalls.push({ requestId, optionId });
    return { ok: true };
  }

  dispose() {
    // no-op
  }
}

async function settle(ms = 20): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/* --------------------------------- contracts -------------------------------- */

test("wire contracts validate requests and reject malformed workspace payloads", () => {
  const stream = streamRequestSchema.safeParse({
    prompt: "hello",
    agentId: "codex",
    learningMode: "crucible",
    speed: "fast",
    serviceTier: "fast",
    attachments: [{ name: "a.txt", mimeType: "text/plain", data: "eA==" }],
    turnId: "turn-x",
  });
  assert.equal(stream.success, true);
  if (stream.success) {
    assert.equal(stream.data.attachments?.[0]?.size, 0);
    assert.equal(stream.data.learningMode, "crucible");
    assert.equal(stream.data.speed, "fast");
    assert.equal(stream.data.serviceTier, "fast");
  }
  assert.equal(streamRequestSchema.safeParse({ agentId: "nope" }).success, false);

  // Regression: wrapper with invalid nested workspace must not parse as an empty flat object.
  assert.equal(
    workspaceWriteRequestSchema.safeParse({ workspace: { sessions: "nope" } }).success,
    false,
  );
  assert.equal(
    workspaceWriteRequestSchema.safeParse({ workspace: { sessions: [] }, extra: 1 }).success,
    false,
  );
  assert.equal(
    workspaceWriteRequestSchema.safeParse({
      draftsByTrack: { t1: "draft" },
      drafts: [],
      composerDraft: "",
    }).success,
    true,
  );

  assert.equal(permissionResolveRequestSchema.safeParse({ requestId: "  " }).success, false);
  assert.equal(
    permissionResolveRequestSchema.safeParse({ requestId: "perm-1", optionId: "allow" }).success,
    true,
  );
  assert.equal(abortRequestSchema.safeParse({ agentId: "bogus" }).success, false);
  const usage = usageQuerySchema.safeParse({});
  assert.equal(usage.success && usage.data.range, "24h");
});

/* ------------------------------ capabilities ------------------------------- */

test("agents expose explicit capabilities and provider hooks normalize sessions/pricing", () => {
  assert.equal(ACP_AGENTS.agy.capabilities.supportsEffort, true);
  assert.equal(ACP_AGENTS.local.capabilities.supportsEffort, false);
  assert.equal(ACP_AGENTS.api.capabilities.supportsEffort, false);
  assert.equal(ACP_AGENTS.api.capabilities.supportsAttachments, true);
  assert.equal(ACP_AGENTS.claude.capabilities.supportsAcpV2, true);
  assert.equal(ACP_AGENTS.copilot.capabilities.supportsPermissionRequests, true);

  // OpenCode model normalization is a provider hook.
  const info: AcpSessionInfo = {
    sessionId: "s1",
    currentModeId: "plan",
    availableModes: [],
    configOptions: [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: "minimax/m2",
        options: [
          { value: "zzz/other", name: "A" },
          { value: "minimax/m2", name: "Current" },
          { value: "openai/gpt-5", name: "GPT" },
        ],
      },
    ],
  };
  const normalized = OPENCODE_HOOKS.normalizeSessionInfo?.(info);
  assert.equal(normalized?.configOptions[0].options?.[0]?.value, "minimax/m2");
  assert.equal(normalized?.configOptions[0].options?.[1]?.value, "openai/gpt-5");

  // Copilot normalizes missing model catalogs through the same hook interface.
  const copilotInfo = COPILOT_HOOKS.normalizeSessionInfo?.({
    sessionId: "c1",
    configOptions: [],
    availableModes: [],
  });
  assert.ok(copilotInfo?.configOptions.some((c) => c.id === "model"));

  // Grok Build runs through @cursor/sdk and normalizes models, tools, and approvals.
  assert.equal(ACP_AGENTS.grok.command, "@cursor/sdk");
  const grokFallbackInfo = mapGrokSdkModelsToSessionInfo([]);
  assert.ok(grokFallbackInfo.configOptions.some((c) => c.id === "model" && c.currentValue === "composer-2"));
  const grokLiveInfo = mapGrokSdkModelsToSessionInfo([
    { id: "grok-build", displayName: "Grok Build", description: "Flagship" },
  ]);
  assert.equal(grokLiveInfo.configOptions[0].options?.[0]?.value, "grok-build");
  assert.equal(normalizeGrokSdkToolKind("shell"), "terminal");
  assert.equal(normalizeGrokSdkToolKind("grep"), "search");
  const approval = formatToolApprovalRequest("req-1", "sess-1", {
    kind: "shell",
    command: "pnpm test",
    workingDirectory: "/tmp/repo",
  });
  assert.equal(approval.toolKind, "terminal");
  assert.equal(approval.options.length, 2);

  // Pricing/free-tier logic lives behind provider hooks instead of the route.
  assert.equal(estimateTurnCostUsdForAgent("copilot", "claude-opus-4.5", 1000, 1000), 0);
  assert.equal(estimateTurnCostUsdForAgent("opencode", "opencode/free-model", 1000, 1000), 0);
  const opusCost = estimateTurnCostUsdForAgent("claude", "claude-opus-4-5", 1_000_000, 0);
  const sonnetCost = estimateTurnCostUsdForAgent("claude", "claude-sonnet-4-5", 1_000_000, 0);
  assert.equal(opusCost, 15);
  assert.equal(sonnetCost, 3);

  const usage = parseAcpUsagePayload({
    usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    cost: { amount: 0.002, currency: "USD" },
  });
  assert.equal(usage?.inputTokens, 10);
  assert.equal(usage?.costUsd, 0.002);
  assert.equal(usage?.currency, "USD");
});

/* ------------------------------- ACP transport ------------------------------ */

test("AcpStdioTransport frames JSON-RPC requests and routes session updates with the replay agent", async () => {
  const notifications: Array<Record<string, unknown>> = [];
  const serverRequests: Array<Record<string, unknown>> = [];
  const transport = new AcpStdioTransport({
    onNotification: (msg) => notifications.push(msg as unknown as Record<string, unknown>),
    onServerRequest: (msg) => serverRequests.push(msg as unknown as Record<string, unknown>),
    onProcessClosed: () => undefined,
  });
  transport.start({
    bin: process.execPath,
    args: [path.join(process.cwd(), "scripts", "dev-replay-agent.mjs"), "--delay-ms=0"],
    cwd: process.cwd(),
    env: process.env,
  });
  try {
    const init = await transport.request("initialize", { protocolVersion: 1 }, 10_000);
    assert.equal(init.result?.protocolVersion, 1);
    const session = await transport.request("session/new", { cwd: process.cwd() }, 10_000);
    const sessionId = String(session.result?.sessionId);
    assert.ok(sessionId.startsWith("replay-session-"));
    const prompt = await transport.request(
      "session/prompt",
      { sessionId, prompt: [{ type: "text", text: "/quiz atomic writes" }] },
      10_000,
    );
    assert.equal(prompt.result?.stopReason, "end_turn");
    assert.ok(notifications.length > 0);
    assert.ok(
      notifications.some(
        (n) =>
          n.method === "session/update" &&
          typeof (n.params as { update?: { sessionUpdate?: string } })?.update?.sessionUpdate ===
            "string",
      ),
    );
  } finally {
    transport.dispose();
  }
});

test("permission broker resolves, cancels by session, and times out cleanly", async () => {
  const requestId = "perm-test-1";
  let emitted = false;
  const promise = waitForPermissionDecision(requestId, "sess-1", () => {
    emitted = true;
  });
  assert.equal(emitted, true);
  assert.equal(resolveAcpPermissionRequest(requestId, "allow"), true);
  assert.equal(await promise, "allow");
  assert.equal(resolveAcpPermissionRequest(requestId, "allow"), false);

  const secondId = "perm-test-2";
  const second = waitForPermissionDecision(secondId, "sess-2", () => undefined);
  cancelPendingPermissionsForSession("sess-2");
  assert.equal(await second, null);
});

/* -------------------------------- turn service ------------------------------- */

test("turn service validates requests before touching a provider", async () => {
  await assert.rejects(
    openAcpTurn({ prompt: "" }),
    (err: unknown) => err instanceof TurnStartError && err.status === 400,
  );
  await assert.rejects(
    openAcpTurn({ prompt: "hi", cwd: "/definitely/not/registered" }),
    (err: unknown) => err instanceof TurnStartError && err.status === 403,
  );
  resetTurnBrokerForTests();
  try {
    createTurn({ turnId: "active-1", trackId: "track-busy", agentId: "claude", prompt: "busy" });
    await assert.rejects(
      openAcpTurn({ prompt: "hi", agentId: "claude", trackId: "track-busy" }),
      (err: unknown) =>
        err instanceof TurnStartError && err.status === 409 && err.activeTurnId === "active-1",
    );
  } finally {
    resetTurnBrokerForTests();
  }
});

/* ------------------------------- client runtime ------------------------------ */

test("client runtime hydrates from the server, migrates legacy state, and persists changes", async () => {
  const serverWs: WorkspaceSnapshotPayload = {
    sessions: [{ id: "t1", title: "Server track" }],
    turnsByTrack: {
      t1: [makeTurn({ id: "turn-s", isStreaming: false, answerMarkdown: "ok" })] as unknown as WorkspaceSnapshotPayload["turnsByTrack"] extends Record<string, infer V> | undefined ? V : never,
    },
    drafts: [],
    draftsByTrack: { t1: "server draft" },
    composerDraft: "",
    activeSessionId: "t1",
    selectedModels: { claude: "claude-sonnet-4-5" },
    selectedEfforts: {},
    showCalibration: true,
  };
  const transport = new FakeTransport();
  transport.workspace = serverWs;
  transport.hasData = true;
  const hydrated: WorkspaceSnapshotPayload[] = [];
  const runtime = createClientRuntime(transport);
  runtime.setHooks({ onWorkspaceHydrated: (ws) => hydrated.push(ws) });
  await runtime.hydrate();
  assert.equal(runtime.getState().serverHydrated, true);
  assert.equal(runtime.getState().sessions[0].title, "Server track");
  assert.equal(runtime.getState().draftsByTrack.t1, "server draft");
  assert.equal(hydrated.length, 1);
  runtime.dispose();

  // Legacy/empty-server path saves local state into SQLite.
  const transport2 = new FakeTransport();
  transport2.hasData = false;
  const runtime2 = createClientRuntime(transport2);
  runtime2.setSessions([{ id: "local-1", title: "Local", agentId: "claude", updatedAt: "now" }]);
  runtime2.setDraftsByTrack({ "local-1": "typing..." });
  transport2.saved = [];
  await runtime2.hydrate();
  assert.ok(transport2.saved.some((ws) => ws.sessions?.[0]?.id === "local-1"));
  assert.ok(transport2.saved.some((ws) => ws.draftsByTrack?.["local-1"] === "typing..."));
  const baseSave = transport2.saveWorkspace.bind(transport2);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for draft save")), 5_000);
    transport2.saveWorkspace = async (workspace) => {
      const result = await baseSave(workspace);
      clearTimeout(timer);
      resolve();
      return result;
    };
    runtime2.saveDraftsNow({ drafts: [], draftsByTrack: { "local-1": "fresh" }, composerDraft: "" });
  });
  assert.ok(transport2.saved.some((ws) => ws.draftsByTrack?.["local-1"] === "fresh"));
  runtime2.flushDraftsBeacon();
  assert.ok(transport2.beacons.length >= 1);
  runtime2.dispose();
});

test("first hydration combines browser and project tracks, then respects an empty saved workspace", async () => {
  for (const initialized of [false, true]) {
    const transport = new FakeTransport();
    transport.hasData = !initialized;
    transport.workspace = initialized
      ? { sessions: [], revision: "deleted", draftRevision: "cleared" }
      : { sessions: [{ id: "project", title: "Project" }] };
    const runtime = createClientRuntime(transport);
    runtime.setSessions([{ id: "browser", title: "Browser", agentId: "claude", updatedAt: "now" }]);
    runtime.setDraftsByTrack({ browser: "unfinished" });
    await runtime.hydrate();
    assert.deepEqual(runtime.getState().sessions.map(s => s.id).toSorted(), initialized ? [] : ["browser", "project"]);
    assert.deepEqual(runtime.getState().draftsByTrack, initialized ? {} : { browser: "unfinished" });
    if (initialized) assert.equal(transport.saved.length, 0);
    else {
      assert.deepEqual(transport.saved[0].sessions?.map(s => s.id).toSorted(), ["browser", "project"]);
      assert.equal(transport.saved[0].draftsByTrack?.browser, "unfinished");
    }
    runtime.dispose();
  }
});

test("client runtime streams turn events, handles permissions, and resumes after a dropped stream", async () => {
  const transport = new FakeTransport();
  const runtime: ClientRuntime = createClientRuntime(transport);
  const toasts: string[] = [];
  const doneAnswers: string[] = [];
  const hooks: ClientRuntimeHooks = {
    onToast: (message) => toasts.push(message),
    onAssistantDone: (info) => doneAnswers.push(info.answer),
  };
  runtime.setHooks(hooks);
  transport.workspace = {
    sessions: [{ id: "t1", title: "T" }],
    turnsByTrack: {},
    drafts: [],
    draftsByTrack: {},
    composerDraft: "",
    activeSessionId: "t1",
    selectedModels: {},
    selectedEfforts: {},
    showCalibration: true,
  };
  transport.hasData = true;
  await runtime.hydrate();

  const queue = new TestTurnQueue();
  transport.startQueue = queue;
  runtime.updateTrackTurns("t1", (prev) => [...prev, makeTurn({ id: "turn-1" })]);

  const execution = runtime.executeTurn(
    { prompt: "Explain closures", agentId: "claude", trackId: "t1", turnId: "turn-1" },
    { trackId: "t1", turnId: "turn-1", agentForTurn: "claude", modeToUse: "explain" },
  );

  queue.push({ event: "delta", data: { text: "hel" } });
  queue.push({
    event: "permission",
    data: { requestId: "perm-1", title: "Read file", options: [{ optionId: "allow", name: "Allow" }] },
  });
  await settle(30);
  assert.equal(runtime.getState().pendingPermissions["turn-1"]?.length, 1);
  await runtime.resolvePermission("turn-1", "perm-1", "allow");
  assert.deepEqual(transport.permissionCalls, [{ requestId: "perm-1", optionId: "allow" }]);
  assert.equal(runtime.getState().pendingPermissions["turn-1"], undefined);

  queue.push({ event: "delta", data: { text: "lo" } });
  queue.push({ event: "done", data: { mode: "live" } });
  queue.end();
  await execution;

  const turn = runtime.getState().turnsByTrack.t1[0];
  assert.equal(turn.answerMarkdown, "hello");
  assert.equal(turn.isStreaming, false);
  assert.deepEqual(doneAnswers, ["hello"]);

  // A dropped connection resumes after its last applied frame.
  const dropQueue = new TestTurnQueue();
  transport.startImpl = async (params) => ({
    turnId: params.turnId || "turn-drop",
    frames: dropQueue,
    close: () => dropQueue.end(),
  });
  const resumeQueue = new TestTurnQueue();
  transport.resumeImpl = async (turnId, cursor) => {
    assert.equal(cursor, 1);
    return { turnId, frames: resumeQueue, close: () => resumeQueue.end() };
  };
  runtime.updateTrackTurns("t1", (prev) => [
    ...prev,
    makeTurn({ id: "turn-drop", prompt: "drop test" }),
  ]);
  const dropped = runtime.executeTurn(
    { prompt: "drop test", agentId: "claude", trackId: "t1", turnId: "turn-drop" },
    { trackId: "t1", turnId: "turn-drop", agentForTurn: "claude", modeToUse: "explain" },
  );
  dropQueue.push({ seq: 1, event: "delta", data: { text: "partial" } });
  dropQueue.end();
  await settle(30);
  resumeQueue.push({ seq: 1, event: "delta", data: { text: "ignored duplicate" } });
  resumeQueue.push({ seq: 2, event: "delta", data: { text: " answer" } });
  resumeQueue.push({ seq: 3, event: "done", data: { mode: "live" } });
  resumeQueue.end();
  await dropped;
  assert.ok(transport.resumed >= 1);
  const resumedTurn = runtime.getState().turnsByTrack.t1.find((t) => t.id === "turn-drop")!;
  assert.equal(resumedTurn.answerMarkdown, "partial answer");
  assert.equal(resumedTurn.isStreaming, false);

  // Stop cancels both the client stream and the server turn.
  const stopQueue = new TestTurnQueue();
  transport.startImpl = async (params) => ({
    turnId: params.turnId || "turn-stop",
    frames: stopQueue,
    close: () => stopQueue.end(),
  });
  runtime.updateTrackTurns("t1", (prev) => [
    ...prev,
    makeTurn({ id: "turn-stop", prompt: "stop me" }),
  ]);
  const stopped = runtime.executeTurn(
    { prompt: "stop me", agentId: "claude", trackId: "t1", turnId: "turn-stop" },
    { trackId: "t1", turnId: "turn-stop", agentForTurn: "claude", modeToUse: "explain" },
  );
  stopQueue.push({ event: "delta", data: { text: "working" } });
  await settle(20);
  runtime.stopTurn("t1");
  await stopped;
  assert.equal(transport.cancelCalls.length, 1);
  assert.equal(transport.cancelCalls[0].trackId, "t1");
  const stoppedTurn = runtime.getState().turnsByTrack.t1.find((t) => t.id === "turn-stop")!;
  assert.equal(stoppedTurn.isStreaming, false);
  assert.ok(toasts.includes("Stopped current turn."));
  runtime.dispose();
});

test("client runtime surfaces provider validation errors and fails fast", async () => {
  const transport = new FakeTransport();
  transport.workspace = {
    sessions: [{ id: "t1", title: "T" }],
    turnsByTrack: {},
    drafts: [],
    draftsByTrack: {},
    composerDraft: "",
    activeSessionId: "t1",
    selectedModels: {},
    selectedEfforts: {},
    showCalibration: true,
  };
  transport.hasData = true;
  const runtime = createClientRuntime(transport);
  const toasts: string[] = [];
  runtime.setHooks({ onToast: (m) => toasts.push(m) });
  await runtime.hydrate();
  transport.startImpl = async () => {
    throw new TransportRpcError("Forbidden: project path not registered", { status: 403 });
  };
  runtime.updateTrackTurns("t1", (prev) => [...prev, makeTurn({ id: "turn-bad" })]);
  await runtime.executeTurn(
    { prompt: "x", agentId: "claude", trackId: "t1", turnId: "turn-bad" },
    { trackId: "t1", turnId: "turn-bad", agentForTurn: "claude", modeToUse: "explain" },
  );
  const turn = runtime.getState().turnsByTrack.t1[0];
  assert.equal(turn.isStreaming, false);
  assert.match(turn.answerMarkdown, /Forbidden/);
  assert.ok(toasts.some((m) => m.includes("Forbidden")));
  runtime.dispose();
});

test("ACP MCP servers are opt-in and require the agent HTTP capability", async () => {
  const { configuredMcpServers } = await import("@/lib/acp/mcp-config");
  const enabled = { agentCapabilities: { mcpCapabilities: { http: true } } };
  const environment = {
    MELLON_ACP_MCP_URL: "http://127.0.0.1:3933/api/mcp",
    MELLON_ACP_MCP_BEARER_TOKEN: "fixture",
  };
  assert.deepEqual(configuredMcpServers({}, environment), []);
  assert.deepEqual(configuredMcpServers(enabled, {}), []);
  assert.deepEqual(configuredMcpServers(enabled, environment), [{
    type: "http",
    name: "mellon-mcp",
    url: environment.MELLON_ACP_MCP_URL,
    headers: [{ name: "Authorization", value: "Bearer fixture" }],
  }]);
  assert.throws(() => configuredMcpServers(enabled, {
    MELLON_ACP_MCP_URL: "http://example.org/mcp",
  }), /HTTPS or loopback/);
});

test("failed workspace loads keep writes disabled and allow retry", async () => {
  const transport = new FakeTransport();
  const runtime = createClientRuntime(transport);
  const errors: Array<string | null> = [];
  runtime.setHooks({ onLoadError: message => errors.push(message) });
  const load = transport.loadWorkspace.bind(transport);
  transport.loadWorkspace = async () => { throw new Error("Connection lost"); };
  await runtime.hydrate();
  assert.equal(runtime.getState().serverHydrated, false);
  runtime.retrySave("workspace");
  assert.deepEqual(transport.saved, []);
  transport.loadWorkspace = load;
  transport.workspace = { revision: "original" };
  await runtime.hydrate();
  assert.equal(runtime.getState().serverHydrated, true);
  assert.deepEqual(errors, ["Connection lost", null]);
  runtime.dispose();
});

test("save retry retains the server revision and unsaved text", async () => {
  const transport = new FakeTransport();
  transport.workspace = { revision: "existing" };
  const runtime = createClientRuntime(transport);
  await runtime.hydrate();
  runtime.saveDraftsNow({ drafts: [], draftsByTrack: {}, composerDraft: "unfinished" });
  const save = transport.saveWorkspace.bind(transport);
  transport.saveWorkspace = async () => { throw new Error("Unable to save"); };
  const once = () => new Promise<string | null>(resolve => {
    runtime.setHooks({ onSaveStatus: (scope, error) => { if (scope === "workspace") resolve(error); } });
    runtime.retrySave("workspace");
  });
  assert.equal(await once(), "Unable to save");
  assert.equal(runtime.recoverySnapshot().composerDraft, "unfinished");
  transport.saveWorkspace = save;
  assert.equal(await once(), null);
  assert.equal(transport.saved.at(-1)?.expectedRevision, "existing");
  runtime.dispose();
});

test("draft edits do not trigger full workspace saves", async () => {
  const transport = new FakeTransport();
  transport.workspace = {
    sessions: [{ id: "t1", title: "T1" }],
    drafts: [],
    draftsByTrack: { t1: "initial" },
    composerDraft: "",
    revision: "rev-1",
    draftRevision: "drev-1",
  };
  transport.hasData = true;
  const runtime = createClientRuntime(transport);
  await runtime.hydrate();

  runtime.setDrafts([{ id: "d1", text: "scratch", agentId: "claude", updatedAt: "now" }]);
  runtime.setDraftsByTrack({ t1: "typing..." });
  await settle(460);

  assert.equal(runtime.getState().drafts.length, 1);
  assert.equal(runtime.getState().draftsByTrack.t1, "typing...");
  assert.equal(transport.saved.length, 0);
  runtime.dispose();
});

test("saveDraftsNow skips unchanged drafts, clears pending timer on revert, and retries after failures", async () => {
  const transport = new FakeTransport();
  transport.workspace = {
    sessions: [
      { id: "t1", title: "T1" },
      { id: "t2", title: "T2" },
    ],
    drafts: [],
    draftsByTrack: { t1: "saved-a", t2: "saved-b" },
    composerDraft: "",
    revision: "rev-1",
    draftRevision: "drev-1",
  };
  transport.hasData = true;
  const runtime = createClientRuntime(transport);
  await runtime.hydrate();

  // Matching hydrated payload (with different key insertion order) is skipped.
  runtime.saveDraftsNow({
    drafts: [],
    draftsByTrack: { t2: "saved-b", t1: "saved-a" },
    composerDraft: "",
  });
  await settle(300);
  assert.equal(transport.saved.length, 0);

  // Typing B then reverting to saved A clears the pending timer and updates recovery/beacon payload.
  runtime.saveDraftsNow({
    drafts: [],
    draftsByTrack: { t1: "temp-b", t2: "saved-b" },
    composerDraft: "",
  });
  runtime.saveDraftsNow({
    drafts: [],
    draftsByTrack: { t1: "saved-a", t2: "saved-b" },
    composerDraft: "",
  });
  assert.equal(runtime.recoverySnapshot().draftsByTrack?.t1, "saved-a");
  await settle(300);
  assert.equal(transport.saved.length, 0);

  // Beacon remains ungated even when payload matches lastSavedDraftSig.
  runtime.flushDraftsBeacon();
  assert.equal(transport.beacons.length, 1);
  assert.equal(transport.beacons[0].draftsByTrack?.t1, "saved-a");

  // Failed draft save does not advance lastSavedDraftSig, so retrySave("draft") retries.
  const save = transport.saveWorkspace.bind(transport);
  let attempts = 0;
  transport.saveWorkspace = async (payload) => {
    attempts += 1;
    if (attempts === 1) throw new Error("Disk busy");
    return save(payload);
  };
  runtime.saveDraftsNow({
    drafts: [],
    draftsByTrack: { t1: "unsaved-c", t2: "saved-b" },
    composerDraft: "",
  });
  await settle(300);
  assert.equal(attempts, 1);
  assert.equal(transport.saved.length, 0);

  runtime.retrySave("draft");
  await settle(300);
  assert.equal(attempts, 2);
  assert.equal(transport.saved.length, 1);
  assert.equal(transport.saved[0].draftsByTrack?.t1, "unsaved-c");

  // Reverting to the last-saved state while another draft save is in flight is not dropped.
  let releaseInFlight!: () => void;
  const inFlightStarted = new Promise<void>((resolve) => {
    transport.saveWorkspace = async (payload) => {
      if (payload.draftsByTrack?.t1 === "in-flight-d") {
        resolve();
        await new Promise<void>((done) => {
          releaseInFlight = done;
        });
      }
      return save(payload);
    };
  });
  runtime.saveDraftsNow({
    drafts: [],
    draftsByTrack: { t1: "in-flight-d", t2: "saved-b" },
    composerDraft: "",
  });
  await inFlightStarted;
  runtime.saveDraftsNow({
    drafts: [],
    draftsByTrack: { t1: "unsaved-c", t2: "saved-b" },
    composerDraft: "",
  });
  releaseInFlight();
  await settle(320);
  assert.equal(transport.saved.at(-1)?.draftsByTrack?.t1, "unsaved-c");

  // Failed migration does not advance lastSavedDraftSig, so retrySave("draft") still saves drafts.
  const migrateTransport = new FakeTransport();
  migrateTransport.hasData = false;
  let migrateAttempts = 0;
  migrateTransport.saveWorkspace = async (payload) => {
    migrateAttempts += 1;
    if (migrateAttempts === 1) throw new Error("Migration failed");
    migrateTransport.saved.push(payload);
    return { savedAt: "now", revision: "rev-migrated" };
  };
  const migrateRuntime = createClientRuntime(migrateTransport);
  migrateRuntime.setSessions([{ id: "local-1", title: "Local", agentId: "claude", updatedAt: "now" }]);
  migrateRuntime.setDraftsByTrack({ "local-1": "migrated draft" });
  await migrateRuntime.hydrate();
  assert.equal(migrateAttempts, 1);
  assert.equal(migrateTransport.saved.length, 0);

  migrateRuntime.retrySave("draft");
  await settle(300);
  assert.equal(migrateAttempts, 2);
  assert.equal(migrateTransport.saved.length, 1);
  assert.equal(migrateTransport.saved[0].draftsByTrack?.["local-1"], "migrated draft");

  runtime.dispose();
  migrateRuntime.dispose();
});
