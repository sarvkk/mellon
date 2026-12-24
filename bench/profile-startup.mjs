#!/usr/bin/env node
/**
 * Deep profiler for Mellon cold startup, ACP v1 JSON-RPC handshake, CPU hotspots,
 * event-loop blocking, and Electron launch breakdown.
 *
 * Outputs:
 *   - Top CPU self-time and total-time hotspots from Node --cpu-prof
 *   - Event-loop lag & max synchronous stall during standalone server boot + ACP turn
 *   - Exact timestamped ACP v1 JSON-RPC frame timeline
 *   - Per-route latency breakdown (/ , /api/acp/status, /api/profile, /api/knowledge-graph,
 *     /api/workspace, /api/acp/models, /api/acp/stream)
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const ROOT = process.cwd();
const SERVER_ENTRY = path.join(ROOT, ".next", "standalone", "server.js");
const REPLAY_AGENT = path.join(ROOT, "scripts", "dev-replay-agent.mjs");
const PROF_OUT_DIR = path.join(ROOT, "bench", "profiles");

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

function writeEventLoopProbe(filePath) {
  fs.writeFileSync(
    filePath,
    `
const { monitorEventLoopDelay, performance } = require("node:perf_hooks");
const h = monitorEventLoopDelay({ resolution: 1 });
h.enable();
const tBoot = performance.now();
const origEmit = process.emit;
let reported = false;
function report(reason) {
  if (reported) return;
  reported = true;
  h.disable();
  console.error("[prof-el] " + JSON.stringify({
    reason,
    uptimeMs: Math.round((performance.now() - tBoot) * 10) / 10,
    elMinMs: Math.round((h.min / 1e6) * 100) / 100,
    elMeanMs: Math.round((h.mean / 1e6) * 100) / 100,
    elP95Ms: Math.round((h.percentile(95) / 1e6) * 100) / 100,
    elMaxMs: Math.round((h.max / 1e6) * 100) / 100,
    mem: process.memoryUsage(),
  }));
}
process.on("SIGTERM", () => { report("SIGTERM"); process.exit(0); });
process.on("beforeExit", () => report("beforeExit"));
`,
    "utf8",
  );
}

function analyzeCpuProfile(profilePath) {
  const raw = JSON.parse(fs.readFileSync(profilePath, "utf8"));
  const nodesById = new Map();
  for (const node of raw.nodes || []) {
    nodesById.set(node.id, node);
  }
  const selfTimeUs = new Map();
  const totalTimeUs = new Map();
  const samples = raw.samples || [];
  const timeDeltas = raw.timeDeltas || [];
  const parentById = new Map();
  for (const node of raw.nodes || []) {
    for (const childId of node.children || []) {
      parentById.set(childId, node.id);
    }
  }

  let totalUs = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const id = samples[i];
    const dt = timeDeltas[i] || 0;
    totalUs += dt;
    selfTimeUs.set(id, (selfTimeUs.get(id) || 0) + dt);
    const seen = new Set();
    let cur = id;
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      totalTimeUs.set(cur, (totalTimeUs.get(cur) || 0) + dt);
      cur = parentById.get(cur);
    }
  }

  const label = (node) => {
    const cf = node.callFrame || {};
    const fn = cf.functionName || "(anonymous)";
    const url = (cf.url || "").replace(ROOT, ".").replace(/^file:\/\//, "");
    const line = typeof cf.lineNumber === "number" && cf.lineNumber >= 0 ? `:${cf.lineNumber + 1}` : "";
    return `${fn} @ ${url || "(native)"}${line}`;
  };

  const agg = (map) => {
    const byLabel = new Map();
    for (const [id, us] of map.entries()) {
      const node = nodesById.get(id);
      if (!node) continue;
      const key = label(node);
      byLabel.set(key, (byLabel.get(key) || 0) + us);
    }
    return Array.from(byLabel.entries())
      .map(([name, us]) => ({
        name,
        ms: Math.round((us / 1000) * 10) / 10,
        pct: totalUs > 0 ? Math.round((us / totalUs) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 20);
  };

  return {
    totalSampledMs: Math.round((totalUs / 1000) * 10) / 10,
    topSelf: agg(selfTimeUs),
    topTotal: agg(totalTimeUs),
  };
}

async function main() {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error("Missing .next/standalone/server.js — run `pnpm build` first.");
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-prof-"));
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
    JSON.stringify({ version: 1, onboardingCompleted: true }),
  );

  const elProbePath = path.join(tmpRoot, "el-probe.cjs");
  writeEventLoopProbe(elProbePath);

  fs.mkdirSync(PROF_OUT_DIR, { recursive: true });
  for (const f of fs.readdirSync(PROF_OUT_DIR)) {
    if (f.endsWith(".cpuprofile")) fs.unlinkSync(path.join(PROF_OUT_DIR, f));
  }

  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const token = randomBytes(24).toString("hex");
  const timeline = [];
  const t0 = performance.now();
  const mark = (stage, extra = {}) => {
    timeline.push({ tMs: Math.round((performance.now() - t0) * 10) / 10, stage, ...extra });
  };

  mark("spawn_server");
  const child = spawn(
    process.execPath,
    [`--cpu-prof`, `--cpu-prof-dir=${PROF_OUT_DIR}`, "-r", elProbePath, SERVER_ENTRY],
    {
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
    },
  );

  let elReport = null;
  let serverStderr = "";
  child.stdout.on("data", (c) => {
    const s = c.toString("utf8");
    if (s.includes("Ready in")) mark("server_stdout_ready", { msg: s.trim() });
  });
  child.stderr.on("data", (c) => {
    const s = c.toString("utf8");
    serverStderr += s;
    for (const line of s.split("\n")) {
      if (line.startsWith("[prof-el] ")) {
        try {
          elReport = JSON.parse(line.slice("[prof-el] ".length));
        } catch {
          // ignore
        }
      }
    }
  });

  try {
    // Wait for HTTP ready
    for (;;) {
      try {
        const r = await fetch(`${baseUrl}/`);
        if (r.ok) {
          await r.text();
          mark("http_root_200");
          break;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 5));
    }

    // Time each initial API route individually so we see exact cost of each
    const timeFetch = async (label, url, opts = {}) => {
      const s = performance.now();
      const res = await fetch(url, {
        ...opts,
        headers: { "x-mellon-token": token, ...opts.headers },
      });
      const body = await res.json().catch(() => null);
      const ms = Math.round((performance.now() - s) * 10) / 10;
      mark(label, { ms, status: res.status });
      return { ms, body };
    };

    const status = await timeFetch("api_acp_status", `${baseUrl}/api/acp/status`);
    await timeFetch("api_profile", `${baseUrl}/api/profile`);
    await timeFetch("api_knowledge_graph", `${baseUrl}/api/knowledge-graph`);
    await timeFetch("api_workspace", `${baseUrl}/api/workspace`);
    await timeFetch("api_acp_models_cold", `${baseUrl}/api/acp/models?agentId=agy`);
    await timeFetch("api_acp_models_warm", `${baseUrl}/api/acp/models?agentId=agy`);

    // Stream first turn and timestamp every ACP JSON-RPC wire frame + SSE event
    const turnStart = performance.now();
    mark("stream_request_start");
    const streamRes = await fetch(`${baseUrl}/api/acp/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-mellon-token": token },
      body: JSON.stringify({
        turnId: "prof-turn-1",
        trackId: "track-prof-1",
        agentId: "agy",
        prompt: "/explain Why do hash tables resize?",
        learningMode: "explain",
        sessionMode: "plan",
        model: "replay-deterministic-v1",
      }),
    });
    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    const wireTimeline = [];
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const now = performance.now();
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n\n")) !== -1) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let eventName = "";
        let dataStr = "";
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) eventName = line.slice(6).trim();
          else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
        }
        if (!eventName || !dataStr) continue;
        const data = JSON.parse(dataStr);
        const relMs = Math.round((now - turnStart) * 10) / 10;
        if (eventName === "wire") {
          const p = data.payload || {};
          const summary = p.method
            ? `${p.method}${p.params?.update?.sessionUpdate ? `:${p.params.update.sessionUpdate}` : ""}`
            : p.result
              ? `result(id=${p.id})`
              : p.error
                ? `error(id=${p.id})`
                : Object.keys(p).join(",");
          wireTimeline.push({ relMs, dir: data.direction, summary });
        } else {
          wireTimeline.push({ relMs, sse: eventName });
        }
        if (eventName === "done") {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    }
    mark("stream_done", { turnMs: Math.round((performance.now() - turnStart) * 10) / 10 });

    child.kill("SIGTERM");
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 3000);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });

    const profFiles = fs
      .readdirSync(PROF_OUT_DIR)
      .filter((f) => f.endsWith(".cpuprofile"))
      .map((f) => path.join(PROF_OUT_DIR, f));
    const cpuSummary = profFiles.length > 0 ? analyzeCpuProfile(profFiles[0]) : null;

    console.log(
      JSON.stringify(
        {
          timeline,
          detectedAgents: status.body?.agents?.map((a) => ({
            id: a.id,
            installed: a.installed,
            version: a.version,
          })),
          wireTimeline,
          eventLoop: elReport,
          cpuProfile: cpuSummary,
        },
        null,
        2,
      ),
    );
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    if (serverStderr && !elReport) {
      console.error("[prof] stderr tail:", serverStderr.slice(-1000));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
