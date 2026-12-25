#!/usr/bin/env node
/**
 * Deterministic correctness capture & verification harness across all 5 core
 * Mellon study modes (/explain, /plan, /feynman, /quiz, /code) using the
 * deterministic ACP v1 replay agent (`scripts/dev-replay-agent.mjs --delay-ms=0`).
 *
 * Verifies exact match on:
 *   1. ACP v1 JSON-RPC wire frames (out + in, sequence and payloads)
 *   2. SSE event state transitions (session, thinking, tool, delta, usage, done)
 *   3. Accumulated markdown and rendered DOM output in Chromium
 *
 * Usage:
 *   node bench/verify-study-session.mjs --record   # capture golden baseline
 *   node bench/verify-study-session.mjs            # verify against golden
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";

const ROOT = process.cwd();
const SERVER_ENTRY = path.join(ROOT, ".next", "standalone", "server.js");
const REPLAY_AGENT = path.join(ROOT, "scripts", "dev-replay-agent.mjs");
const GOLDEN_PATH = path.join(ROOT, "bench", "golden-study-session.json");
const RECORD_MODE = process.argv.includes("--record");
const SKIP_DOM = process.argv.includes("--skip-dom");

const STUDY_TURNS = [
  {
    id: "turn-explain",
    learningMode: "explain",
    sessionMode: "plan",
    prompt: "/explain How do hash tables resolve collisions?",
  },
  {
    id: "turn-plan",
    learningMode: "plan",
    sessionMode: "plan",
    prompt: "/plan Build a first-principles roadmap for Raft consensus",
  },
  {
    id: "turn-feynman",
    learningMode: "feynman",
    sessionMode: "default",
    prompt: "/feynman Virtual memory maps virtual pages to physical frames via page tables",
  },
  {
    id: "turn-quiz",
    learningMode: "quiz",
    sessionMode: "plan",
    prompt: "/quiz Test me on atomic file writes",
  },
  {
    id: "turn-code",
    learningMode: "code",
    sessionMode: "accept-edits",
    prompt: "/code Show a minimal ring buffer with a TODO invariant",
  },
];

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, child, timeoutMs = 30_000) {
  const started = performance.now();
  while (performance.now() - started < timeoutMs) {
    if (child.exitCode !== null) {
      throw new Error(`Standalone server exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function normalizeWirePayload(payload, cwd) {
  if (payload === null || payload === undefined) return payload;
  const raw = JSON.stringify(payload);
  // Normalize temp cwd path and volatile session/request ids if needed while
  // keeping exact JSON-RPC structure, methods, protocolVersion, and prompt text.
  const normalized = raw.replaceAll(cwd, "<CWD>");
  const parsed = JSON.parse(normalized);
  return parsed;
}

async function runSseTurn(baseUrl, token, trackId, spec, cwd) {
  const res = await fetch(`${baseUrl}/api/acp/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-mellon-token": token,
    },
    body: JSON.stringify({
      turnId: spec.id,
      trackId,
      agentId: "agy",
      prompt: spec.prompt,
      learningMode: spec.learningMode,
      sessionMode: spec.sessionMode,
      model: "replay-deterministic-v1",
      cwd,
    }),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Turn ${spec.id} failed: HTTP ${res.status} ${await res.text()}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const transitions = [];
  const wireFrames = [];
  const thinking = [];
  const tools = [];
  let markdown = "";
  let sessionInfo = null;
  let usage = null;
  let donePayload = null;

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      let eventName = "";
      let dataStr = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!eventName || !dataStr) continue;
      const data = JSON.parse(dataStr);
      if (eventName === "wire") {
        wireFrames.push({
          direction: data.direction,
          payload: normalizeWirePayload(data.payload, cwd),
        });
      } else {
        transitions.push(eventName);
        if (eventName === "session") sessionInfo = data;
        else if (eventName === "thinking") thinking.push(data);
        else if (eventName === "tool") tools.push(data);
        else if (eventName === "delta") markdown += data.text || "";
        else if (eventName === "usage") usage = data;
        else if (eventName === "done") donePayload = data;
        else if (eventName === "error") {
          throw new Error(`Turn ${spec.id} emitted error event: ${JSON.stringify(data)}`);
        }
      }
    }
  }

  return {
    id: spec.id,
    learningMode: spec.learningMode,
    sessionMode: spec.sessionMode,
    transitions,
    wireFrames,
    sessionInfo,
    thinking,
    tools,
    markdown,
    usage,
    donePayload,
  };
}

async function captureRenderedMarkdownDom(baseUrl, token, turns) {
  const browser = await chromium.launch({
    executablePath: fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const context = await browser.newContext();
    await context.addCookies([
      {
        name: "mellon_session",
        value: token,
        url: baseUrl,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    const page = await context.newPage();

    // Seed workspace via SQLite API with the completed turns so we render the exact markdown
    // produced by all 5 modes through Mellon's real MarkdownRenderer + KaTeX + highlight.js.
    const workspacePayload = {
      sessions: [
        {
          id: "track-verify",
          title: "Study Verification Track",
          agentId: "agy",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      activeSessionId: "track-verify",
      turnsByTrack: {
        "track-verify": turns.map((t) => ({
          id: t.id,
          role: "assistant",
          agentId: "agy",
          model: "replay-deterministic-v1",
          sessionMode: t.sessionMode,
          learningMode: t.learningMode,
          prompt: STUDY_TURNS.find((s) => s.id === t.id).prompt,
          createdAt: "2026-01-01T00:00:00.000Z",
          elapsedSeconds: 0.1,
          isStreaming: false,
          thinkingSteps: t.thinking.map((th) => ({ ...th, status: "done" })),
          toolCalls: t.tools,
          answerMarkdown: t.markdown,
          sources: [],
          followUps: [],
          contextChunks: [],
          rawWireEvents: [],
        })),
      },
      selectedModels: { agy: "replay-deterministic-v1" },
      selectedEfforts: {},
      showCalibration: false,
    };

    const saveRes = await fetch(`${baseUrl}/api/workspace`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-mellon-token": token,
      },
      body: JSON.stringify(workspacePayload),
    });
    if (!saveRes.ok) {
      throw new Error(`Failed to seed workspace for DOM render check: HTTP ${saveRes.status}`);
    }

    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#turn-turn-code h3", { timeout: 20_000 });
    // Wait for dynamic MathMarkdownBlock / KaTeX to render inside every turn.
    await page.waitForFunction(
      () => document.querySelectorAll("article[id^='turn-'] .katex").length >= 5,
      { timeout: 15_000 },
    );

    const rendered = await page.evaluate(() => {
      const articles = Array.from(document.querySelectorAll("article[id^='turn-']"));
      return articles.map((el) => ({
        id: el.id,
        headings: Array.from(el.querySelectorAll("h3")).map((h) => h.textContent?.trim() ?? ""),
        katexCount: el.querySelectorAll(".katex").length,
        codeBlocks: Array.from(el.querySelectorAll("pre code")).map((c) => c.textContent?.trim() ?? ""),
        hasConceptsFenceVisible: (el.textContent || "").includes("```concepts"),
      }));
    });
    return rendered;
  } finally {
    await browser.close();
  }
}

async function main() {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error("Missing .next/standalone/server.js — run `pnpm build` first.");
  }
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-verify-"));
  const projectDir = path.join(tmpRoot, "project");
  fs.mkdirSync(projectDir, { recursive: true });
  const acpConfigPath = path.join(tmpRoot, "acp.config.json");
  fs.writeFileSync(
    acpConfigPath,
    JSON.stringify({
      defaultAgent: "agy",
      agents: {
        agy: {
          command: process.execPath,
          args: [REPLAY_AGENT, "--delay-ms=0"],
        },
      },
    }),
  );
  // Mark onboarding complete so browser DOM verification doesn't pop modal over feed
  fs.writeFileSync(
    path.join(tmpRoot, "profile.json"),
    JSON.stringify({
      version: 1,
      onboardingCompleted: true,
      background: "Systems engineer",
      goals: "Performance verification",
      defaultMode: "explain",
    }),
  );

  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const token = randomBytes(24).toString("hex");
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: path.join(ROOT, ".next", "standalone"),
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      MELLON_HOME: tmpRoot,
      MELLON_ACP_CONFIG: acpConfigPath,
      MELLON_SESSION_TOKEN: token,
      MELLON_SECRETS_DIR: path.join(tmpRoot, "secrets"),
      MELLON_LOG_DIR: path.join(tmpRoot, "logs"),
      MELLON_SECRET_BACKEND: "file",
      ACP_DEFAULT_CWD: projectDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let logs = "";
  child.stdout.on("data", (c) => (logs += c.toString()));
  child.stderr.on("data", (c) => (logs += c.toString()));

  try {
    await waitForServer(`${baseUrl}/`, child);
    // Register project directory via official API
    const regRes = await fetch(`${baseUrl}/api/projects/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-mellon-token": token },
      body: JSON.stringify({ path: projectDir }),
    });
    assert.equal(regRes.ok, true, `Failed to register project dir: ${regRes.status}`);

    // Probe status and models first, just like the UI does on boot
    const statusRes = await fetch(`${baseUrl}/api/acp/status`, {
      headers: { "x-mellon-token": token },
    });
    assert.equal(statusRes.ok, true);
    const statusJson = await statusRes.json();
    const agyStatus = statusJson.agents.find((a) => a.id === "agy");
    assert.equal(agyStatus?.installed, true, "Replay agy agent must be detected as installed");

    const probeRes = await fetch(
      `${baseUrl}/api/acp/models?agentId=agy&cwd=${encodeURIComponent(projectDir)}`,
      { headers: { "x-mellon-token": token } },
    );
    assert.equal(probeRes.ok, true);
    const probeJson = await probeRes.json();

    const turns = [];
    for (const spec of STUDY_TURNS) {
      const turnResult = await runSseTurn(baseUrl, token, "track-verify", spec, projectDir);
      turns.push(turnResult);
    }

    const renderedDom = SKIP_DOM ? null : await captureRenderedMarkdownDom(baseUrl, token, turns);

    const snapshot = {
      schemaVersion: 1,
      probeSession: {
        configOptions: probeJson.session?.configOptions,
        currentModeId: probeJson.session?.currentModeId,
        availableModes: probeJson.session?.availableModes,
      },
      turns,
      renderedDom,
    };

    if (RECORD_MODE) {
      fs.mkdirSync(path.dirname(GOLDEN_PATH), { recursive: true });
      fs.writeFileSync(GOLDEN_PATH, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
      console.log(`[verify] Recorded golden study session transcript to ${path.relative(ROOT, GOLDEN_PATH)}`);
      console.log(`[verify] Modes verified: ${turns.map((t) => t.learningMode).join(", ")}`);
      console.log(`[verify] Total ACP wire frames: ${turns.reduce((n, t) => n + t.wireFrames.length, 0)}`);
    } else {
      if (!fs.existsSync(GOLDEN_PATH)) {
        throw new Error(`Missing golden file ${GOLDEN_PATH}. Run with --record first.`);
      }
      const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, "utf8"));
      assert.deepStrictEqual(snapshot.probeSession, golden.probeSession, "Probe session info mismatch");
      assert.equal(snapshot.turns.length, golden.turns.length, "Turn count mismatch");
      for (let i = 0; i < golden.turns.length; i += 1) {
        const actual = snapshot.turns[i];
        const expected = golden.turns[i];
        assert.deepStrictEqual(actual.transitions, expected.transitions, `Transitions mismatch on ${expected.id}`);
        assert.deepStrictEqual(actual.wireFrames, expected.wireFrames, `ACP wire frames mismatch on ${expected.id}`);
        assert.deepStrictEqual(actual.thinking, expected.thinking, `Thinking mismatch on ${expected.id}`);
        assert.deepStrictEqual(actual.tools, expected.tools, `Tools mismatch on ${expected.id}`);
        assert.strictEqual(actual.markdown, expected.markdown, `Markdown mismatch on ${expected.id}`);
        assert.deepStrictEqual(actual.usage, expected.usage, `Usage mismatch on ${expected.id}`);
        assert.deepStrictEqual(actual.donePayload, expected.donePayload, `Done payload mismatch on ${expected.id}`);
      }
      if (!SKIP_DOM && golden.renderedDom) {
        assert.deepStrictEqual(snapshot.renderedDom, golden.renderedDom, "Rendered DOM mismatch");
      }
      console.log(`[verify] PASS — exact match across all 5 modes (/explain, /plan, /feynman, /quiz, /code), ACP v1 wire frames, state transitions, and rendered markdown.`);
    }
  } catch (err) {
    console.error("[verify] FAILED:", err);
    if (logs) console.error("[verify] Server logs tail:\n" + logs.slice(-2000));
    process.exitCode = 1;
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 2000);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
