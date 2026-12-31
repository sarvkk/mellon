import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearLocalUsageCache, collectLocalUsage, readCodexQuota } from "@/lib/acp/usage-store";
import { nativeSqlite } from "@/lib/sqlite-files";

const DAY_MS = 24 * 60 * 60 * 1000;

interface EnvBackup {
  HOME: string | undefined;
  USERPROFILE: string | undefined;
  CODEX_HOME: string | undefined;
  MELLON_HOME: string | undefined;
  PATH: string | undefined;
  OPENROUTER_API_KEY: string | undefined;
  AGY_PATH: string | undefined;
}

function setupFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-usage-cache-"));
  const homeDir = path.join(root, "home");
  const mellonHome = path.join(root, "mellon");
  const codexSessions = path.join(homeDir, ".codex", "sessions", "2026");
  const claudeProject = path.join(homeDir, ".claude", "projects", "proj");
  const emptyBin = path.join(root, "bin");
  fs.mkdirSync(codexSessions, { recursive: true });
  fs.mkdirSync(claudeProject, { recursive: true });
  fs.mkdirSync(mellonHome, { recursive: true });
  fs.mkdirSync(emptyBin, { recursive: true });

  const saved: EnvBackup = {
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    CODEX_HOME: process.env.CODEX_HOME,
    MELLON_HOME: process.env.MELLON_HOME,
    PATH: process.env.PATH,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    AGY_PATH: process.env.AGY_PATH,
  };

  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
  process.env.CODEX_HOME = path.join(homeDir, ".codex");
  process.env.MELLON_HOME = mellonHome;
  process.env.PATH = emptyBin;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.AGY_PATH;
  clearLocalUsageCache();

  const cleanup = () => {
    clearLocalUsageCache();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  };

  return { root, homeDir, codexSessions, claudeProject, emptyBin, originalPath: saved.PATH, cleanup };
}

function findExecutable(name: string, pathEnv: string | undefined): string | null {
  try {
    const out = execFileSync("which", [name], {
      encoding: "utf8",
      env: { ...process.env, PATH: pathEnv ?? "" },
    }).trim();
    return out ? out.split("\n")[0] : null;
  } catch {
    return null;
  }
}

function ensureSqliteReaderOnPath(emptyBin: string, pathEnv: string | undefined): string | null {
  const sqlite3 = findExecutable("sqlite3", pathEnv);
  if (sqlite3) {
    fs.symlinkSync(sqlite3, path.join(emptyBin, "sqlite3"));
    return "sqlite3";
  }
  const python3 = findExecutable("python3", pathEnv);
  if (python3) {
    fs.symlinkSync(python3, path.join(emptyBin, "python3"));
    return "python3";
  }
  return null;
}

function createCopilotOutOfOrderDb(
  dbPath: string,
  recentIso: string,
  olderIso: string,
  pathEnv: string | undefined,
) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const schema = [
    "CREATE TABLE assistant_usage_events (",
    "  id INTEGER PRIMARY KEY,",
    "  session_id TEXT,",
    "  model TEXT,",
    "  copilot_usage_model TEXT,",
    "  input_tokens INTEGER,",
    "  output_tokens INTEGER,",
    "  cache_read_tokens INTEGER,",
    "  reasoning_tokens INTEGER,",
    "  request_multiplier REAL,",
    "  created_at TEXT",
    ");",
  ].join("\n");

  if (nativeSqlite) {
    const db = new nativeSqlite.DatabaseSync(dbPath);
    try {
      db.exec(schema);
      db.exec("BEGIN;");
      const insert = db.prepare(
        "INSERT INTO assistant_usage_events (id, session_id, model, copilot_usage_model, input_tokens, output_tokens, cache_read_tokens, reasoning_tokens, request_multiplier, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      );
      insert.run(0, "s-recent", "gpt-5", null, 123, 45, 0, 0, 1, recentIso);
      for (let i = 1; i <= 4000; i += 1) {
        insert.run(i, `s-${i}`, "gpt-5", null, 10, 5, 0, 0, 1, olderIso);
      }
      db.exec("COMMIT;");
    } finally {
      db.close();
    }
    return;
  }

  const python3 = findExecutable("python3", pathEnv);
  if (!python3) {
    throw new Error("Neither node:sqlite nor python3 is available to build Copilot test fixture.");
  }
  const script = [
    "import sqlite3, sys",
    "con = sqlite3.connect(sys.argv[1])",
    "con.executescript(sys.argv[2])",
    "recent, older = sys.argv[3], sys.argv[4]",
    "rows = [(0, 's-recent', 'gpt-5', None, 123, 45, 0, 0, 1, recent)]",
    "rows.extend((i, f's-{i}', 'gpt-5', None, 10, 5, 0, 0, 1, older) for i in range(1, 4001))",
    "con.executemany('INSERT INTO assistant_usage_events VALUES (?,?,?,?,?,?,?,?,?,?)', rows)",
    "con.commit()",
    "con.close()",
  ].join("\n");
  execFileSync(python3, ["-c", script, dbPath, schema, recentIso, olderIso]);
}

function createOpenCodeDb(
  dbPath: string,
  tables: Array<{ name: "session" | "session_v2"; rowId: string }>,
  updatedMs: number,
  targetPadBytes: number,
  pathEnv: string | undefined,
) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const schemaParts = tables.map(
    ({ name }) =>
      `CREATE TABLE ${name} (` +
      `id TEXT PRIMARY KEY, model TEXT, cost REAL, ` +
      `tokens_input INTEGER, tokens_output INTEGER, tokens_reasoning INTEGER, tokens_cache_read INTEGER, ` +
      `time_created INTEGER, time_updated INTEGER);`,
  );
  schemaParts.push("CREATE TABLE pad (k INTEGER PRIMARY KEY, v TEXT);");
  const schema = schemaParts.join("\n");
  const modelJson = JSON.stringify({ id: "gpt-5", providerID: "openai" });

  if (nativeSqlite) {
    const db = new nativeSqlite.DatabaseSync(dbPath);
    try {
      db.exec(schema);
      for (const { name, rowId } of tables) {
        db.prepare(`INSERT INTO ${name} VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
          rowId,
          modelJson,
          0.1,
          100,
          20,
          0,
          0,
          updatedMs,
          updatedMs,
        );
      }
      if (targetPadBytes > 0) {
        db.prepare("INSERT INTO pad VALUES (?, ?)").run(1, "x".repeat(targetPadBytes));
      }
    } finally {
      db.close();
    }
    return;
  }
  const python3 = findExecutable("python3", pathEnv);
  if (!python3) {
    throw new Error("Neither node:sqlite nor python3 is available to build OpenCode test fixture.");
  }
  const script = [
    "import json, sqlite3, sys",
    "con = sqlite3.connect(sys.argv[1])",
    "con.executescript(sys.argv[2])",
    "tables = json.loads(sys.argv[3])",
    "model_json = sys.argv[4]",
    "updated_ms = int(sys.argv[5])",
    "pad_bytes = int(sys.argv[6])",
    "for t in tables:",
    "    con.execute(f'INSERT INTO {t[\"name\"]} VALUES (?,?,?,?,?,?,?,?,?)', (t['rowId'], model_json, 0.1, 100, 20, 0, 0, updated_ms, updated_ms))",
    "if pad_bytes > 0:",
    "    con.execute('INSERT INTO pad VALUES (?, ?)', (1, 'x' * pad_bytes))",
    "con.commit()",
    "con.close()",
  ].join("\n");
  execFileSync(python3, [
    "-c",
    script,
    dbPath,
    schema,
    JSON.stringify(tables),
    modelJson,
    String(updatedMs),
    String(targetPadBytes),
  ]);
}

function writeClaudeJsonl(filePath: string, timestampMs: number, inputTokens: number) {
  const line = JSON.stringify({
    timestamp: new Date(timestampMs).toISOString(),
    message: {
      model: "claude-sonnet-4-5",
      usage: { input_tokens: inputTokens, output_tokens: 10, cache_read_input_tokens: 0 },
    },
  });
  fs.writeFileSync(filePath, `${line}\n`, "utf8");
  const d = new Date(timestampMs);
  fs.utimesSync(filePath, d, d);
}

function writeCodexJsonl(filePath: string, timestampMs: number, inputTokens: number) {
  const lines = [
    JSON.stringify({ type: "turn_context", payload: { model: "gpt-5-codex" } }),
    JSON.stringify({
      timestamp: new Date(timestampMs).toISOString(),
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          last_token_usage: {
            input_tokens: inputTokens,
            cached_input_tokens: 0,
            output_tokens: 15,
            reasoning_output_tokens: 5,
          },
        },
      },
    }),
  ];
  fs.writeFileSync(filePath, `${lines.join("\n")}\n`, "utf8");
  const d = new Date(timestampMs);
  fs.utimesSync(filePath, d, d);
}

test("TTL cache serves 90d superset sliced across range tabs with zero extra JSONL reads", async () => {
  const fx = setupFixture();
  const origReadFile = fs.promises.readFile;
  let jsonlReads = 0;
  fs.promises.readFile = (async (...args: Parameters<typeof origReadFile>) => {
    if (String(args[0]).endsWith(".jsonl")) jsonlReads += 1;
    return origReadFile.apply(fs.promises, args);
  }) as typeof origReadFile;

  try {
    const now = Date.now();
    writeClaudeJsonl(path.join(fx.claudeProject, "d60.jsonl"), now - 60 * DAY_MS, 100);
    writeClaudeJsonl(path.join(fx.claudeProject, "d20.jsonl"), now - 20 * DAY_MS, 200);
    writeClaudeJsonl(path.join(fx.claudeProject, "d3.jsonl"), now - 3 * DAY_MS, 300);
    writeCodexJsonl(path.join(fx.codexSessions, "h6.jsonl"), now - 6 * 3600_000, 400);

    const r90 = await collectLocalUsage(90);
    assert.equal(r90.records.length, 4);
    assert.equal(jsonlReads, 4);

    const r30 = await collectLocalUsage(30);
    const r7 = await collectLocalUsage(7);
    const r1 = await collectLocalUsage(1);

    assert.equal(r30.records.length, 3);
    assert.equal(r7.records.length, 2);
    assert.equal(r1.records.length, 1);
    assert.equal(r1.records[0]?.agentId, "codex");
    assert.equal(jsonlReads, 4);
    assert.equal(r30.fetchedAt, r90.fetchedAt);
    assert.equal(r7.fetchedAt, r90.fetchedAt);
    assert.equal(r1.fetchedAt, r90.fetchedAt);
  } finally {
    fs.promises.readFile = origReadFile;
    fx.cleanup();
  }
});

test("refresh=1 bypasses TTL cache and mtime/size changes invalidate JSONL LRU entries", async () => {
  const fx = setupFixture();
  const origReadFile = fs.promises.readFile;
  const readsByFile = new Map<string, number>();
  fs.promises.readFile = (async (...args: Parameters<typeof origReadFile>) => {
    const file = String(args[0]);
    if (file.endsWith(".jsonl")) {
      readsByFile.set(file, (readsByFile.get(file) ?? 0) + 1);
    }
    return origReadFile.apply(fs.promises, args);
  }) as typeof origReadFile;

  try {
    const now = Date.now();
    const unchangedFile = path.join(fx.claudeProject, "unchanged.jsonl");
    const updatedFile = path.join(fx.codexSessions, "updated.jsonl");
    writeClaudeJsonl(unchangedFile, now - 2 * 3600_000, 100);
    writeCodexJsonl(updatedFile, now - 2 * 3600_000, 200);

    const initial = await collectLocalUsage(7);
    assert.equal(initial.records.length, 2);
    assert.equal(readsByFile.get(unchangedFile), 1);
    assert.equal(readsByFile.get(updatedFile), 1);

    // Update the Codex file with an extra token_count line and a newer mtime.
    const extraLine = JSON.stringify({
      timestamp: new Date(now - 1 * 3600_000).toISOString(),
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          last_token_usage: {
            input_tokens: 500,
            cached_input_tokens: 0,
            output_tokens: 25,
            reasoning_output_tokens: 0,
          },
        },
      },
    });
    fs.appendFileSync(updatedFile, `${extraLine}\n`, "utf8");
    const bumped = new Date(now + 5_000);
    fs.utimesSync(updatedFile, bumped, bumped);

    // Without refresh, TTL cache returns the prior snapshot.
    const cached = await collectLocalUsage(7);
    assert.equal(cached.records.length, 2);
    assert.equal(readsByFile.get(updatedFile), 1);
    assert.equal(cached.fetchedAt, initial.fetchedAt);

    // With refresh: true, TTL is bypassed; unchanged JSONL stays cached while updated JSONL re-parses.
    const fresh = await collectLocalUsage(7, { refresh: true });
    assert.equal(fresh.records.length, 3);
    assert.equal(readsByFile.get(unchangedFile), 1);
    assert.equal(readsByFile.get(updatedFile), 2);
  } finally {
    fs.promises.readFile = origReadFile;
    fx.cleanup();
  }
});

test("concurrent collectLocalUsage calls coalesce into one in-flight fetch", async () => {
  const fx = setupFixture();
  const origReadFile = fs.promises.readFile;
  let releaseRead!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  let notifyStarted!: () => void;
  const readStarted = new Promise<void>((resolve) => {
    notifyStarted = resolve;
  });
  let jsonlReads = 0;

  fs.promises.readFile = (async (...args: Parameters<typeof origReadFile>) => {
    if (String(args[0]).endsWith(".jsonl")) {
      jsonlReads += 1;
      notifyStarted();
      await gate;
    }
    return origReadFile.apply(fs.promises, args);
  }) as typeof origReadFile;

  try {
    const now = Date.now();
    const claudeFile = path.join(fx.claudeProject, "shared.jsonl");
    const olderLine = JSON.stringify({
      timestamp: new Date(now - 45 * DAY_MS).toISOString(),
      message: {
        model: "claude-sonnet-4-5",
        usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0 },
      },
    });
    const recentLine = JSON.stringify({
      timestamp: new Date(now - 2 * DAY_MS).toISOString(),
      message: {
        model: "claude-sonnet-4-5",
        usage: { input_tokens: 200, output_tokens: 20, cache_read_input_tokens: 0 },
      },
    });
    fs.writeFileSync(claudeFile, `${olderLine}\n${recentLine}\n`, "utf8");

    const p90 = collectLocalUsage(90);
    await readStarted;
    const p7 = collectLocalUsage(7);
    releaseRead();

    const [r90, r7] = await Promise.all([p90, p7]);
    assert.equal(jsonlReads, 1);
    assert.equal(r90.fetchedAt, r7.fetchedAt);
    assert.equal(r90.records.length, 2);
    assert.equal(r7.records.length, 1);
  } finally {
    releaseRead();
    fs.promises.readFile = origReadFile;
    fx.cleanup();
  }
});

test("Copilot 4001-row out-of-order DB keeps newest event both cold and warm after 90d fetch", async () => {
  const fx = setupFixture();
  try {
    if (!nativeSqlite) {
      assert.ok(
        ensureSqliteReaderOnPath(fx.emptyBin, fx.originalPath),
        "sqlite3 or python3 must exist on Node 20",
      );
    }
    const now = Date.now();
    const recentIso = new Date(now - 60 * 60_000).toISOString();
    const olderIso = new Date(now - 48 * 60 * 60_000).toISOString();
    const dbPath = path.join(fx.homeDir, ".copilot", "session-store.db");
    createCopilotOutOfOrderDb(dbPath, recentIso, olderIso, fx.originalPath);

    // Cold 24h query returns the 1 recent row (id=0), even with 4000 newer-id rows at 48h ago.
    const cold1 = await collectLocalUsage(1);
    assert.equal(cold1.records.length, 1);
    assert.equal(cold1.records[0]?.id, "cp:0");

    // Reset cache, populate the 90d superset (which hits LIMIT 4000 -> truncated),
    // then verify 24h bypasses the truncated 90d cache and returns the 1 recent row.
    clearLocalUsageCache();
    const warm90 = await collectLocalUsage(90);
    assert.equal(warm90.records.length, 4000);
    assert.ok(warm90.records.some((r) => r.id === "cp:0"));

    await new Promise((resolve) => setTimeout(resolve, 10));
    const afterWarm1 = await collectLocalUsage(1);
    assert.equal(afterWarm1.records.length, 1);
    assert.equal(afterWarm1.records[0]?.id, "cp:0");
    assert.ok(afterWarm1.fetchedAt > warm90.fetchedAt);
  } finally {
    fx.cleanup();
  }
});

test("rotating OPENROUTER_API_KEY misses cached quota and refresh=1 clears openCodeTableCache", async () => {
  const fx = setupFixture();
  const origFetch = globalThis.fetch;
  const authHeaders: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("openrouter.ai/api/v1/key")) {
      const auth = new Headers(init?.headers).get("Authorization") ?? "";
      authHeaders.push(auth);
      const isSecond = auth.includes("key-beta");
      return new Response(
        JSON.stringify({
          data: {
            usage: isSecond ? 8 : 1,
            limit: 10,
            limit_remaining: isSecond ? 2 : 9,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }) as typeof fetch;

  try {
    if (!nativeSqlite) {
      assert.ok(
        ensureSqliteReaderOnPath(fx.emptyBin, fx.originalPath),
        "sqlite3 or python3 must exist on Node 20",
      );
    }
    const now = Date.now();
    const fixedTime = new Date(Math.floor(now / 1000) * 1000);
    const ocPath = path.join(fx.homeDir, ".local", "share", "opencode", "opencode.db");
    const altPath = path.join(fx.root, "opencode-v2.db");
    createOpenCodeDb(
      ocPath,
      [{ name: "session", rowId: "old-session" }],
      now - 3600_000,
      9000,
      fx.originalPath,
    );
    fs.utimesSync(ocPath, fixedTime, fixedTime);
    const initialStat = fs.statSync(ocPath);

    process.env.OPENROUTER_API_KEY = "sk-or-key-alpha";
    const first = await collectLocalUsage(7);
    assert.equal(authHeaders.length, 1);
    assert.equal(first.quotas.find((q) => q.agentId === "api")?.bars[0]?.leftPct, 90);
    assert.deepEqual(
      first.records.filter((r) => r.agentId === "opencode").map((r) => r.id),
      ["oc:old-session"],
    );

    // Same key hits TTL cache.
    const cached = await collectLocalUsage(7);
    assert.equal(authHeaders.length, 1);
    assert.equal(cached.fetchedAt, first.fetchedAt);

    // Rotating the key misses the previous scope cache and fetches the new key's quota.
    // Replacing opencode.db with both `session` and `session_v2` at identical mtime+size
    // keeps `session` query succeeding so openCodeTableCache stays warm until refresh=1.
    const altTables: Array<{ name: "session" | "session_v2"; rowId: string }> = [
      { name: "session", rowId: "old-session" },
      { name: "session_v2", rowId: "new-session" },
    ];
    createOpenCodeDb(altPath, altTables, now - 3600_000, 0, fx.originalPath);
    const altStat = fs.statSync(altPath);
    if (altStat.size !== initialStat.size) {
      const targetSize = Math.max(altStat.size, initialStat.size);
      if (altStat.size < targetSize) {
        fs.rmSync(altPath, { force: true });
        createOpenCodeDb(altPath, altTables, now - 3600_000, targetSize - altStat.size - 128, fx.originalPath);
      }
    }
    const finalAltStat = fs.statSync(altPath);
    assert.equal(finalAltStat.size, initialStat.size);
    fs.copyFileSync(altPath, ocPath);
    fs.utimesSync(ocPath, fixedTime, fixedTime);

    process.env.OPENROUTER_API_KEY = "sk-or-key-beta";
    const rotated = await collectLocalUsage(7);
    assert.equal(authHeaders.length, 2);
    assert.equal(rotated.quotas.find((q) => q.agentId === "api")?.bars[0]?.leftPct, 20);
    assert.deepEqual(
      rotated.records.filter((r) => r.agentId === "opencode").map((r) => r.id),
      ["oc:old-session"],
    );

    const refreshed = await collectLocalUsage(7, { refresh: true });
    assert.equal(authHeaders.length, 3);
    assert.equal(refreshed.quotas.find((q) => q.agentId === "api")?.bars[0]?.leftPct, 20);
    assert.deepEqual(
      refreshed.records
        .filter((r) => r.agentId === "opencode")
        .map((r) => r.id)
        .sort(),
      ["oc:new-session", "oc:old-session"],
    );
  } finally {
    globalThis.fetch = origFetch;
    fx.cleanup();
  }
});

test("composer quota reads remaining percentages and absolute reset times from Codex", async () => {
  const fx = setupFixture();
  try {
    const reset = Math.floor(Date.now() / 1000) + 3600;
    fs.writeFileSync(path.join(fx.codexSessions, "quota.jsonl"), JSON.stringify({
      timestamp: new Date().toISOString(),
      type: "event_msg",
      payload: {
        type: "token_count",
        rate_limits: {
          primary: { used_percent: 95, window_minutes: 300, resets_at: reset },
          secondary: { used_percent: 30, resets_at: reset + 86400 },
        },
      },
    }));
    const quota = await readCodexQuota();
    assert.deepEqual(quota?.bars.map(bar => [bar.leftPct, bar.resetsAtMs]), [
      [5, reset * 1000],
      [70, (reset + 86400) * 1000],
    ]);
  } finally {
    fx.cleanup();
  }
});
