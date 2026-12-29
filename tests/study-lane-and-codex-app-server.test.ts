import { parseAcpUsagePayload } from "@/lib/acp/usage-parser";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  configureStudyCodex,
  ensureStudyCwd,
  ensureCodexStudyHome,
  runtimeLane,
} from "@/lib/acp/study-lane";
import { isAllowedProjectPath, registerProjectPath } from "@/lib/project-registry";
import {
  MELLON_STUDY_BASE_INSTRUCTIONS as base,
  prepareTutorTurn,
  withoutStudyBase,
} from "@/lib/acp/tutor-context";
import { buildStudySystemPrompt } from "@/lib/llm/providers/config";
import { buildUsageAnalytics } from "@/lib/acp/usage-analytics";
import {
  clearPersistentAcpPoolForTests,
  listPersistentAcpRuntimes,
  type LiveAcpCallbacks,
} from "@/lib/acp/acp-runtime";
import { cancelLiveAcpPrompt, probeAcpSessionInfo, runLiveAcpPrompt } from "@/lib/acp/manager";
import { resolveAcpPermissionRequest } from "@/lib/acp/permission-broker";
import { AcpSessionManager } from "@/lib/acp/session-manager";
import { clearAcpBinaryCache } from "@/lib/acp/binaries";
import { closeLocalDatabase } from "@/lib/local-db";

const original = { ...process.env };
let temp: string;
beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-lanes-"));
  process.env.MELLON_HOME = temp;
  process.env.CODEX_HOME = path.join(temp, "source");
  fs.mkdirSync(process.env.CODEX_HOME);
  delete process.env.MELLON_ACP_DISABLE_STUDY_LANE;
  delete process.env.MELLON_CODEX_TRANSPORT;
  delete process.env.MELLON_CODEX_SERVICE_TIER;
});
afterEach(() => {
  clearPersistentAcpPoolForTests();
  clearAcpBinaryCache();
  closeLocalDatabase();
  process.env = { ...original };
  fs.rmSync(temp, { recursive: true, force: true });
});

test("study is restricted to ordinary default workspace turns", () => {
  const cwd = ensureStudyCwd();
  assert.ok(isAllowedProjectPath(cwd));
  for (const dir of [undefined, cwd, process.cwd()]) assert.equal(runtimeLane({ cwd: dir }), "study");
  registerProjectPath(temp);
  for (const options of [
    { cwd: temp },
    { cwd: process.cwd(), projectId: "opened" },
    { learningMode: "code" },
    { sessionMode: "accept-edits" },
    { tutorContext: { notes: "save" } },
  ])
    assert.equal(runtimeLane(options), "code");
  process.env.MELLON_ACP_DISABLE_STUDY_LANE = "1";
  assert.equal(runtimeLane({}), "code");
});

test("shadow home keeps only an auth link, refreshes stale targets and writes stable TOML", () => {
  const home = ensureCodexStudyHome(base);
  const link = path.join(home, "auth.json");
  assert.equal(fs.existsSync(link), false);
  const auth = path.join(temp, "source", "auth.json");
  fs.writeFileSync(auth, "fixture");
  fs.symlinkSync(path.join(temp, "missing"), link);
  ensureCodexStudyHome(base);
  assert.equal(fs.readlinkSync(link), auth);
  const config = fs.readFileSync(path.join(home, "config.toml"), "utf8");
  assert.ok(config.includes(JSON.stringify(base)));
  assert.match(config, /shell_tool = false/);
  assert.doesNotMatch(config, /fixture|mcp_servers|\[plugins\]/);
  fs.unlinkSync(auth);
  ensureCodexStudyHome(base);
  assert.equal(fs.lstatSync(link, { throwIfNoEntry: false }), undefined);
});

function debugCatalogFixture() {
  const marker = path.join(temp, "debug-invocations");
  const bin = path.join(temp, "fake-debug.cjs");
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2)) + "\\n");
console.log(JSON.stringify({ models: [{ slug: "bundled-model", tool_mode: "code_mode_only", apply_patch_tool_type: "freeform" }] }));
`,
    { mode: 0o700 },
  );
  return { bin, marker };
}

test("configureStudyCodex prefers live models_cache.json over codex debug models --bundled", async () => {
  const { bin, marker } = debugCatalogFixture();
  const sourceHome = process.env.CODEX_HOME!;
  const auth = path.join(sourceHome, "auth.json");
  fs.writeFileSync(auth, "fixture");
  fs.writeFileSync(
    path.join(sourceHome, "models_cache.json"),
    JSON.stringify({
      fetched_at: "2026-12-29T00:00:00Z",
      models: [
        {
          slug: "server-only-model",
          tool_mode: "code_mode_only",
          apply_patch_tool_type: "freeform",
        },
        { slug: "server-plain" },
      ],
    }),
  );

  const env: NodeJS.ProcessEnv = { ...process.env };
  await configureStudyCodex(env, bin, temp);

  const studyHome = path.join(temp, "agent-homes", "codex-study");
  const catalogFile = path.join(studyHome, "study-models.json");
  assert.equal(env.CODEX_HOME, studyHome);
  assert.equal(env.HOME, studyHome);
  assert.equal(process.env.CODEX_HOME, sourceHome);
  assert.equal(fs.existsSync(marker), false);
  assert.equal(fs.readlinkSync(path.join(studyHome, "auth.json")), auth);
  assert.deepEqual(JSON.parse(fs.readFileSync(catalogFile, "utf8")).models, [
    { slug: "server-only-model", tool_mode: null, apply_patch_tool_type: null },
    { slug: "server-plain", tool_mode: null, apply_patch_tool_type: null },
  ]);
  const config = fs.readFileSync(path.join(studyHome, "config.toml"), "utf8");
  assert.ok(config.includes(`model_catalog_json = ${JSON.stringify(catalogFile)}`));

  fs.writeFileSync(
    path.join(sourceHome, "models_cache.json"),
    JSON.stringify({
      models: [{ slug: "patch-only-model", apply_patch_tool_type: "freeform" }],
    }),
  );
  await configureStudyCodex({ ...process.env }, bin, temp);
  assert.equal(fs.existsSync(marker), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(catalogFile, "utf8")).models, [
    { slug: "patch-only-model", tool_mode: null, apply_patch_tool_type: null },
  ]);
});

test("configureStudyCodex falls back to codex debug models --bundled on malformed or empty models_cache.json", async () => {
  const { bin, marker } = debugCatalogFixture();
  const sourceHome = process.env.CODEX_HOME!;
  const studyHome = path.join(temp, "agent-homes", "codex-study");
  const catalogFile = path.join(studyHome, "study-models.json");

  for (const payload of ["{not json", JSON.stringify({ models: [] })]) {
    fs.rmSync(marker, { force: true });
    fs.rmSync(catalogFile, { force: true });
    fs.writeFileSync(path.join(sourceHome, "models_cache.json"), payload);

    await configureStudyCodex({ ...process.env }, bin, temp);

    const invocations = fs
      .readFileSync(marker, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(invocations, [["debug", "models", "--bundled"]]);
    assert.deepEqual(JSON.parse(fs.readFileSync(catalogFile, "utf8")).models, [
      { slug: "bundled-model", tool_mode: null, apply_patch_tool_type: null },
    ]);
    const config = fs.readFileSync(path.join(studyHome, "config.toml"), "utf8");
    assert.ok(config.includes(`model_catalog_json = ${JSON.stringify(catalogFile)}`));
  }
});

test("mode policy follows a constant base once, then only changed state", () => {
  for (const mode of ["plan", "explain", "quiz"] as const) {
    const policy = buildStudySystemPrompt(mode, undefined, "profile");
    assert.ok(policy.startsWith(base));
    const first = prepareTutorTurn("p", withoutStudyBase(policy), { memory: "dynamic" });
    assert.ok(
      !first.text.includes(base) && first.text.indexOf("profile") < first.text.indexOf("dynamic"),
    );
    assert.equal(
      prepareTutorTurn("q", withoutStudyBase(policy), { memory: "dynamic" }, first.snapshot).text,
      "q",
    );
  }
});

test("tutor overrides plan and repeated mode, model and effort need no RPC", async () => {
  const sessions = new AcpSessionManager();
  sessions.registerSession("a", {
    sessionId: "s",
    modes: {
      currentModeId: "plan",
      availableModes: [
        { id: "plan", name: "Plan" },
        { id: "tutor", name: "Tutor" },
      ],
    },
    configOptions: [
      { id: "model", currentValue: "m" },
      { id: "reasoning_effort", currentValue: "low" },
    ],
  });
  const calls: unknown[] = [];
  const request = async (method: string, p?: Record<string, unknown>) => {
    calls.push([method, p]);
    return { jsonrpc: "2.0" as const };
  };
  for (let i = 0; i < 2; i++) {
    await sessions.applyMode("a", "s", "plan", request, true);
    await sessions.applyModel("s", "m", request);
    await sessions.applyEffort("s", "low", request);
  }
  assert.deepEqual(calls, [["session/set_mode", { sessionId: "s", modeId: "tutor" }]]);
});

test("Codex analytics counts cached input and reasoning only once", () => {
  for (const inputTokens of [20, 100]) {
    const usage = parseAcpUsagePayload(
      { inputTokens, cachedReadTokens: 80, outputTokens: 30, totalTokens: 130 },
      "codex",
    );
    assert.equal(usage?.inputTokens, 100);
  }
  const report = buildUsageAnalytics({
    turnsByTrack: {},
    range: "24h",
    providerFilter: "all",
    localUsage: {
      quotas: [],
      fetchedAt: Date.now(),
      records: [
        {
          id: "x",
          sessionId: "t",
          agentId: "codex",
          model: "m",
          timestampMs: Date.now(),
          inputTokens: 100,
          cachedReadTokens: 80,
          outputTokens: 30,
          reasoningTokens: 10,
          costUsd: 1,
        },
      ],
    },
  });
  assert.deepEqual(
    [
      report.processedTokens,
      report.uncachedInputTokens,
      report.otherOutputTokens,
      report.thinkingTokens,
    ],
    [130, 20, 20, 10],
  );
});

// A real subprocess exercises framing, interleaved notifications and process reuse.
function fixture() {
  const bin = path.join(temp, "fake.cjs");
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
if(process.argv.includes("debug")){console.log(JSON.stringify({models:[{slug:"m",tool_mode:"code_mode_only",apply_patch_tool_type:"freeform"}]}));process.exit(0)}
if(process.argv.includes("--version")){console.log("codex-cli 1.2.3");process.exit(0)}
const emit=m=>console.log(JSON.stringify(m));
let n=0;
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const m=JSON.parse(line),p=m.params||{},threadId=p.threadId,turnId="turn";
  require("node:fs").appendFileSync(process.env.MELLON_HOME+"/calls",line+"\\n");
  const reply=result=>emit({id:m.id,result});
  const event=(method,body)=>emit({method,params:{threadId,turnId,...body}});
  switch(m.method){
    case "initialize":reply({});break;
    case "model/list":reply({data:process.env.BAD_SCHEMA?[]:[{model:"m",displayName:"Model",supportedReasoningEfforts:[{reasoningEffort:"low"}],defaultReasoningEffort:"low"}]});break;
    case "session/new":reply({sessionId:"acp-"+(++n),configOptions:[{id:"model",currentValue:"m"}]});break;
    case "session/prompt":
      emit({method:"session/update",params:{sessionId:p.sessionId,update:{sessionUpdate:"agent_message_chunk",text:p.prompt[0].text}}});
      reply({});break;
    case "thread/resume":if(process.env.STALE_THREAD)emit({id:m.id,error:{code:-1,message:"missing"}});else reply({thread:{id:threadId}});break;
    case "thread/start":reply({thread:{id:"id-"+(++n)}});break;
    case "turn/start":{
      reply({turn:{id:turnId}});
      const delta=p.input[0].text;
      if(delta==="wait"){event("item/reasoning/textDelta",{delta:"waiting"});break}
      if(delta==="allow")emit({id:999,method:"item/commandExecution/requestApproval",params:{threadId,command:"example"}});
      event("codex/event/agent_message_delta",{delta});
      event("item/agentMessage/delta",{delta});
      event("thread/tokenUsage/updated",{tokenUsage:{last:{inputTokens:100,cachedInputTokens:80,outputTokens:30,reasoningOutputTokens:10,totalTokens:130}}});
      setTimeout(()=>event("turn/completed",{turn:{id:turnId,status:"completed"}}),30);
      break;
    }
    case "turn/interrupt":reply({});event("turn/completed",{turn:{id:turnId,status:"interrupted"}});break;
  }
});
`,
    { mode: 0o700 },
  );
  process.env.CODEX_PATH = bin;
  process.env.CODEX_ACP_BIN = bin;
  return () =>
    fs
      .readFileSync(path.join(temp, "calls"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
}
function prompt(trackId: string, message: string, overrides: Partial<LiveAcpCallbacks> = {}) {
  const callbacks: LiveAcpCallbacks = {
    onWire() {},
    onThinking() {},
    onTextDelta() {},
    onToolEvent() {},
    onDone() {},
    onError: assert.fail,
    ...overrides,
  };
  return {
    agentId: "codex" as const,
    sessionMode: "default" as const,
    trackId,
    prompt: message,
    model: "m",
    effort: "low",
    callbacks,
  };
}

test("direct threads share one child, stream once, persist, and recover stale ids", async () => {
  const calls = fixture();
  const info = await probeAcpSessionInfo("codex");
  assert.deepEqual(
    info.configOptions.map((o) => o.id),
    ["model", "reasoning_effort", "speed"],
  );
  const texts = ["", ""];
  await Promise.all(
    ["a", "b"].map((id, i) =>
      runLiveAcpPrompt({
        ...prompt(id, id, {
          onTextDelta: (s) => {
            texts[i] += s;
          },
          onUsage: (u) =>
            assert.deepEqual([u.inputTokens, u.cachedReadTokens, u.totalTokens], [100, 80, 130]),
        }),
        systemContext: base + " policy",
        serviceTier: "fast",
        attachments: [
          { name: "f.txt", mimeType: "text/plain", size: 1, data: "YQ==" },
          { name: "i.png", mimeType: "image/png", size: 1, data: "YQ==" },
        ],
      }),
    ),
  );
  assert.deepEqual(texts, ["a", "b"]);
  assert.equal(listPersistentAcpRuntimes().length, 1);
  assert.equal(calls().filter((c) => c.method === "initialize").length, 1);
  const starts = calls().filter((c) => c.method === "thread/start");
  assert.equal(starts.length, 2);
  for (const { params: p } of starts)
    assert.deepEqual(
      [p.baseInstructions, p.developerInstructions, p.sandbox],
      [base, "policy", "read-only"],
    );
  const catalog = JSON.parse(
    fs.readFileSync(path.join(temp, "agent-homes", "codex-study", "study-models.json"), "utf8"),
  );
  assert.deepEqual(catalog.models, [{ slug: "m", tool_mode: null, apply_patch_tool_type: null }]);
  const turn = calls().find((c) => c.method === "turn/start").params;
  assert.deepEqual(
    [turn.serviceTier, turn.effort, turn.input[1].text, turn.input[2].url, turn.outputSchema],
    ["fast", "low", "[Attachment: f.txt]\na", "data:image/png;base64,YQ==", undefined],
  );
  clearPersistentAcpPoolForTests();
  await runLiveAcpPrompt(prompt("a", "again"));
  clearPersistentAcpPoolForTests();
  process.env.STALE_THREAD = "1";
  await runLiveAcpPrompt(prompt("b", "again"));
  assert.equal(calls().filter((c) => c.method === "thread/resume").length, 2);
  assert.equal(calls().filter((c) => c.method === "thread/start").length, 3);
});

test("interrupt one thread and broker code-lane approvals", async () => {
  const calls = fixture();
  await runLiveAcpPrompt(
    prompt("a", "wait", {
      onThinking: () => {
        assert.ok(cancelLiveAcpPrompt("codex", "a"));
      },
    }),
  );
  await runLiveAcpPrompt({
    ...prompt("b", "allow", {
      onPermissionRequest: (r) => {
        resolveAcpPermissionRequest(r.requestId, "accept");
      },
    }),
    learningMode: "code",
    cwd: temp,
  });
  assert.ok(calls().some((c) => c.method === "turn/interrupt"));
  assert.ok(calls().some((c) => c.id === 999 && c.result.decision === "accept"));
  assert.equal(listPersistentAcpRuntimes().length, 2);
});

test("failed protocol negotiation falls back to multiplexed ACP with isolated wire updates", async () => {
  const calls = fixture();
  process.env.BAD_SCHEMA = "1";
  await Promise.all(
    ["one", "two"].map(async (id) => {
      const seen: string[] = [];
      await runLiveAcpPrompt({
        ...prompt(id, id, {
          onWire: (_, frame) => {
            const m = frame as { method?: string; params?: { update?: { text: string } } };
            if (m.method === "session/update" && m.params?.update) seen.push(m.params.update.text);
          },
        }),
        systemContext: base,
      });
      assert.deepEqual(seen, [id]);
    }),
  );
  assert.equal(calls().filter((c) => c.method === "session/new").length, 2);
  assert.equal(calls().filter((c) => c.method === "initialize").length, 2);
});

test("forced ACP keeps one spare for the next track and skips direct initialization", async () => {
  const calls = fixture();
  process.env.MELLON_CODEX_TRANSPORT = "acp";
  process.env.MELLON_ACP_WARM_SPARE = "1";
  await runLiveAcpPrompt(prompt("one", "first"));
  await probeAcpSessionInfo("codex");
  await runLiveAcpPrompt(prompt("two", "second"));
  await probeAcpSessionInfo("codex");
  const methods = calls().map((c) => c.method);
  assert.equal(methods.filter((m) => m === "initialize").length, 1);
  assert.ok(!methods.includes("model/list"));
  assert.equal(methods.filter((m) => m === "session/new").length, 3);
  assert.deepEqual(
    calls()
      .filter((c) => c.method === "session/prompt")
      .map((c) => c.params.sessionId),
    ["acp-1", "acp-2"],
  );
});
