import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";
import test from "node:test";
import {setImmediate as nextTick} from "node:timers/promises";
import {AcpRpcError, getPersistentAcpRuntime} from "../src/lib/acp/acp-runtime";
import {COPILOT_HOOKS, getCopilotRuntime} from "../src/lib/acp/copilot-module";
import {getWarmAcpSessionsForCwd} from "../src/lib/acp/manager";
import {AcpSessionManager} from "../src/lib/acp/session-manager";

test("a pending Copilot probe shares delayed live options without publishing synthetic defaults", async (t) => {
  const cwd = "/project/delayed";
  const runtime = getCopilotRuntime(cwd);
  t.after(() => runtime.dispose());
  runtime.ensureStarted = async () => {};
  runtime.transport.isAlive = () => true;
  let requests = 0;
  runtime.transport.request = async () => {
    requests++;
    return {result: {sessionId: "one", configOptions: []}};
  };
  const first = runtime.probeSessionInfo();
  await nextTick();
  assert.equal(getWarmAcpSessionsForCwd(cwd).copilot, undefined);
  const second = runtime.probeSessionInfo();
  const configOptions = [{id: "model", currentValue: "live"}, {id: "effort", currentValue: "high"}];
  runtime.handleSessionUpdate({sessionId: "one", update: {sessionUpdate: "config_option_update", configOptions}});
  for (const result of await Promise.all([first, second])) assert.deepEqual(result.configOptions, configOptions);
  assert.deepEqual(getWarmAcpSessionsForCwd(cwd).copilot.configOptions, configOptions);
  assert.equal(requests, 1);
});

test("readProbeInfo resolves immediately when a model config_option_update arrives early and ignores non-model updates", async (t) => {
  const runtime = getCopilotRuntime("/project/early-probe");
  t.after(() => runtime.dispose());
  runtime.ensureStarted = async () => {};
  runtime.transport.isAlive = () => true;
  const timers = [];
  t.after(() => timers.forEach(clearTimeout));
  runtime.transport.request = async () => {
    timers.push(setTimeout(() => {
      runtime.handleSessionUpdate({
        sessionId: "early-1",
        update: {sessionUpdate: "config_option_update", configOptions: [{id: "effort", currentValue: "high"}]},
      });
    }, 5));
    timers.push(setTimeout(() => {
      runtime.handleSessionUpdate({
        sessionId: "early-1",
        update: {
          sessionUpdate: "config_option_update",
          configOptions: [{id: "llm", category: "model", currentValue: "claude-sonnet-4"}],
        },
      });
    }, 15));
    return {result: {sessionId: "early-1", configOptions: []}};
  };
  const t0 = performance.now();
  const info = await runtime.probeSessionInfo();
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 200, `Expected early resolution (<200ms), got ${elapsed.toFixed(1)}ms`);
  assert.deepEqual(info.configOptions, [{id: "llm", category: "model", currentValue: "claude-sonnet-4"}]);
});

test("readProbeInfo skips waiting when a model update arrived before waiting and clears waiter on dispose", async (t) => {
  const runtime = getCopilotRuntime("/project/pre-wait-probe");
  t.after(() => runtime.dispose());
  runtime.transport.isAlive = () => true;
  runtime.ensureSession = async () => {
    const entry = runtime.sessions.registerSession("__probe__", {sessionId: "pre-1", configOptions: []});
    runtime.handleSessionUpdate({
      sessionId: "pre-1",
      update: {sessionUpdate: "config_option_update", configOptions: [{id: "model", currentValue: "gpt-5"}]},
    });
    return entry;
  };
  const t0 = performance.now();
  const info = await runtime.probeSessionInfo();
  assert.ok(performance.now() - t0 < 100);
  assert.deepEqual(info.configOptions, [{id: "model", currentValue: "gpt-5"}]);

  runtime.dispose();
  runtime.transport.isAlive = () => true;
  runtime.ensureSession = async () => runtime.sessions.registerSession("__probe__", {sessionId: "pre-2", configOptions: []});
  const pending = runtime.probeSessionInfo();
  await nextTick();
  const d0 = performance.now();
  runtime.dispose();
  await pending;
  assert.ok(performance.now() - d0 < 100);
  assert.equal(runtime.probeModelWaiter, null);
});

test("alwaysSetModel applies once per session, re-applies on reset/update, and caches -32601 only", async () => {
  const sessions = new AcpSessionManager();
  sessions.registerSession("t1", {
    sessionId: "s1",
    configOptions: [{id: "model", category: "model", currentValue: "auto"}],
  });
  const calls = [];
  let configBehavior = "transient";
  const request = async (method, params) => {
    calls.push([method, params]);
    if (method === "session/set_config_option") {
      if (configBehavior === "transient") return {jsonrpc: "2.0", error: {code: -32603, message: "boom"}};
      if (configBehavior === "timeout") throw new AcpRpcError(method, "timed out");
      if (configBehavior === "unsupported") return {jsonrpc: "2.0", error: {code: -32601, message: "Method not found"}};
      if (configBehavior === "unsupported_throw") throw new AcpRpcError(method, "Method not found", -32601);
    }
    return {jsonrpc: "2.0", result: {}};
  };

  // Transient error & timeout must NOT set setConfigOptionUnsupported.
  await sessions.applyModel("s1", "claude-sonnet-4", request, COPILOT_HOOKS.alwaysSetModel);
  assert.deepEqual(calls.map(([m]) => m), ["session/set_config_option", "session/set_model"]);
  // Turn 2 skips redundant RPCs once applyModel succeeded.
  await sessions.applyModel("s1", "claude-sonnet-4", request, COPILOT_HOOKS.alwaysSetModel);
  assert.equal(calls.length, 2);

  // Non-model or matching config_option_update keeps cache; differing model clears it.
  sessions.handleConfigOptionUpdate("s1", [{id: "effort", currentValue: "high"}]);
  await sessions.applyModel("s1", "claude-sonnet-4", request, COPILOT_HOOKS.alwaysSetModel);
  assert.equal(calls.length, 2);
  sessions.handleConfigOptionUpdate("s1", [{id: "model", category: "model", currentValue: "claude-sonnet-4"}]);
  await sessions.applyModel("s1", "claude-sonnet-4", request, COPILOT_HOOKS.alwaysSetModel);
  assert.equal(calls.length, 2);
  sessions.handleConfigOptionUpdate("s1", [{id: "model", category: "model", currentValue: "gpt-5"}]);
  configBehavior = "timeout";
  calls.length = 0;
  await sessions.applyModel("s1", "claude-sonnet-4", request, COPILOT_HOOKS.alwaysSetModel);
  assert.deepEqual(calls.map(([m]) => m), ["session/set_config_option", "session/set_model"]);

  // -32601 response caches setConfigOptionUnsupported across resetTrack, cleared on resetAll.
  sessions.resetTrack("t1");
  sessions.registerSession("t1", {
    sessionId: "s1",
    configOptions: [{id: "model", category: "model", currentValue: "auto"}],
  });
  configBehavior = "unsupported";
  calls.length = 0;
  await sessions.applyModel("s1", "claude-sonnet-4", request, COPILOT_HOOKS.alwaysSetModel);
  await sessions.applyModel("s1", "claude-sonnet-4", request, COPILOT_HOOKS.alwaysSetModel);
  assert.deepEqual(calls.map(([m]) => m), ["session/set_config_option", "session/set_model"]);

  // resetTrack forces re-apply but preserves setConfigOptionUnsupported.
  sessions.resetTrack("t1");
  sessions.registerSession("t1", {
    sessionId: "s2",
    configOptions: [{id: "model", category: "model", currentValue: "auto"}],
  });
  calls.length = 0;
  await sessions.applyModel("s2", "claude-sonnet-4", request, COPILOT_HOOKS.alwaysSetModel);
  assert.deepEqual(calls.map(([m]) => m), ["session/set_model"]);

  // resetAll clears both appliedModelBySession and setConfigOptionUnsupported.
  sessions.resetAll();
  sessions.registerSession("t1", {
    sessionId: "s3",
    configOptions: [{id: "model", category: "model", currentValue: "auto"}],
  });
  configBehavior = "unsupported_throw";
  calls.length = 0;
  await sessions.applyModel("s3", "claude-sonnet-4", request, COPILOT_HOOKS.alwaysSetModel);
  assert.deepEqual(calls.map(([m]) => m), ["session/set_config_option", "session/set_model"]);
  calls.length = 0;
  await sessions.applyModel("s3", "gpt-5", request, COPILOT_HOOKS.alwaysSetModel);
  assert.deepEqual(calls.map(([m]) => m), ["session/set_model"]);
});

test("Copilot -32603 lost-session recovery re-applies the selected model", async (t) => {
  const runtime = getCopilotRuntime("/project/copilot-recovery");
  t.after(() => runtime.dispose());
  runtime.ensureStarted = async () => {};
  runtime.transport.isAlive = () => true;
  const calls = [];
  let sessionCount = 0;
  let failedOnce = false;
  runtime.transport.request = async (method, params) => {
    calls.push([method, params]);
    if (method === "session/new") {
      sessionCount++;
      return {result: {sessionId: `c-${sessionCount}`, configOptions: [{id: "model", category: "model", currentValue: "auto"}]}};
    }
    if (method === "session/set_config_option") {
      throw new AcpRpcError(method, "Method not found", -32601);
    }
    if (method === "session/prompt" && !failedOnce) {
      failedOnce = true;
      throw new AcpRpcError(method, "session event delivery failed: session not found: c-1", -32603);
    }
    return {result: {}};
  };

  await runtime.runPrompt({
    trackId: "t1",
    prompt: "hello",
    sessionMode: "default",
    model: "claude-sonnet-4",
    callbacks: {onWire() {}, onDone() {}, onError: assert.fail},
  });
  assert.deepEqual(calls.map(([m]) => m), [
    "session/new",
    "session/set_config_option",
    "session/set_model",
    "session/prompt",
    "session/new",
    "session/set_config_option",
    "session/set_model",
    "session/prompt",
  ]);
  calls.length = 0;
  await runtime.runPrompt({
    trackId: "t1",
    prompt: "follow-up",
    sessionMode: "default",
    model: "claude-sonnet-4",
    callbacks: {onWire() {}, onDone() {}, onError: assert.fail},
  });
  assert.deepEqual(calls.map(([m]) => m), ["session/prompt"]);
});

test("adoption during session/new shares the pending probe and preserves inspector order once", async (t) => {
  const cwd = "/project/adoption";
  const get = (track, dir = cwd) => getPersistentAcpRuntime("agy", dir, {}, track);
  const runtime = get();
  t.after(() => runtime.dispose());
  runtime.ensureStarted = async () => {};
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  runtime.transport.request = async (method) => {
    runtime.emitWire("out", {method});
    if (method === "session/new") await gate;
    runtime.emitWire("in", {method});
    return {result: {sessionId: "one", configOptions: [{id: "model"}]}};
  };
  const probe = runtime.probeSessionInfo();
  await nextTick();
  const frames = [];
  const prompt = () => get("first").runPrompt({
    trackId: "first", prompt: "test", sessionMode: "default",
    callbacks: {
      onWire: (dir, data) => frames.push([dir, data.method]),
      onDone() {},
      onError: assert.fail,
    },
  });
  const turn = prompt();
  assert.equal(get(), runtime);
  assert.equal(get("first"), runtime);
  assert.equal(get("second"), runtime);
  assert.notEqual(get("first", "/other"), runtime);
  release();
  await Promise.all([turn, probe]);
  await prompt();
  assert.deepEqual(frames, [
    ["out", "session/new"], ["in", "session/new"],
    ["out", "session/prompt"], ["in", "session/prompt"],
    ["out", "session/prompt"], ["in", "session/prompt"],
  ]);
});
