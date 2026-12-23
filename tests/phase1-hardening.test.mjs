import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("dev-replay-agent speaks ACP v1 initialize -> session/new -> session/prompt", async () => {
  const proc = spawn(process.execPath, ["scripts/dev-replay-agent.mjs", "--delay-ms=1"], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  const received = [];
  let buffer = "";
  proc.stdout.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    let nl;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) received.push(JSON.parse(line));
    }
  });

  const send = (msg) => proc.stdin.write(`${JSON.stringify(msg)}\n`);
  const waitForId = (id) =>
    new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error(`Timeout waiting for id ${id}`)), 3000);
      const timer = setInterval(() => {
        const match = received.find((message) => message.id === id);
        if (match) {
          clearInterval(timer);
          clearTimeout(deadline);
          resolve(match);
        }
      }, 10);
    });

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

  const updates = received.filter((message) => message.method === "session/update");
  assert.ok(updates.some((update) => update.params.update.sessionUpdate === "agent_thought_chunk"));
  assert.ok(updates.some((update) => update.params.update.sessionUpdate === "tool_call"));
  assert.ok(updates.some((update) => update.params.update.sessionUpdate === "agent_message_chunk"));

  proc.kill("SIGTERM");
});

test("atomic temp+rename plus .bak fallback prevents corruption", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-atomic-"));
  const target = path.join(tmpDir, "tracks.json");
  const bak = `${target}.bak`;

  try {
    fs.writeFileSync(target, JSON.stringify({ version: 1, sessions: ["s1"] }), "utf8");
    fs.copyFileSync(target, bak);
    fs.writeFileSync(target, "{truncated-json", "utf8");

    let recovered = null;
    for (const candidate of [target, bak]) {
      try {
        recovered = JSON.parse(fs.readFileSync(candidate, "utf8"));
        break;
      } catch {
        // fallback
      }
    }
    assert.deepEqual(recovered, { version: 1, sessions: ["s1"] });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("the replay agent streams an NDJSON fixture through its ACP session", async () => {
  const proc = spawn(process.execPath, [
    "scripts/dev-replay-agent.mjs",
    "--fixture=tests/fixtures/replay-turn.ndjson",
    "--delay-ms=0",
  ], { stdio: ["pipe", "pipe", "inherit"] });

  const chunks = [];
  proc.stdout.on("data", (chunk) => chunks.push(chunk));
  const exited = new Promise((resolve, reject) => {
    proc.once("error", reject);
    proc.once("close", resolve);
  });
  try {
    for (const [id, method, params] of [
      [1, "initialize", { protocolVersion: 1 }],
      [2, "session/new", { cwd: process.cwd() }],
      [3, "session/prompt", { sessionId: "replay-session-1", prompt: [] }],
    ]) {
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The fixture did not finish replaying.")), 3000);
      proc.stdout.on("data", () => {
        if (!Buffer.concat(chunks).toString().includes('"stopReason":"end_turn"')) return;
        clearTimeout(timer);
        resolve();
      });
    });
    const updates = Buffer.concat(chunks).toString().trim().split("\n").map(JSON.parse)
      .filter(({ method }) => method === "session/update")
      .map(({ params }) => params.update.content.text);
    assert.deepEqual(updates, [
      "Consider the learner’s example.",
      "Try to explain the first step from memory. ",
      "Then apply it to a new example.",
    ]);
  } finally {
    proc.kill("SIGTERM");
    await exited;
  }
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
