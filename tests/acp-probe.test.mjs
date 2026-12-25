import assert from "node:assert/strict";
import test from "node:test";
import {setImmediate as nextTick} from "node:timers/promises";
import {getPersistentAcpRuntime} from "../src/lib/acp/acp-runtime";
import {getCopilotRuntime} from "../src/lib/acp/copilot-module";
import {getWarmAcpSessionsForCwd} from "../src/lib/acp/manager";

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
  assert.notEqual(get("second"), runtime);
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
