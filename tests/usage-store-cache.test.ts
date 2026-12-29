import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearLocalUsageCache, collectLocalUsage } from "@/lib/acp/usage-store";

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

  return { root, homeDir, codexSessions, claudeProject, cleanup };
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
