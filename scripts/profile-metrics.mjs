#!/usr/bin/env node
/**
 * Startup / TTFT / memory profiler for the built Mellon standalone server.
 * Requires `pnpm build` first. Spins up a local mock Ollama endpoint, starts
 * `.next/standalone/server.js`, measures boot + page TTFB, runs one streaming
 * turn (/api/acp/stream) and reports TTFT, total turn latency, and RSS.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const root = process.cwd();
const serverEntry = path.join(root, ".next", "standalone", "server.js");
if (!fs.existsSync(serverEntry)) {
  console.error("Missing .next/standalone/server.js — run `pnpm build` first.");
  process.exit(1);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function startMockOllama(port) {
  const server = http.createServer((req, res) => {
    if (req.url === "/api/tags") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ models: [{ name: "mock-tutor" }] }));
      return;
    }
    if (req.url === "/api/chat" && req.method === "POST") {
      req.resume();
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      const chunks = ["Hello ", "from ", "the ", "probe."];
      let i = 0;
      const send = () => {
        if (res.destroyed) return;
        if (i < chunks.length) {
          res.write(
            JSON.stringify({
              message: { content: chunks[i] },
              done: false,
            }) + "\n",
          );
          i += 1;
          setTimeout(send, 40);
        } else {
          res.write(
            JSON.stringify({
              done: true,
              prompt_eval_count: 12,
              eval_count: 8,
            }) + "\n",
          );
          res.end();
        }
      };
      setTimeout(send, 80);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

async function waitForServer(url, child, timeoutMs = 30_000) {
  const started = performance.now();
  let lastErr = "";
  while (performance.now() - started < timeoutMs) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}) ${lastErr}`);
    try {
      const res = await fetch(url);
      if (res.ok) return performance.now() - started;
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr}`);
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-profile-"));
  const mockPort = await freePort();
  const mock = await startMockOllama(mockPort);
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const sessionToken = randomBytes(24).toString("hex");
  const child = spawn(process.execPath, [serverEntry], {
    cwd: path.join(root, ".next", "standalone"),
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      MELLON_HOME: tmpRoot,
      MELLON_SESSION_TOKEN: sessionToken,
      MELLON_SECRETS_DIR: path.join(tmpRoot, "secrets"),
      MELLON_LOG_DIR: path.join(tmpRoot, "logs"),
      MELLON_SECRET_BACKEND: "file",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  child.stdout.on("data", (c) => (serverLog += c.toString()));
  child.stderr.on("data", (c) => (serverLog += c.toString()));

  const results = {};
  try {
    results.startupMs = Math.round(await waitForServer(`${baseUrl}/`, child));
    const pageStart = performance.now();
    const pageRes = await fetch(`${baseUrl}/`);
    await pageRes.text();
    results.pageResponseMs = Math.round(performance.now() - pageStart);

    const turnId = `profile-${Date.now()}`;
    const turnStart = performance.now();
    const turnRes = await fetch(`${baseUrl}/api/acp/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-mellon-token": sessionToken },
      body: JSON.stringify({
        turnId,
        trackId: turnId,
        agentId: "local",
        prompt: "Profile this turn",
        learningMode: "explain",
        sessionMode: "plan",
        providerConfig: {
          preset: "ollama",
          label: "Ollama (local)",
          standard: "ollama",
          baseUrl: `http://127.0.0.1:${mockPort}`,
          customModel: "mock-tutor",
        },
      }),
    });
    if (!turnRes.ok || !turnRes.body) {
      throw new Error(`stream failed: HTTP ${turnRes.status} ${await turnRes.text()}`);
    }
    let ttftMs = null;
    let firstByteMs = null;
    const reader = turnRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const doneRef = { value: false };
    const hardStop = setTimeout(() => reader.cancel().catch(() => {}), 20_000);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const now = performance.now();
      if (firstByteMs === null) firstByteMs = Math.round(now - turnStart);
      buffer += decoder.decode(value, { stream: true });
      if (ttftMs === null && /event: delta/.test(buffer)) {
        ttftMs = Math.round(now - turnStart);
      }
      if (/event: done/.test(buffer)) {
        doneRef.value = true;
        await reader.cancel().catch(() => {});
        break;
      }
    }
    clearTimeout(hardStop);
    results.turnFirstByteMs = firstByteMs;
    results.turnTtftMs = ttftMs;
    results.turnTotalMs = Math.round(performance.now() - turnStart);
    results.turnDone = doneRef.value;

    const diagRes = await fetch(`${baseUrl}/api/diagnostics`, { headers: { "x-mellon-token": sessionToken } });
    const diag = await diagRes.json();
    results.rssMb = Math.round((diag.snapshot.memory.rssBytes / 1024 / 1024) * 10) / 10;
    results.heapUsedMb =
      Math.round((diag.snapshot.memory.heapUsedBytes / 1024 / 1024) * 10) / 10;
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 3000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    mock.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  console.log(JSON.stringify(results, null, 2));
  if (!results.turnDone) {
    console.error("Profile turn did not complete. Server log:\n" + serverLog.slice(-2000));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
