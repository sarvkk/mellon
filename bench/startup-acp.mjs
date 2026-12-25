#!/usr/bin/env node
/**
 * Reproducible cold-startup and ACP v1 initialization benchmark for Mellon.
 *
 * Measures across N>=10 cold runs (fresh MELLON_HOME, fresh processes each run):
 *   1. Server + ACP v1 Handshake + First Stream Turn (standalone server)
 *      - serverReadyMs (spawn -> HTTP 200 on /)
 *      - acpStatusMs (cold GET /api/acp/status)
 *      - acpProbeMs (cold GET /api/acp/models -> ACP spawn + initialize + session/new)
 *      - firstTurnTtftMs (cold POST /api/acp/stream -> first delta)
 *      - firstTurnTotalMs (cold POST /api/acp/stream -> done)
 *      - serverToReadyToStreamMs (spawn -> status + probe complete)
 *      - serverToFirstDeltaMs (spawn -> first streamed delta)
 *      - bridge peak RSS (VmHWM) and heapUsed
 *   2. Web Cold Launch -> First-Render TTI -> ACP Ready-to-Stream Workspace (Chromium)
 *      - webBootToHydratedMs (server spawn -> PromptBar visible & enabled)
 *      - webBootToAcpReadyMs (server spawn -> ACP handshake complete, model picker ready)
 *      - webPageNavToAcpReadyMs (page.goto -> ACP model picker ready)
 *      - webPromptToFirstRenderMs (submit prompt -> markdown rendered in DOM)
 *      - renderer + bridge peak RSS
 *   3. Electron Cold Launch (via electron/launch.cjs under xvfb-run on Linux)
 *      - electronColdLaunchMs (spawn -> [mellon-smoke] window-ready)
 *      - electron main + renderer + bridge peak RSS (VmHWM sampled before quit)
 *
 * Usage:
 *   node bench/startup-acp.mjs [--runs=10] [--suite=all|server|web|electron] [--json=out.json]
 */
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
const ELECTRON_LAUNCHER = path.join(ROOT, "electron", "launch.cjs");

function argValue(prefix, fallback) {
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const RUNS = Math.max(1, Number(argValue("--runs=", "10")) || 10);
const SUITE = argValue("--suite=", "all");
const JSON_OUT = argValue("--json=", "");
const CPU_PROF_DIR = argValue("--cpu-prof-dir=", "");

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

function readProcMemoryKb(pid) {
  if (!pid) return null;
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, "utf8");
    const hwmMatch = status.match(/^VmHWM:\s+(\d+)\s+kB/m);
    const rssMatch = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
    return {
      peakRssMb: hwmMatch ? Number(hwmMatch[1]) / 1024 : rssMatch ? Number(rssMatch[1]) / 1024 : 0,
      rssMb: rssMatch ? Number(rssMatch[1]) / 1024 : 0,
    };
  } catch {
    return null;
  }
}

function listDescendantPids(rootPid) {
  const result = new Map();
  try {
    const entries = fs.readdirSync("/proc");
    const childrenByParent = new Map();
    const cmdByPid = new Map();
    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number(entry);
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
        const closeParen = stat.lastIndexOf(")");
        const rest = stat.slice(closeParen + 2).split(" ");
        const ppid = Number(rest[1]);
        if (!childrenByParent.has(ppid)) childrenByParent.set(ppid, []);
        childrenByParent.get(ppid).push(pid);
        const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ").trim();
        cmdByPid.set(pid, cmdline);
      } catch {
        // process exited
      }
    }
    const queue = [rootPid];
    while (queue.length > 0) {
      const pid = queue.shift();
      if (result.has(pid)) continue;
      const mem = readProcMemoryKb(pid);
      if (mem) {
        result.set(pid, { pid, cmd: cmdByPid.get(pid) || "", ...mem });
      }
      for (const child of childrenByParent.get(pid) || []) {
        queue.push(child);
      }
    }
  } catch {
    // non-linux fallback
  }
  return Array.from(result.values());
}

function summarize(values) {
  const valid = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const pct = (p) => {
    const idx = (valid.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return valid[lo];
    return valid[lo] + (valid[hi] - valid[lo]) * (idx - lo);
  };
  const round = (n) => Math.round(n * 10) / 10;
  const p25 = pct(0.25);
  const p50 = pct(0.5);
  const p75 = pct(0.75);
  const p95 = pct(0.95);
  return {
    n: valid.length,
    median: round(p50),
    p95: round(p95),
    iqr: round(p75 - p25),
    min: round(valid[0]),
    max: round(valid[valid.length - 1]),
  };
}

function makeTempEnv() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-bench-"));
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
  fs.writeFileSync(
    path.join(tmpRoot, "profile.json"),
    JSON.stringify({
      version: 1,
      onboardingCompleted: true,
      background: "Systems engineer",
      goals: "Benchmark",
      defaultMode: "explain",
    }),
  );
  return { tmpRoot, projectDir, acpConfigPath };
}

async function waitForHttpOk(url, child, timeoutMs = 30_000) {
  const started = performance.now();
  while (performance.now() - started < timeoutMs) {
    if (child && child.exitCode !== null) {
      throw new Error(`Process exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return performance.now() - started;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function killChild(child) {
  if (!child || child.exitCode !== null) return;
  try {
    child.kill("SIGTERM");
  } catch {
    // ignore
  }
  await new Promise((resolve) => {
    const t = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      resolve();
    }, 2500);
    child.once("exit", () => {
      clearTimeout(t);
      resolve();
    });
  });
}

async function runServerAcpOnce(runIdx) {
  const { tmpRoot, projectDir, acpConfigPath } = makeTempEnv();
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const token = randomBytes(24).toString("hex");
  const nodeArgs = [];
  if (CPU_PROF_DIR && runIdx === 0) {
    fs.mkdirSync(CPU_PROF_DIR, { recursive: true });
    nodeArgs.push(`--cpu-prof`, `--cpu-prof-dir=${CPU_PROF_DIR}`);
  }
  nodeArgs.push(SERVER_ENTRY);

  const t0 = performance.now();
  const child = spawn(process.execPath, nodeArgs, {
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

  try {
    await waitForHttpOk(`${baseUrl}/`, child);
    const serverReadyMs = performance.now() - t0;

    // Simulate the initial workspace hydration calls fired in parallel on boot
    const bootApiStart = performance.now();
    const [statusRes, profileRes, graphRes, wsRes] = await Promise.all([
      fetch(`${baseUrl}/api/acp/status`, { headers: { "x-mellon-token": token } }),
      fetch(`${baseUrl}/api/profile`, { headers: { "x-mellon-token": token } }),
      fetch(`${baseUrl}/api/knowledge-graph`, { headers: { "x-mellon-token": token } }),
      fetch(`${baseUrl}/api/workspace`, { headers: { "x-mellon-token": token } }),
    ]);
    await Promise.all([statusRes.json(), profileRes.json(), graphRes.json(), wsRes.json()]);
    const acpStatusMs = performance.now() - bootApiStart;

    // Cold ACP v1 handshake (/api/acp/models)
    const probeStart = performance.now();
    const probeRes = await fetch(`${baseUrl}/api/acp/models?agentId=agy`, {
      headers: { "x-mellon-token": token },
    });
    if (!probeRes.ok) throw new Error(`Probe failed: HTTP ${probeRes.status}`);
    await probeRes.json();
    const acpProbeMs = performance.now() - probeStart;
    const serverToReadyToStreamMs = performance.now() - t0;

    // First study prompt (/api/acp/stream)
    const turnStart = performance.now();
    const streamRes = await fetch(`${baseUrl}/api/acp/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-mellon-token": token,
      },
      body: JSON.stringify({
        turnId: `bench-turn-${runIdx}`,
        trackId: "track-bench-1",
        agentId: "agy",
        prompt: "/explain Why do hash tables resize?",
        learningMode: "explain",
        sessionMode: "plan",
        model: "replay-deterministic-v1",
      }),
    });
    if (!streamRes.ok || !streamRes.body) {
      throw new Error(`Stream failed: HTTP ${streamRes.status}`);
    }
    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let firstTurnTtftMs = null;
    let firstWireMs = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const now = performance.now();
      buf += decoder.decode(value, { stream: true });
      if (firstWireMs === null && buf.includes("event: wire")) {
        firstWireMs = now - turnStart;
      }
      if (firstTurnTtftMs === null && buf.includes("event: delta")) {
        firstTurnTtftMs = now - turnStart;
      }
      if (buf.includes("event: done")) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    const firstTurnTotalMs = performance.now() - turnStart;
    const serverToFirstDeltaMs = (firstTurnTtftMs ?? firstTurnTotalMs) + (turnStart - t0);

    // Memory snapshot
    const diagRes = await fetch(`${baseUrl}/api/diagnostics`, {
      headers: { "x-mellon-token": token },
    });
    const diag = diagRes.ok ? await diagRes.json() : null;
    const bridgeMem = readProcMemoryKb(child.pid);
    const procs = listDescendantPids(child.pid);
    const acpChildrenPeakRssMb = procs
      .filter((p) => p.pid !== child.pid)
      .reduce((sum, p) => sum + p.peakRssMb, 0);

    return {
      serverReadyMs,
      acpStatusMs,
      acpProbeMs,
      serverToReadyToStreamMs,
      firstTurnTtftMs,
      firstTurnTotalMs,
      serverToFirstDeltaMs,
      bridgePeakRssMb: bridgeMem?.peakRssMb ?? null,
      bridgeHeapUsedMb: diag?.snapshot?.memory?.heapUsedBytes
        ? diag.snapshot.memory.heapUsedBytes / 1024 / 1024
        : null,
      acpChildrenPeakRssMb,
      acpChildCount: procs.length - 1,
    };
  } finally {
    await killChild(child);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

async function runWebColdOnce() {
  const { tmpRoot, projectDir, acpConfigPath } = makeTempEnv();
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const token = randomBytes(24).toString("hex");

  const t0 = performance.now();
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

  const browser = await chromium.launch({
    executablePath: fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  try {
    await waitForHttpOk(`${baseUrl}/`, child);
    const serverReadyMs = performance.now() - t0;

    const context = await browser.newContext();
    await context.addCookies([
      { name: "mellon_session", value: token, url: baseUrl, httpOnly: true, sameSite: "Lax" },
    ]);
    const page = await context.newPage();

    let statusDoneMs = null;
    let modelsDoneMs = null;
    const navStart = performance.now();
    page.on("response", (res) => {
      const url = res.url();
      if (url.includes("/api/acp/status") && statusDoneMs === null) {
        statusDoneMs = performance.now() - navStart;
      }
      if (url.includes("/api/acp/models") && modelsDoneMs === null) {
        modelsDoneMs = performance.now() - navStart;
      }
    });

    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    // First-render interactive: PromptBar textarea is visible & editable
    const textarea = page.locator("textarea").first();
    await textarea.waitFor({ state: "visible", timeout: 20_000 });
    const webPageNavToInteractiveMs = performance.now() - navStart;
    const webBootToInteractiveMs = performance.now() - t0;

    // Wait for ACP handshake (/api/acp/models) to finish and populate model picker
    await page.waitForFunction(
      () => document.body.innerText.includes("Replay Deterministic v1"),
      { timeout: 20_000 },
    );
    const webPageNavToAcpReadyMs = performance.now() - navStart;
    const webBootToAcpReadyMs = performance.now() - t0;

    // Submit a prompt and measure time until rendered answer appears in DOM
    await textarea.fill("/explain Why do hash tables resize?");
    const submitStart = performance.now();
    await textarea.press("Enter");
    await page.waitForSelector("article[id^='turn-'] h3", { timeout: 20_000 });
    const webPromptToFirstRenderMs = performance.now() - submitStart;
    const webBootToFirstAnswerMs = performance.now() - t0;

    const rendererHeapMb = await page.evaluate(() => {
      const mem = performance.memory;
      return mem ? mem.usedJSHeapSize / 1024 / 1024 : null;
    });
    const bridgeMem = readProcMemoryKb(child.pid);

    return {
      serverReadyMs,
      webPageNavToInteractiveMs,
      webBootToInteractiveMs,
      statusDoneMs,
      modelsDoneMs,
      webPageNavToAcpReadyMs,
      webBootToAcpReadyMs,
      webPromptToFirstRenderMs,
      webBootToFirstAnswerMs,
      bridgePeakRssMb: bridgeMem?.peakRssMb ?? null,
      rendererHeapMb,
    };
  } finally {
    await browser.close();
    await killChild(child);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

async function runElectronColdOnce() {
  const { tmpRoot, projectDir, acpConfigPath } = makeTempEnv();
  const port = await freePort();
  const useXvfb = process.platform === "linux" && !process.env.DISPLAY;
  const cmd = useXvfb ? "xvfb-run" : process.execPath;
  const args = useXvfb ? ["-a", process.execPath, ELECTRON_LAUNCHER] : [ELECTRON_LAUNCHER];

  const t0 = performance.now();
  const child = spawn(cmd, args, {
    cwd: ROOT,
    env: {
      ...process.env,
      MELLON_PORT: String(port),
      MELLON_HOME: tmpRoot,
      MELLON_ACP_CONFIG: acpConfigPath,
      MELLON_SMOKE_TEST: "1",
      MELLON_SMOKE_HOLD_MS: "200",
      MELLON_SECRETS_DIR: path.join(tmpRoot, "secrets"),
      MELLON_LOG_DIR: path.join(tmpRoot, "logs"),
      MELLON_SECRET_BACKEND: "file",
      ACP_DEFAULT_CWD: projectDir,
      ELECTRON_ENABLE_LOGGING: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let windowReadyMs = null;
  let serverLogMs = null;
  let peakMainMb = null;
  let peakRendererMb = null;
  let peakBridgeMb = null;
  let output = "";

  const sampleTreeMemory = () => {
    const procs = listDescendantPids(child.pid);
    for (const p of procs) {
      if (p.cmd.includes(".next/standalone/server.js")) {
        peakBridgeMb = Math.max(peakBridgeMb ?? 0, p.peakRssMb);
      } else if (p.cmd.includes("--type=renderer")) {
        peakRendererMb = Math.max(peakRendererMb ?? 0, p.peakRssMb);
      } else if (p.cmd.includes("/electron ") || p.cmd.endsWith("/electron .") || p.cmd.includes("electron/dist/electron")) {
        if (!p.cmd.includes("--type=")) {
          peakMainMb = Math.max(peakMainMb ?? 0, p.peakRssMb);
        }
      }
    }
  };

  const onChunk = (chunk) => {
    const text = chunk.toString("utf8");
    output += text;
    if (serverLogMs === null && text.includes("Ready in")) {
      serverLogMs = performance.now() - t0;
    }
    if (windowReadyMs === null && text.includes("[mellon-smoke] window-ready")) {
      windowReadyMs = performance.now() - t0;
      sampleTreeMemory();
    }
  };
  child.stdout.on("data", onChunk);
  child.stderr.on("data", onChunk);

  const exitCode = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      reject(new Error(`Electron timed out:\n${output.slice(-1500)}`));
    }, 60_000);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });

  fs.rmSync(tmpRoot, { recursive: true, force: true });

  if (windowReadyMs === null || exitCode !== 0) {
    throw new Error(`Electron launch failed (exit=${exitCode}, windowReadyMs=${windowReadyMs}):\n${output.slice(-1500)}`);
  }

  return {
    electronServerReadyLogMs: serverLogMs,
    electronWindowReadyMs: windowReadyMs,
    electronMainPeakRssMb: peakMainMb,
    electronRendererPeakRssMb: peakRendererMb,
    electronBridgePeakRssMb: peakBridgeMb,
  };
}

function summarizeSuite(rows) {
  const keys = Object.keys(rows[0] || {});
  const out = {};
  for (const key of keys) {
    out[key] = summarize(rows.map((r) => r[key]));
  }
  return out;
}

async function main() {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error("Missing .next/standalone/server.js — run `pnpm build` first.");
  }

  const report = {
    timestamp: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    cpus: os.cpus().length,
    runs: RUNS,
    suites: {},
  };

  if (SUITE === "all" || SUITE === "server") {
    const rows = [];
    for (let i = 0; i < RUNS; i += 1) {
      rows.push(await runServerAcpOnce(i));
    }
    report.suites.server = { summary: summarizeSuite(rows), raw: rows };
  }

  if (SUITE === "all" || SUITE === "web") {
    const rows = [];
    for (let i = 0; i < RUNS; i += 1) {
      rows.push(await runWebColdOnce(i));
    }
    report.suites.web = { summary: summarizeSuite(rows), raw: rows };
  }

  if (SUITE === "all" || SUITE === "electron") {
    const rows = [];
    for (let i = 0; i < RUNS; i += 1) {
      rows.push(await runElectronColdOnce(i));
    }
    report.suites.electron = { summary: summarizeSuite(rows), raw: rows };
  }

  const printable = {
    timestamp: report.timestamp,
    node: report.node,
    platform: report.platform,
    cpus: report.cpus,
    runs: report.runs,
    summary: Object.fromEntries(
      Object.entries(report.suites).map(([k, v]) => [k, v.summary]),
    ),
  };

  console.log(JSON.stringify(printable, null, 2));

  if (JSON_OUT) {
    fs.mkdirSync(path.dirname(path.resolve(JSON_OUT)), { recursive: true });
    fs.writeFileSync(path.resolve(JSON_OUT), JSON.stringify(report, null, 2) + "\n", "utf8");
  }
}

main().catch((err) => {
  console.error("[bench] ERROR:", err);
  process.exit(1);
});
