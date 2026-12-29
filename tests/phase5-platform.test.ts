import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { parseAcpV2ToolEvent, acpV2ToolKindLabel } from "@/lib/acp/v2-events";
import { acpInstallHint } from "@/lib/acp/protocol";
import { parseProcStatusRssBytes, parsePsRssBytes, buildResourceSnapshot, readProcessRssBytes } from "@/lib/acp/resources";
import {
  loadAcpRegistry,
  parseAcpConfigFile,
  saveAcpAgentOverride,
  getAcpAgentConfig,
} from "@/lib/acp/registry";
import {
  applyWslSpawn,
  buildWslCommandArgs,
  buildWslCommandPrefix,
  getWslTarget,
  windowsPathToWslPath,
} from "@/lib/acp/wsl";
import { closeLocalDatabase, getLocalDatabase, openLocalDatabase } from "@/lib/local-db";
import { writeWorkspace } from "@/lib/workspace-store";
import {
  buildFtsMatchQuery,
  ensureWorkspaceSearchIndex,
  FTS_PENDING_TURNS_KEY,
  ftsDeleteNote,
  isFtsAvailable,
  searchWorkspaceFts,
  syncSearchDocuments,
  type SearchDocument,
} from "@/lib/search-fts";
import { searchConcepts, searchEverything, searchNotes } from "@/lib/search";
import { handleMcpJsonRpc, listMcpTools } from "@/lib/mcp-server";
import {
  describeDesktopUpdaterState,
  type DesktopUpdaterState,
} from "@/lib/desktop-updater";

function envOf(values: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return { NODE_ENV: "test", ...values };
}

test("Codex ACP uses a user-local npm prefix on Linux", () => {
  assert.equal(acpInstallHint("codex", "linux"), 'npm install --global --prefix "$HOME/.local" @agentclientprotocol/codex-acp');
  for (const platform of ["win32", "darwin"] as const) {
    assert.equal(acpInstallHint("codex", platform), "npm install --global @agentclientprotocol/codex-acp");
  }
});

test("acp v2 events: parses subagent and background shell lifecycles", () => {
  const subStart = parseAcpV2ToolEvent({
    sessionUpdate: "subagent_started",
    subagentId: "sa-1",
    agentName: "explorer",
    prompt: "find tests",
  });
  assert.ok(subStart);
  assert.equal(subStart.id, "subagent-sa-1");
  assert.equal(subStart.kind, "subagent");
  assert.equal(subStart.status, "running");
  assert.match(subStart.title, /Subagent: explorer/);

  const subDone = parseAcpV2ToolEvent({
    sessionUpdate: "subagent.completed",
    subagent_id: "sa-1",
    summary: "found 3 test files",
  });
  assert.ok(subDone);
  assert.equal(subDone.status, "done");
  assert.match(subDone.detail ?? "", /found 3 test files/);

  const shellStart = parseAcpV2ToolEvent({
    updateType: "background_shell_started",
    shellId: "sh-9",
    command: "pnpm dev",
  });
  assert.ok(shellStart);
  assert.equal(shellStart.id, "background_shell-sh-9");
  assert.equal(shellStart.kind, "background_shell");
  assert.equal(shellStart.status, "running");
  assert.match(shellStart.title, /pnpm dev/);

  const terminalUpdate = parseAcpV2ToolEvent({
    type: "terminal_output",
    terminalId: "term-2",
    text: "ready on :3000",
  });
  assert.ok(terminalUpdate);
  assert.equal(terminalUpdate.kind, "background_shell");
  assert.match(terminalUpdate.detail ?? "", /ready on :3000/);

  assert.equal(parseAcpV2ToolEvent({ sessionUpdate: "tool_call", toolCallId: "x" }), null);
  assert.equal(acpV2ToolKindLabel("subagent"), "Subagent");
  assert.equal(acpV2ToolKindLabel("background_shell"), "Background shell");
  assert.equal(acpV2ToolKindLabel("terminal_created"), "Background shell");
  assert.equal(acpV2ToolKindLabel("write"), null);
});

test("resource monitor: parses proc/ps RSS and builds snapshot", async () => {
  assert.equal(
    parseProcStatusRssBytes("Name:\tnode\nVmRSS:\t   2048 kB\nThreads: 1\n"),
    2048 * 1024,
  );
  assert.equal(parseProcStatusRssBytes("VmSize: 100 kB"), null);
  assert.equal(parsePsRssBytes("4096\n"), 4096 * 1024);
  assert.equal(parsePsRssBytes("not-a-number"), null);
  assert.equal(parsePsRssBytes(""), null);

  const rssByPid = new Map([[4242, 1000], [5151, 2000]]);
  const snapshot = await buildResourceSnapshot({
    now: "2026-01-01T00:00:00.000Z",
    runtimes: [
      { agentId: "opencode", cwd: "/tmp/p", pid: 4242 },
      { agentId: "claude", cwd: "/tmp/p", pid: null },
      { agentId: "codex", cwd: "/tmp/p", pid: 5151 },
      { agentId: "codex", cwd: "/tmp/p", pid: 6161 },
    ],
    readRss: async (pid) => rssByPid.get(pid) ?? null,
  });
  assert.equal(snapshot.timestamp, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(snapshot.acpRuntimes.map(({ pid, rssBytes }) => [pid, rssBytes]), [
    [4242, 1000],
    [5151, 2000],
    [6161, null],
  ]);
  assert.equal(snapshot.totalAcpRssBytes, 3000);
  assert.equal(snapshot.totalRssBytes, snapshot.process.rssBytes + 3000);
  assert.equal(snapshot.host.nodeVersion, process.version);
});

test("resource monitor: reads current process RSS on Linux and macOS", {
  skip: process.platform !== "linux" && process.platform !== "darwin",
}, async () => {
  const rssBytes = await readProcessRssBytes(process.pid);
  assert.ok(rssBytes !== null && rssBytes > 0);
  assert.equal(await readProcessRssBytes(0), null);
});

test("acp registry: base + user merge, partial overrides, and reset", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-acp-reg-"));
  try {
    const basePath = path.join(dir, "base.json");
    const userPath = path.join(dir, "user.json");
    fs.writeFileSync(
      basePath,
      JSON.stringify({
        defaultAgent: "opencode",
        agents: {
          opencode: { command: "opencode", args: ["acp"], env: { A: "1", B: "2" } },
          claude: { label: "Claude Base" },
          unknown: { command: "ignored" },
        },
      }),
    );
    fs.writeFileSync(
      userPath,
      JSON.stringify({
        agents: {
          opencode: { command: "/custom/opencode", env: { B: "3", C: "4" } },
          notanagent: { command: "nope" },
        },
      }),
    );
    const env = envOf({
      MELLON_ACP_BASE_CONFIG: basePath,
      MELLON_ACP_CONFIG: userPath,
    });

    const parsed = parseAcpConfigFile({
      agents: { unknown: { command: "x" }, opencode: { args: ["--x"] } },
    });
    assert.deepEqual(Object.keys(parsed.overrides), ["opencode"]);

    const loaded = loadAcpRegistry(env);
    assert.equal(loaded.defaultAgent, "opencode");
    assert.equal(loaded.agents.opencode.command, "/custom/opencode");
    assert.deepEqual(loaded.agents.opencode.args, ["acp"]);
    assert.deepEqual(loaded.agents.opencode.env, { A: "1", B: "3", C: "4" });
    assert.equal(loaded.agents.claude.label, "Claude Base");
    assert.equal(getAcpAgentConfig("opencode", env).command, "/custom/opencode");
    assert.equal("unknown" in loaded.agents, false);

    // Partial save preserves untouched fields already in user config.
    saveAcpAgentOverride("opencode", { args: ["acp", "--verbose"] }, env);
    assert.equal(getAcpAgentConfig("opencode", env).command, "/custom/opencode");
    assert.deepEqual(getAcpAgentConfig("opencode", env).args, ["acp", "--verbose"]);
    assert.deepEqual(getAcpAgentConfig("opencode", env).env, { A: "1", B: "3", C: "4" });

    // Non-CLI runtime cannot be overridden.
    assert.throws(() => saveAcpAgentOverride("local", { command: "x" }, env));

    // Reset removes only the user override, falling back to base config.
    const reset = saveAcpAgentOverride("opencode", null, env);
    assert.equal(reset.overrides.opencode, undefined);
    assert.equal(reset.agents.opencode.command, "opencode");
    assert.deepEqual(reset.agents.opencode.args, ["acp"]);
    assert.deepEqual(reset.agents.opencode.env, { A: "1", B: "2" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("wsl helpers: target detection, prefixes, path conversion, spawn wrapping", () => {
  assert.equal(getWslTarget(envOf(), "linux"), null);
  assert.equal(getWslTarget(envOf(), "win32"), null);
  const target = getWslTarget(
    envOf({ MELLON_WSL_DISTRO: "Ubuntu", MELLON_WSL_BIN: "wsl.exe" }),
    "win32",
  );
  assert.deepEqual(target, { distro: "Ubuntu", wslBin: "wsl.exe" });
  assert.equal(getWslTarget(envOf({ MELLON_USE_WSL: "1" }), "win32")?.distro, undefined);
  assert.equal(getWslTarget(envOf({ MELLON_USE_WSL: "0" }), "win32"), null);

  assert.deepEqual(buildWslCommandPrefix(target!, "opencode"), ["-d", "Ubuntu", "--", "opencode"]);
  assert.deepEqual(buildWslCommandArgs(target!, "opencode", ["acp"]), [
    "-d",
    "Ubuntu",
    "--",
    "opencode",
    "acp",
  ]);
  assert.deepEqual(buildWslCommandPrefix({ wslBin: "wsl.exe" }, "claude"), ["--", "claude"]);

  assert.equal(windowsPathToWslPath("C:\\Users\\me\\proj"), "/mnt/c/Users/me/proj");
  assert.equal(windowsPathToWslPath("D:/work/x"), "/mnt/d/work/x");
  assert.equal(windowsPathToWslPath("\\\\wsl$\\Ubuntu\\home\\me"), "/home/me");
  assert.equal(windowsPathToWslPath("\\\\wsl.localhost\\Ubuntu\\home\\me"), "/home/me");
  assert.equal(windowsPathToWslPath("/already/linux"), "/already/linux");

  const original = {
    bin: "opencode",
    args: ["acp"],
    cwd: "/proj",
    env: { PATH: "/usr/bin" },
  };
  const wrapped = applyWslSpawn(original, envOf({ MELLON_USE_WSL: "1" }), "win32");
  assert.equal(wrapped.bin, "wsl.exe");
  assert.deepEqual(wrapped.args, ["--", "opencode", "acp"]);
  assert.deepEqual(applyWslSpawn(original, envOf(), "linux"), original);
});

test("SQLite FTS5 sync, ranking, and LIKE fallback", async () => {
  const db = await openLocalDatabase({ inMemory: true });
  try {
    assert.equal(isFtsAvailable(db), true);

    const write = writeWorkspace(db, {
      sessions: [{ id: "track-1", title: "Transformers", updatedAt: "2026-01-01T00:00:00Z" }],
      turnsByTrack: {
        "track-1": [
          {
            id: "turn-1",
            prompt: "Explain scaled dot product attention",
            answerMarkdown: "Attention computes softmax(QK^T / sqrt(d)) over value vectors.",
          },
        ],
      },
    });
    assert.ok(write.savedAt);

    assert.equal(buildFtsMatchQuery('  "dot" product!! '), '"dot"* "product"*');
    assert.equal(buildFtsMatchQuery("sql.js-fts5"), '"sql"* "js"* "fts5"*');
    assert.equal(buildFtsMatchQuery("   "), "");

    const byBody = searchWorkspaceFts(db, "softmax");
    assert.equal(byBody.length, 1);
    assert.equal(byBody[0].kind, "turn");
    assert.equal(byBody[0].trackId, "track-1");
    assert.equal(byBody[0].turnId, "turn-1");

    const byTitle = searchWorkspaceFts(db, "Transformers");
    assert.ok(byTitle.some((hit) => hit.kind === "track" && hit.trackId === "track-1"));

    // Updating a turn re-indexes its FTS row; the old token disappears.
    writeWorkspace(db, {
      sessions: [{ id: "track-1", title: "Transformers", updatedAt: "2026-01-01T00:00:01Z" }],
      turnsByTrack: {
        "track-1": [
          {
            id: "turn-1",
            prompt: "Explain scaled dot product attention",
            answerMarkdown: '<final_answer>Positional encodings inject token order before attention.</final_answer>\n<mellon-concepts>{"prompt":"HiddenRecallQuestion?"}</mellon-concepts>',
          },
        ],
      },
    });
    assert.equal(searchWorkspaceFts(db, "softmax").length, 0);
    assert.ok(searchWorkspaceFts(db, "positional").some((hit) => hit.turnId === "turn-1"));

    // An older index may still contain metadata from saved turns.
    db.run("INSERT INTO app_state (key, value, updated_at) VALUES ('workspaceSearchVersion', '1', '2026-01-01')");
    db.run("UPDATE search_fts SET body = body || ' HiddenRecallQuestion' WHERE kind = 'turn'");
    assert.equal(searchWorkspaceFts(db, "HiddenRecallQuestion").length, 1);
    ensureWorkspaceSearchIndex(db);
    assert.equal(searchWorkspaceFts(db, "HiddenRecallQuestion").length, 0);
    assert.doesNotMatch(searchWorkspaceFts(db, "positional")[0].snippet, /final_answer|concepts|HiddenRecall/);

    // Dropping FTS falls back to LIKE scanning instead of failing.
    db.exec("DROP TABLE search_fts");
    const fallback = searchWorkspaceFts(db, "positional");
    assert.equal(fallback[0]?.turnId, "turn-1");
    assert.doesNotMatch(fallback[0].snippet, /final_answer|concepts|HiddenRecall/);
    assert.equal(searchWorkspaceFts(db, "HiddenRecallQuestion").length, 0);

    // Removing the track clears its indexed turns.
    writeWorkspace(db, { sessions: [], turnsByTrack: {} });
    assert.equal(searchWorkspaceFts(db, "positional").length, 0);
  } finally {
    db.close();
  }
});

test("search: notes across global + project dirs and knowledge graph concepts", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-search-"));
  try {
    const homeDir = path.join(dir, "home");
    const projectDir = path.join(dir, "project");
    fs.mkdirSync(path.join(homeDir, "notes"), { recursive: true });
    fs.mkdirSync(path.join(projectDir, ".mellon", "notes"), { recursive: true });
    fs.writeFileSync(
      path.join(homeDir, "notes", "backprop.md"),
      "# Backpropagation\n\nGradients flow backwards through the chain rule.",
    );
    fs.writeFileSync(
      path.join(projectDir, ".mellon", "notes", "kv-cache.md"),
      "---\ntitle: KV Cache Notes\n---\n\nCaches keys and values to avoid recomputation.",
    );
    fs.writeFileSync(
      path.join(homeDir, "knowledge-graph.json"),
      JSON.stringify({
        version: 1,
        nodes: [
          { id: "attention", label: "Attention", summary: "Weighted sum over values", mastery: "practiced" },
          { id: "rag", label: "Retrieval Augmented Generation", summary: "External context", mastery: "gap" },
        ],
      }),
    );

    const globalHits = searchNotes("backpropagation", { homeDir, projectPaths: [] });
    assert.equal(globalHits.length, 1);
    assert.equal(globalHits[0].kind, "note");
    assert.equal(globalHits[0].title, "Backpropagation");

    const projectHits = searchNotes("recomputation", {
      homeDir,
      projectPaths: [projectDir],
    });
    assert.equal(projectHits.length, 1);
    assert.equal(projectHits[0].title, "KV Cache Notes");

    assert.equal(searchNotes("   ", { homeDir, projectPaths: [] }).length, 0);

    const concepts = searchConcepts("attention weighted", { homeDir });
    assert.equal(concepts.length, 1);
    assert.equal(concepts[0].kind, "concept");
    assert.equal(concepts[0].id, "attention");
    assert.match(concepts[0].snippet, /practiced/);
    assert.equal(searchConcepts("nonexistent", { homeDir }).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mcp gateway: initialize, tools list/call, notifications, and errors", async () => {
  const bodyOf = (result: { body: Record<string, unknown> | null }): Record<string, unknown> => {
    assert.ok(result.body);
    return result.body;
  };
  const init = await handleMcpJsonRpc(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", clientInfo: { name: "test" } },
    },
    { cwd: "/proj", sessionMode: "plan", serverVersion: "1.2.3" },
  );
  assert.equal(init.status, 200);
  const initBody = bodyOf(init);
  assert.equal(initBody.jsonrpc, "2.0");
  assert.equal(initBody.id, 1);
  const initResult = initBody.result as {
    protocolVersion: string;
    capabilities: { tools: { listChanged: boolean } };
    serverInfo: { name: string; version: string };
  };
  assert.equal(initResult.protocolVersion, "2025-03-26");
  assert.equal(initResult.capabilities.tools.listChanged, false);
  assert.deepEqual(initResult.serverInfo, { name: "mellon", version: "1.2.3" });

  const planTools = listMcpTools("plan").map((tool) => tool.name);
  assert.ok(planTools.includes("read"));
  assert.ok(!planTools.includes("bash"));

  const full = await handleMcpJsonRpc(
    { jsonrpc: "2.0", id: "t", method: "tools/list" },
    { sessionMode: "default" },
  );
  const fullNames = ((bodyOf(full).result as { tools: Array<{ name: string }> }).tools).map(
    (tool) => tool.name,
  );
  assert.ok(fullNames.includes("write"));
  assert.ok(fullNames.includes("bash"));

  const called: string[] = [];
  const call = await handleMcpJsonRpc(
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "read", arguments: { path: "README.md" } },
    },
    {
      cwd: "/proj",
      sessionMode: "plan",
      executeTool: async (name, args, options) => {
        called.push(`${name}:${String(args.path)}:${options.cwd}:${options.sessionMode}`);
        return { kind: "file", title: "Read", detail: "README.md", output: "hello" };
      },
    },
  );
  assert.deepEqual(called, ["read:README.md:/proj:plan"]);
  assert.deepEqual(bodyOf(call).result, {
    content: [{ type: "text", text: "hello" }],
    isError: false,
  });

  const toolError = await handleMcpJsonRpc(
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "write", arguments: { path: "x", content: "y" } },
    },
    {
      sessionMode: "plan",
      executeTool: async () => ({
        kind: "file",
        title: "Blocked",
        detail: "plan",
        output: "disabled in plan mode",
        isError: true,
      }),
    },
  );
  assert.equal((bodyOf(toolError).result as { isError: boolean }).isError, true);

  const notify = await handleMcpJsonRpc({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(notify.status, 202);
  assert.equal(notify.body, null);

  const ping = await handleMcpJsonRpc({ jsonrpc: "2.0", id: 4, method: "ping" });
  assert.deepEqual(bodyOf(ping).result, {});

  const unknown = await handleMcpJsonRpc({ jsonrpc: "2.0", id: 5, method: "nope" });
  assert.equal((bodyOf(unknown).error as { code: number }).code, -32601);

  const badParams = await handleMcpJsonRpc({ jsonrpc: "2.0", id: 6, method: "tools/call" });
  assert.equal((bodyOf(badParams).error as { code: number }).code, -32602);

  const invalid = await handleMcpJsonRpc([1, 2, 3]);
  assert.equal(invalid.status, 400);
  assert.equal((bodyOf(invalid).error as { code: number }).code, -32600);

  const boom = await handleMcpJsonRpc(
    { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "read" } },
    {
      executeTool: async () => {
        throw new Error("boom");
      },
    },
  );
  assert.equal((bodyOf(boom).error as { code: number }).code, -32603);
  assert.match((bodyOf(boom).error as { message: string }).message, /boom/);
});

test("desktop updater: state descriptions cover lifecycle", () => {
  const base: DesktopUpdaterState = {
    supported: true,
    status: "idle",
    currentVersion: "0.1.0",
    version: null,
    percent: null,
    message: null,
    checkedAt: null,
  };
  assert.match(describeDesktopUpdaterState(null), /GitHub Releases/);
  assert.match(describeDesktopUpdaterState({ ...base, supported: false }), /GitHub Releases/);
  assert.equal(describeDesktopUpdaterState(base), "Auto-update enabled");
  assert.equal(describeDesktopUpdaterState({ ...base, status: "checking" }), "Checking…");
  assert.equal(
    describeDesktopUpdaterState({ ...base, status: "downloading", percent: 42 }),
    "Downloading 42%…",
  );
  assert.equal(
    describeDesktopUpdaterState({ ...base, status: "downloaded", version: "0.2.0" }),
    "v0.2.0 ready to install",
  );
  assert.equal(
    describeDesktopUpdaterState({ ...base, status: "error", message: "offline" }),
    "Update check failed: offline",
  );
});

test("the shared search index updates and removes notes and concepts", async () => {
  const db = await openLocalDatabase({ inMemory: true });
  try {
    writeWorkspace(db, { sessions: [{ id: "t", title: "Recall practice" }] });
    syncSearchDocuments(db, [
      { kind: "note", id: "/project/notes/retrieval.md", title: "Recall cues", text: "retrieval practice" },
      { kind: "concept", id: "spaced-recall", title: "Spaced recall", text: "review schedule" },
    ]);
    assert.deepEqual(
      searchWorkspaceFts(db, "recall").map(({ kind }) => kind).sort(),
      ["concept", "note", "track"],
    );
    syncSearchDocuments(db, [
      { kind: "note", id: "/project/notes/retrieval.md", title: "Testing effect", text: "retrieval practice" },
    ]);
    assert.deepEqual(searchWorkspaceFts(db, "recall").map(({ kind }) => kind), ["track"]);
    assert.equal(searchWorkspaceFts(db, "testing")[0]?.path, "/project/notes/retrieval.md");
  } finally {
    db.close();
  }
});

test("writeWorkspace skips unchanged FTS5 re-indexing only when safe", async () => {
  const db = await openLocalDatabase({ inMemory: true });
  try {
    let ftsDeletes = 0;
    let ftsInserts = 0;
    const origRun = db.run.bind(db);
    db.run = (sql, params) => {
      if (sql.includes("DELETE FROM search_fts")) ftsDeletes += 1;
      if (sql.includes("INSERT INTO search_fts")) ftsInserts += 1;
      return origRun(sql, params);
    };
    const resetCounts = () => {
      ftsDeletes = 0;
      ftsInserts = 0;
    };

    const baseTrack = { id: "t1", title: "Alpha", updatedAt: "2026-01-01T00:00:00Z" };
    const baseTurn = {
      id: "u1",
      prompt: "Define idempotency",
      answerMarkdown: "Same effect when applied multiple times.",
      bookmarked: false,
    };
    writeWorkspace(db, { sessions: [baseTrack], turnsByTrack: { t1: [baseTurn] } });
    ensureWorkspaceSearchIndex(db);

    // v2: metadata-only track + turn updates skip DELETE/INSERT on search_fts.
    resetCounts();
    writeWorkspace(db, {
      sessions: [{ ...baseTrack, updatedAt: "2026-01-01T00:00:01Z" }],
      turnsByTrack: { t1: [{ ...baseTurn, bookmarked: true }] },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 0, ftsInserts: 0 });

    // v2: text change still re-indexes.
    resetCounts();
    writeWorkspace(db, {
      sessions: [{ ...baseTrack, updatedAt: "2026-01-01T00:00:02Z" }],
      turnsByTrack: {
        t1: [{ ...baseTurn, bookmarked: true, answerMarkdown: "Repeating gives identical state." }],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 1, ftsInserts: 1 });
    assert.equal(searchWorkspaceFts(db, "identical")[0]?.turnId, "u1");
    assert.equal(searchWorkspaceFts(db, "multiple").length, 0);

    // v1: metadata-only update still re-indexes so stale rows self-heal.
    origRun(
      `INSERT INTO app_state (key, value, updated_at) VALUES ('workspaceSearchVersion', '1', '2026-01-01')
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    resetCounts();
    writeWorkspace(db, {
      sessions: [{ ...baseTrack, updatedAt: "2026-01-01T00:00:03Z" }],
      turnsByTrack: {
        t1: [{ ...baseTurn, bookmarked: false, answerMarkdown: "Repeating gives identical state." }],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 2, ftsInserts: 2 });

    // Restore v2 for fail-open and duplicate-ID checks.
    origRun(
      `UPDATE app_state SET value = '2' WHERE key = 'workspaceSearchVersion'`,
    );

    // Corrupt JSON and non-object "null" prior.data fail open and re-index.
    for (const badPrior of ["{corrupt-json", "null"]) {
      origRun("UPDATE turns SET data = ? WHERE track_id = 't1' AND id = 'u1'", [badPrior]);
      resetCounts();
      writeWorkspace(db, {
        sessions: [{ ...baseTrack, updatedAt: "2026-01-01T00:00:03Z" }],
        turnsByTrack: {
          t1: [{ ...baseTurn, answerMarkdown: "Recovered indexed text." }],
        },
      });
      assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 1, ftsInserts: 1 });
      assert.equal(searchWorkspaceFts(db, "recovered")[0]?.turnId, "u1");
    }

    // Oversized prior.data (> 256 KB) skips JSON.parse and fails open.
    origRun("UPDATE turns SET data = ? WHERE track_id = 't1' AND id = 'u1'", [
      JSON.stringify({ ...baseTurn, answerMarkdown: "Recovered indexed text.", raw: "x".repeat(270_000) }),
    ]);
    resetCounts();
    writeWorkspace(db, {
      sessions: [{ ...baseTrack, updatedAt: "2026-01-01T00:00:03Z" }],
      turnsByTrack: {
        t1: [{ ...baseTurn, answerMarkdown: "Recovered indexed text." }],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 1, ftsInserts: 1 });

    // Duplicate IDs [A, B] in one payload leave search_fts matching B (not stale A).
    writeWorkspace(db, {
      sessions: [
        { id: "t1", title: "TempTrackA", updatedAt: "2026-01-01T00:00:04Z" },
        { id: "t1", title: "Alpha", updatedAt: "2026-01-01T00:00:05Z" },
      ],
      turnsByTrack: {
        t1: [
          { id: "u1", prompt: "First", answerMarkdown: "DuplicateTokenOne" },
          { id: "u1", prompt: "Define idempotency", answerMarkdown: "Recovered indexed text." },
        ],
      },
    });
    assert.equal(searchWorkspaceFts(db, "TempTrackA").length, 0);
    assert.ok(searchWorkspaceFts(db, "Alpha").some((hit) => hit.kind === "track" && hit.trackId === "t1"));
    assert.equal(searchWorkspaceFts(db, "DuplicateTokenOne").length, 0);
    assert.equal(searchWorkspaceFts(db, "recovered")[0]?.turnId, "u1");

    // answerMarkdown: "" takes precedence over legacy answer fallback (matching ftsIndexTurn).
    writeWorkspace(db, {
      sessions: [{ id: "t1", title: "Alpha", updatedAt: "2026-01-01T00:00:06Z" }],
      turnsByTrack: {
        t1: [{ id: "u1", prompt: "Fallback check", answerMarkdown: "", answer: "LegacyAnswerToken" }],
      },
    });
    assert.equal(searchWorkspaceFts(db, "LegacyAnswerToken").length, 0);

    // Changing only ignored legacy `answer` while answerMarkdown stays "" skips re-index.
    resetCounts();
    writeWorkspace(db, {
      sessions: [{ id: "t1", title: "Alpha", updatedAt: "2026-01-01T00:00:06Z" }],
      turnsByTrack: {
        t1: [{ id: "u1", prompt: "Fallback check", answerMarkdown: "", answer: "DifferentLegacyToken" }],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 0, ftsInserts: 0 });

    // Removing answerMarkdown exposes legacy `answer` and re-indexes it.
    resetCounts();
    writeWorkspace(db, {
      sessions: [{ id: "t1", title: "Alpha", updatedAt: "2026-01-01T00:00:06Z" }],
      turnsByTrack: {
        t1: [{ id: "u1", prompt: "Fallback check", answer: "DifferentLegacyToken" }],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 1, ftsInserts: 1 });
    assert.equal(searchWorkspaceFts(db, "DifferentLegacyToken")[0]?.turnId, "u1");

    // Setting answerMarkdown back to "" clears the fallback token from search_fts.
    resetCounts();
    writeWorkspace(db, {
      sessions: [{ id: "t1", title: "Alpha", updatedAt: "2026-01-01T00:00:06Z" }],
      turnsByTrack: {
        t1: [{ id: "u1", prompt: "Fallback check", answerMarkdown: "", answer: "DifferentLegacyToken" }],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 1, ftsInserts: 1 });
    assert.equal(searchWorkspaceFts(db, "DifferentLegacyToken").length, 0);
  } finally {
    db.close();
  }
});

test("writeWorkspace skips FTS5 re-indexing while streaming and re-indexes on settle", async () => {
  const db = await openLocalDatabase({ inMemory: true });
  try {
    let ftsDeletes = 0;
    let ftsInserts = 0;
    const origRun = db.run.bind(db);
    db.run = (sql, params) => {
      if (sql.includes("DELETE FROM search_fts")) ftsDeletes += 1;
      if (sql.includes("INSERT INTO search_fts")) ftsInserts += 1;
      return origRun(sql, params);
    };
    const resetCounts = () => {
      ftsDeletes = 0;
      ftsInserts = 0;
    };
    const rawFtsCount = (term: string) =>
      db.all("SELECT ref_id FROM search_fts WHERE search_fts MATCH ?", [`"${term}"*`]).length;
    const readPendingOutbox = () =>
      db.get<{ value: string }>("SELECT value FROM app_state WHERE key = ?", [FTS_PENDING_TURNS_KEY])?.value ?? null;

    const track = { id: "t1", title: "Streaming", updatedAt: "2026-01-01T00:00:00Z" };
    writeWorkspace(db, { sessions: [track], turnsByTrack: { t1: [] } });
    ensureWorkspaceSearchIndex(db);

    // 1. Insert with isStreaming: true indexes prompt immediately.
    resetCounts();
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        t1: [
          {
            id: "u-stream",
            prompt: "ImmediatePromptToken",
            answerMarkdown: "InitialChunk",
            isStreaming: true,
          },
        ],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 1, ftsInserts: 1 });
    assert.equal(searchWorkspaceFts(db, "ImmediatePromptToken")[0]?.turnId, "u-stream");

    // 2. Update with isStreaming: true and growing answerMarkdown skips FTS and queues pending turn.
    resetCounts();
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        t1: [
          {
            id: "u-stream",
            prompt: "ImmediatePromptToken",
            answerMarkdown: "InitialChunk StreamingGrowToken",
            isStreaming: true,
          },
        ],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 0, ftsInserts: 0 });
    assert.equal(rawFtsCount("StreamingGrowToken"), 0);
    assert.equal(readPendingOutbox(), JSON.stringify([["t1", "u-stream"]]));

    // 3. Update isStreaming: true -> false with identical answerMarkdown forces FTS re-index and clears outbox.
    resetCounts();
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        t1: [
          {
            id: "u-stream",
            prompt: "ImmediatePromptToken",
            answerMarkdown: "InitialChunk StreamingGrowToken",
            isStreaming: false,
          },
        ],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 1, ftsInserts: 1 });
    assert.equal(readPendingOutbox(), null);
    assert.equal(searchWorkspaceFts(db, "StreamingGrowToken")[0]?.turnId, "u-stream");

    // 4. Update isStreaming: true -> undefined with identical answerMarkdown forces FTS re-index and clears outbox.
    resetCounts();
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        t1: [
          {
            id: "u-stream",
            prompt: "ImmediatePromptToken",
            answerMarkdown: "InitialChunk UndefinedSettleToken",
            isStreaming: true,
          },
        ],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 0, ftsInserts: 0 });
    assert.equal(rawFtsCount("UndefinedSettleToken"), 0);
    assert.equal(readPendingOutbox(), JSON.stringify([["t1", "u-stream"]]));

    resetCounts();
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        t1: [
          {
            id: "u-stream",
            prompt: "ImmediatePromptToken",
            answerMarkdown: "InitialChunk UndefinedSettleToken",
          },
        ],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 1, ftsInserts: 1 });
    assert.equal(readPendingOutbox(), null);
    assert.equal(searchWorkspaceFts(db, "UndefinedSettleToken")[0]?.turnId, "u-stream");

    // 5. Duplicate turn IDs [A(isStreaming:true), B(isStreaming:false)] with identical text force ftsIndexTurn(B).
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        t1: [
          {
            id: "u-stream",
            prompt: "DuplicatePrompt",
            answerMarkdown: "DupSettleToken",
            isStreaming: false,
          },
        ],
      },
    });
    origRun("UPDATE search_fts SET body = 'StaleToken' WHERE kind = 'turn' AND ref_id = 'u-stream'");
    assert.equal(searchWorkspaceFts(db, "StaleToken")[0]?.turnId, "u-stream");

    resetCounts();
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        t1: [
          {
            id: "u-stream",
            prompt: "DuplicatePrompt",
            answerMarkdown: "DupSettleToken",
            isStreaming: true,
          },
          {
            id: "u-stream",
            prompt: "DuplicatePrompt",
            answerMarkdown: "DupSettleToken",
            isStreaming: false,
          },
        ],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts }, { ftsDeletes: 1, ftsInserts: 1 });
    assert.equal(readPendingOutbox(), null);
    assert.equal(searchWorkspaceFts(db, "StaleToken").length, 0);
    assert.equal(searchWorkspaceFts(db, "DupSettleToken")[0]?.turnId, "u-stream");
  } finally {
    db.close();
  }
});

test("searchWorkspaceFts flushes durable pending FTS turns after an interrupted stream", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-fts-outbox-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, "workspace.db");

  const db = await openLocalDatabase({ dbPath });
  let reopened: Awaited<ReturnType<typeof openLocalDatabase>> | null = null;
  try {
    let ftsDeletes = 0;
    let ftsInserts = 0;
    let pendingWrites = 0;
    const origRun = db.run.bind(db);
    db.run = (sql, params) => {
      if (sql.includes("DELETE FROM search_fts")) ftsDeletes += 1;
      if (sql.includes("INSERT INTO search_fts")) ftsInserts += 1;
      if (sql.includes("app_state") && Array.isArray(params) && params[0] === FTS_PENDING_TURNS_KEY) {
        pendingWrites += 1;
      }
      return origRun(sql, params);
    };
    const resetCounts = () => {
      ftsDeletes = 0;
      ftsInserts = 0;
      pendingWrites = 0;
    };

    const track = { id: "t-crash", title: "Crash Recovery", updatedAt: "2026-01-01T00:00:00Z" };
    writeWorkspace(db, { sessions: [track], turnsByTrack: { "t-crash": [] } });
    ensureWorkspaceSearchIndex(db);

    // Insert streaming turn (indexes prompt immediately).
    resetCounts();
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        "t-crash": [
          {
            id: "u-crash",
            prompt: "CrashPromptToken",
            answerMarkdown: "InitialChunk",
            isStreaming: true,
          },
        ],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts, pendingWrites }, { ftsDeletes: 1, ftsInserts: 1, pendingWrites: 0 });

    // First streaming update skips FTS and durably records pending turn.
    resetCounts();
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        "t-crash": [
          {
            id: "u-crash",
            prompt: "CrashPromptToken",
            answerMarkdown: "InitialChunk PartialCrashToken",
            isStreaming: true,
          },
        ],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts, pendingWrites }, { ftsDeletes: 0, ftsInserts: 0, pendingWrites: 1 });
    assert.equal(
      db.all("SELECT ref_id FROM search_fts WHERE search_fts MATCH ?", ['"PartialCrashToken"*']).length,
      0,
    );

    // Subsequent streaming updates for the same turn do not rewrite the outbox row.
    resetCounts();
    writeWorkspace(db, {
      sessions: [track],
      turnsByTrack: {
        "t-crash": [
          {
            id: "u-crash",
            prompt: "CrashPromptToken",
            answerMarkdown: "InitialChunk PartialCrashToken SecondPartialToken",
            isStreaming: true,
          },
        ],
      },
    });
    assert.deepEqual({ ftsDeletes, ftsInserts, pendingWrites }, { ftsDeletes: 0, ftsInserts: 0, pendingWrites: 0 });

    // Simulate closing the tab / process crash without ever writing isStreaming: false.
    db.close();

    reopened = await openLocalDatabase({ dbPath });
    assert.equal(
      reopened.get<{ value: string }>("SELECT value FROM app_state WHERE key = ?", [FTS_PENDING_TURNS_KEY])?.value,
      JSON.stringify([["t-crash", "u-crash"]]),
    );

    const hits = searchWorkspaceFts(reopened, "SecondPartialToken");
    assert.equal(hits[0]?.turnId, "u-crash");
    assert.equal(
      reopened.get("SELECT value FROM app_state WHERE key = ?", [FTS_PENDING_TURNS_KEY]),
      null,
    );

    // Repeated search hits the empty-outbox cache with zero app_state reads.
    let pendingReads = 0;
    const reopenedGet = reopened.get.bind(reopened);
    reopened.get = (sql, params) => {
      if (sql.includes("app_state") && Array.isArray(params) && params[0] === FTS_PENDING_TURNS_KEY) {
        pendingReads += 1;
      }
      return reopenedGet(sql, params);
    };
    assert.equal(searchWorkspaceFts(reopened, "SecondPartialToken")[0]?.turnId, "u-crash");
    assert.equal(pendingReads, 0);
  } finally {
    if (reopened) reopened.close();
    else db.close();
  }
});

test("pending FTS outbox sweeps deleted tracks/turns and clears on index backfill", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-fts-outbox-sweep-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, "workspace.db");
  const db = await openLocalDatabase({ dbPath });
  let reopened: Awaited<ReturnType<typeof openLocalDatabase>> | null = null;
  try {
    const readPendingOutbox = (target = db) =>
      target.get<{ value: string }>("SELECT value FROM app_state WHERE key = ?", [FTS_PENDING_TURNS_KEY])?.value ?? null;
    const t1 = { id: "t1", title: "One", updatedAt: "2026-01-01T00:00:00Z" };
    const t2 = { id: "t2", title: "Two", updatedAt: "2026-01-01T00:00:00Z" };
    writeWorkspace(db, {
      sessions: [t1, t2],
      turnsByTrack: {
        t1: [
          { id: "u1", prompt: "P1", answerMarkdown: "A1", isStreaming: true },
          { id: "u2", prompt: "P2", answerMarkdown: "A2", isStreaming: true },
        ],
        t2: [{ id: "u3", prompt: "P3", answerMarkdown: "A3", isStreaming: true }],
      },
    });
    ensureWorkspaceSearchIndex(db);

    writeWorkspace(db, {
      sessions: [t1, t2],
      turnsByTrack: {
        t1: [
          { id: "u1", prompt: "P1", answerMarkdown: "A1 grow", isStreaming: true },
          { id: "u2", prompt: "P2", answerMarkdown: "A2 grow", isStreaming: true },
        ],
        t2: [{ id: "u3", prompt: "P3", answerMarkdown: "A3 grow", isStreaming: true }],
      },
    });
    assert.deepEqual(JSON.parse(readPendingOutbox() ?? "[]"), [
      ["t1", "u1"],
      ["t1", "u2"],
      ["t2", "u3"],
    ]);

    // Deleting a single pending turn removes only that entry.
    writeWorkspace(db, {
      sessions: [t1, t2],
      turnsByTrack: {
        t1: [{ id: "u1", prompt: "P1", answerMarkdown: "A1 grow", isStreaming: true }],
        t2: [{ id: "u3", prompt: "P3", answerMarkdown: "A3 grow", isStreaming: true }],
      },
    });
    assert.deepEqual(JSON.parse(readPendingOutbox() ?? "[]"), [
      ["t1", "u1"],
      ["t2", "u3"],
    ]);

    // Deleting a track sweeps all of its pending entries.
    writeWorkspace(db, {
      sessions: [t2],
      turnsByTrack: {
        t2: [{ id: "u3", prompt: "P3", answerMarkdown: "A3 grow", isStreaming: true }],
      },
    });
    assert.deepEqual(JSON.parse(readPendingOutbox() ?? "[]"), [["t2", "u3"]]);

    // Full backfill via ensureWorkspaceSearchIndex clears pending outbox after re-indexing.
    db.run("DELETE FROM app_state WHERE key = 'workspaceSearchVersion'");
    db.run("DELETE FROM search_fts WHERE kind = 'turn' AND ref_id = 'u3'");
    db.close();

    reopened = await openLocalDatabase({ dbPath });
    ensureWorkspaceSearchIndex(reopened);
    assert.equal(readPendingOutbox(reopened), null);
    assert.equal(searchWorkspaceFts(reopened, "grow")[0]?.turnId, "u3");
  } finally {
    if (reopened) reopened.close();
    else db.close();
  }
});

test("document sync reuses the connection cache and invalidates it on delete", async () => {
  const db = await openLocalDatabase({ inMemory: true });
  try {
    const docs: SearchDocument[] = [
      { kind: "note", id: "/project/cache.md", title: "Cache guard", text: "watermark token" },
    ];
    let scans = 0;
    const all = db.all.bind(db);
    db.all = (sql, params) => {
      if (sql.startsWith("SELECT kind, ref_id, title, body FROM search_fts")) scans += 1;
      return all(sql, params);
    };
    syncSearchDocuments(db, docs);
    syncSearchDocuments(db, docs);
    assert.equal(scans, 1);

    ftsDeleteNote(db, docs[0].id);
    assert.equal(searchWorkspaceFts(db, "watermark").length, 0);
    syncSearchDocuments(db, docs);
    assert.equal(scans, 2);
    assert.equal(searchWorkspaceFts(db, "watermark").length, 1);
  } finally {
    db.close();
  }
});

test("document sync rolls back failed replacements and retries after an outer rollback", async () => {
  const db = await openLocalDatabase({ inMemory: true });
  try {
    const note: SearchDocument = { kind: "note", id: "cache.md", title: "A note", text: "oldtoken" };
    const updated = { ...note, text: "newtoken" };
    syncSearchDocuments(db, [note]);

    const run = db.run.bind(db);
    db.run = (sql, params) => {
      if (sql.startsWith("INSERT INTO search_fts")) throw new Error("injected insert failure");
      run(sql, params);
    };
    assert.throws(() => syncSearchDocuments(db, [updated]), /injected insert failure/);
    assert.equal(searchWorkspaceFts(db, "oldtoken").length, 1);
    db.run = run;

    assert.throws(() => db.transaction(() => {
      syncSearchDocuments(db, [updated]);
      assert.equal(searchWorkspaceFts(db, "newtoken").length, 1);
      throw new Error("outer rollback");
    }), /outer rollback/);
    assert.equal(searchWorkspaceFts(db, "oldtoken").length, 1);
    syncSearchDocuments(db, [updated]);
    assert.equal(searchWorkspaceFts(db, "oldtoken").length, 0);
    assert.equal(searchWorkspaceFts(db, "newtoken").length, 1);
  } finally {
    db.close();
  }
});

test("document sync reads external commits and starts fresh on SQLite reopen", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-fts-connections-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, "workspace.db");
  const db = await openLocalDatabase({ dbPath });
  const docs: SearchDocument[] = [
    { kind: "note", id: "cache.md", title: "A note", text: "watermark token" },
  ];
  try {
    syncSearchDocuments(db, docs);
    if (db.kind === "node:sqlite") {
      const other = await openLocalDatabase({ dbPath });
      try {
        ftsDeleteNote(other, docs[0].id);
        assert.equal(searchWorkspaceFts(db, "watermark").length, 0);
        syncSearchDocuments(db, docs);
        assert.equal(searchWorkspaceFts(db, "watermark").length, 1);
      } finally {
        other.close();
      }
    }
    // Change the index without clearing this connection's populated cache.
    db.run("DELETE FROM search_fts WHERE kind = 'note'");
  } finally {
    db.close();
  }

  const reopened = await openLocalDatabase({ dbPath });
  try {
    assert.equal(searchWorkspaceFts(reopened, "watermark").length, 0);
    syncSearchDocuments(reopened, docs);
    assert.equal(searchWorkspaceFts(reopened, "watermark").length, 1);
  } finally {
    reopened.close();
  }
});

test("failed FTS backfill rolls back, falls back to source search, and retries", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-fts-backfill-"));
  const previousDbPath = process.env.MELLON_DB_PATH;
  process.env.MELLON_DB_PATH = path.join(dir, "workspace.db");
  t.after(async () => {
    closeLocalDatabase();
    await Promise.resolve();
    if (previousDbPath === undefined) delete process.env.MELLON_DB_PATH;
    else process.env.MELLON_DB_PATH = previousDbPath;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const db = await getLocalDatabase();
  const scope = { homeDir: dir, projectPaths: [] };
  fs.mkdirSync(path.join(dir, "notes"));
  fs.writeFileSync(path.join(dir, "notes", "fallback.md"), "# A note\nbackfillword");
  writeWorkspace(db, {
    sessions: [{ id: "track", title: "A track" }],
    turnsByTrack: { track: [{ id: "turn", prompt: "backfillword" }] },
  });
  db.run("UPDATE search_fts SET body = 'oldtoken' WHERE kind = 'turn'");
  const run = db.run.bind(db);
  db.run = (sql, params) => {
    if (sql.startsWith("INSERT INTO search_fts") && params?.[0] === "turn") {
      throw new Error("injected backfill failure");
    }
    run(sql, params);
  };

  assert.deepEqual((await searchEverything("backfillword", scope)).map(({ kind }) => kind), ["turn", "note"]);
  assert.equal(db.get("SELECT value FROM app_state WHERE key = 'workspaceSearchVersion'"), null);
  assert.equal(searchWorkspaceFts(db, "oldtoken").length, 1);
  db.run = run;
  assert.deepEqual((await searchEverything("backfillword", scope)).map(({ kind }) => kind).sort(), ["note", "turn"]);
  assert.equal(searchWorkspaceFts(db, "oldtoken").length, 0);
  assert.equal(db.get<{ value: string }>("SELECT value FROM app_state WHERE key = 'workspaceSearchVersion'")?.value, "2");
});
