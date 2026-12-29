import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import test from "node:test";

async function runReplayAgent(signal, extraArgs, run) {
  const proc = spawn(process.execPath, ["scripts/dev-replay-agent.mjs", "--delay-ms=0", ...extraArgs], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const exited = once(proc, "close");
  const lines = readline.createInterface({ input: proc.stdout });
  const iterator = lines[Symbol.asyncIterator]();
  const messages = [];
  const stop = () => proc.kill();
  signal.addEventListener("abort", stop, { once: true });

  const send = (msg) => proc.stdin.write(`${JSON.stringify(msg)}\n`);
  const waitForId = async (id) => {
    while (true) {
      const { value: line, done } = await iterator.next();
      if (done) break;
      if (!line.trim()) continue;
      const message = JSON.parse(line);
      messages.push(message);
      if (message.id === id) return message;
    }
    throw new Error(`Replay agent closed before responding to request ${id}`);
  };

  try {
    await Promise.race([
      run({ send, waitForId, messages }),
      exited.then(([code, exitSignal]) => {
        throw new Error(`Replay agent exited early (${exitSignal ?? code})`);
      }),
    ]);
  } finally {
    signal.removeEventListener("abort", stop);
    lines.close();
    stop();
    await exited;
  }
}

test("dev-replay-agent speaks ACP v1 and replays NDJSON fixtures", { timeout: 15_000 }, async (t) => {
  await runReplayAgent(t.signal, [], async ({ send, waitForId, messages }) => {
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1 } });
    const initRes = await waitForId(1);
    assert.equal(initRes.result.protocolVersion, 1);
    assert.equal(initRes.result.agentInfo.name, "mellon-replay-agent");

    send({ jsonrpc: "2.0", id: 2, method: "session/new", params: { cwd: process.cwd() } });
    const sessionRes = await waitForId(2);
    assert.ok(sessionRes.result.sessionId.startsWith("replay-session-"));

    send({
      jsonrpc: "2.0",
      id: 3,
      method: "session/prompt",
      params: {
        sessionId: sessionRes.result.sessionId,
        prompt: [{ type: "text", text: "/quiz atomic writes" }],
      },
    });
    const promptRes = await waitForId(3);
    assert.equal(promptRes.result.stopReason, "end_turn");
    assert.ok(promptRes.result.usage.totalTokens > 0);

    const updates = messages.filter((message) => message.method === "session/update");
    assert.ok(updates.some((update) => update.params.update.sessionUpdate === "agent_thought_chunk"));
    assert.ok(updates.some((update) => update.params.update.sessionUpdate === "tool_call"));
    assert.ok(updates.some((update) => update.params.update.sessionUpdate === "agent_message_chunk"));
  });

  await runReplayAgent(t.signal, ["--fixture=tests/fixtures/replay-turn.ndjson"], async ({ send, waitForId, messages }) => {
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1 } });
    send({ jsonrpc: "2.0", id: 2, method: "session/new", params: { cwd: process.cwd() } });
    send({ jsonrpc: "2.0", id: 3, method: "session/prompt", params: { sessionId: "replay-session-1", prompt: [] } });
    const promptRes = await waitForId(3);
    assert.equal(promptRes.result.stopReason, "end_turn");
    const updates = messages
      .filter(({ method }) => method === "session/update")
      .map(({ params }) => params.update.content.text);
    assert.deepEqual(updates, [
      "Consider the learner’s example.",
      "Try to explain the first step from memory. ",
      "Then apply it to a new example.",
    ]);
  });
});

test("workspace transfer copies study files into a fresh directory and leaves credentials behind", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-transfer-test-"));
  const source = path.join(root, "source");
  const target = path.join(root, "target");
  const archive = path.join(root, "workspace.json");
  const run = async (...args) => {
    const env = { ...process.env };
    delete env.MELLON_DB_PATH;
    const proc = spawn(process.execPath, ["scripts/transfer-workspace.mjs", ...args], {
      env,
      stdio: ["ignore", "ignore", "pipe"],
    });
    return new Promise((resolve, reject) => {
      proc.once("error", reject);
      proc.once("close", resolve);
    });
  };
  try {
    fs.mkdirSync(path.join(source, "notes"), { recursive: true });
    fs.writeFileSync(path.join(source, "notes", "study.md"), "# Retrieval practice");
    fs.writeFileSync(path.join(source, "profile.json"), '{"version":1}');
    fs.writeFileSync(path.join(source, "api-keys.json"), "private");
    assert.equal(await run("export", source, archive), 0);
    assert.equal(await run("import", archive, target), 0);
    assert.equal(fs.readFileSync(path.join(target, "notes", "study.md"), "utf8"), "# Retrieval practice");
    assert.equal(fs.existsSync(path.join(target, "api-keys.json")), false);
    assert.equal(await run("import", archive, target), 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
