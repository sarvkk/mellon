import { withTempEnv } from "./temp-env";
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { writeFileAtomicSync, readJsonWithBackupFallback } from "@/lib/fs-atomic";
import { backupFile, maybeBackupBeforeAppUpdate } from "@/lib/backup";
import {
  SCHEMA_VERSIONS,
  UnsupportedSchemaVersionError,
  loadVersionedJson,
  migrateDocument,
} from "@/lib/store-schema";
import { getLocalDatabase, openLocalDatabase, UnsupportedDbSchemaError } from "@/lib/local-db";
import {
  importLegacyProjectTracks,
  readWorkspace,
  writeWorkspace,
  type WorkspaceSnapshot,
} from "@/lib/workspace-store";
import {
  appendTurnEvent,
  cancelTurnForTrack,
  completeTurn,
  createTurn,
  getActiveTurnForTrack,
  getTurn,
  initializeTurnJournal,
  listTurns,
  resetTurnBrokerForTests,
  setTurnCancelHandler,
  subscribeTurn,
  type TurnEvent,
} from "@/lib/acp/turn-broker";
import {
  listRecoverableTurns,
  patchWorkspaceForClient,
  saveWorkspaceForClient,
} from "@/lib/workspace-service";
import { TurnJournal, type ReadSync } from "@/lib/acp/turn-journal";
import { WorkerLanePool } from "@/lib/acp/worker-lanes";
import {
  preprocessStreamingMarkdown,
  splitMarkdownBlocks,
  stripAgentControlTags,
} from "@/lib/markdown-preprocess";

test("writeFileAtomicSync writes atomically, keeps a backup, and ignores stale temp files", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-atomic-"));
  try {
    const file = path.join(tmp, "tracks.json");
    writeFileAtomicSync(file, JSON.stringify({ version: 1, sessions: ["a"] }), { backup: true });
    writeFileAtomicSync(file, JSON.stringify({ version: 1, sessions: ["a", "b"] }), {
      backup: true,
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {
      version: 1,
      sessions: ["a", "b"],
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(`${file}.bak`, "utf8")), {
      version: 1,
      sessions: ["a"],
    });
    const leftovers = fs.readdirSync(tmp).filter((name) => name.endsWith(".tmp"));
    assert.deepEqual(leftovers, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("legacy JSON stores migrate to the current schema with a pre-migration backup", async () => {
  await withTempEnv(async (tmp) => {
    const file = path.join(tmp, "tracks.json");
    fs.writeFileSync(
      file,
      JSON.stringify({ sessions: [{ id: "t1", title: "Legacy" }], turnsByTrack: {} }),
      "utf8",
    );
    const loaded = await loadVersionedJson<{ version: number; sessions: unknown[] }>(
      file,
      "tracks",
    );
    assert.equal(loaded?.version, SCHEMA_VERSIONS.tracks);
    assert.equal(loaded?.sessions.length, 1);

    const onDisk = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(onDisk.version, SCHEMA_VERSIONS.tracks);

    const backups = fs
      .readdirSync(path.join(tmp, "backups"))
      .filter((name) => name.includes("pre-migrate-legacy"));
    assert.equal(backups.length, 1);
  });
});

test("newer schema versions are rejected without overwriting user data", async () => {
  await withTempEnv(async (tmp) => {
    const file = path.join(tmp, "tracks.json");
    const future = JSON.stringify({ version: 99, sessions: [{ id: "future" }] });
    fs.writeFileSync(file, future, "utf8");
    await assert.rejects(
      loadVersionedJson(file, "tracks"),
      (err: unknown) => err instanceof UnsupportedSchemaVersionError,
    );
    assert.equal(fs.readFileSync(file, "utf8"), future);
    assert.throws(
      () => migrateDocument("projects", { version: 5, paths: [] }),
      UnsupportedSchemaVersionError,
    );
  });
});

test("backupFile and pre-update backups snapshot stores once per app version change", async () => {
  await withTempEnv(async (tmp) => {
    const store = path.join(tmp, "profile.json");
    fs.writeFileSync(store, JSON.stringify({ name: "learner" }), "utf8");
    const copied = backupFile(store, "manual");
    assert.ok(copied && fs.existsSync(copied));

    const first = maybeBackupBeforeAppUpdate({ appVersion: "1.0.0", homeDir: tmp });
    assert.equal(first.created, false);

    (await openLocalDatabase({ dbPath: path.join(tmp, "mellon.db") })).close();
    const second = maybeBackupBeforeAppUpdate({ appVersion: "1.1.0", homeDir: tmp });
    assert.equal(second.created, true);
    assert.ok(second.backupDir && fs.existsSync(path.join(second.backupDir, "mellon.db")));

    const third = maybeBackupBeforeAppUpdate({ appVersion: "1.1.0", homeDir: tmp });
    assert.equal(third.created, false);
  });
});

test("SQLite workspace store persists tracks, turns, and drafts across reopen and partial saves", async () => {
  await withTempEnv(async (tmp) => {
    const dbPath = path.join(tmp, "mellon.db");
    const db = await openLocalDatabase({ dbPath });
    assert.equal(db.schemaVersion, 4);
    assert.equal(db.get<{ user_version: number }>("PRAGMA user_version")?.user_version, 4);

    const snapshot: WorkspaceSnapshot = {
      sessions: [
        { id: "track-1", title: "Async IO", agentId: "claude", updatedAt: "now" },
        { id: "track-2", title: "Rust", agentId: "codex", updatedAt: "now" },
      ],
      turnsByTrack: {
        "track-1": [
          { id: "turn-1", prompt: "Explain epoll", answerMarkdown: "epoll is..." },
          { id: "turn-2", prompt: "/quiz", answerMarkdown: "" },
        ],
      },
      drafts: [],
      draftsByTrack: { "track-2": "half-written rust question" },
      composerDraft: "",
      activeSessionId: "track-1",
      selectedModels: { claude: "sonnet" },
      selectedEfforts: { claude: "high" },
      showCalibration: false,
    };
    writeWorkspace(db, snapshot);

    // Partial drafts-only save must not delete tracks/turns.
    writeWorkspace(db, { draftsByTrack: { "track-2": "updated draft" } });

    const read = readWorkspace(db);
    assert.equal(read.sessions.length, 2);
    assert.equal(read.turnsByTrack["track-1"].length, 2);
    assert.equal(read.draftsByTrack["track-2"], "updated draft");
    assert.equal(read.activeSessionId, "track-1");
    assert.equal(read.selectedModels?.claude, "sonnet");
    assert.equal(read.showCalibration, false);
    db.close();

    const rawFile = fs.readFileSync(dbPath);
    assert.equal(rawFile.subarray(0, 15).toString("utf8"), "SQLite format 3");

    const reopened = await openLocalDatabase({ dbPath });
    const again = readWorkspace(reopened);
    assert.equal(again.sessions.length, 2);
    assert.equal(again.turnsByTrack["track-1"][0].prompt, "Explain epoll");
    assert.equal(again.draftsByTrack["track-2"], "updated draft");

    // Deleting a track cascades its turns and draft.
    writeWorkspace(reopened, { sessions: [snapshot.sessions[1]], turnsByTrack: {} });
    const trimmed = readWorkspace(reopened);
    assert.deepEqual(
      trimmed.sessions.map((s) => s.id),
      ["track-2"],
    );
    assert.equal(trimmed.turnsByTrack["track-1"], undefined);
    reopened.close();
  });
});

test("readWorkspace strips legacy persisted rawWireEvents on hydration", async () => {
  const db = await openLocalDatabase({ inMemory: true });
  try {
    writeWorkspace(db, {
      sessions: [{ id: "track-1", title: "Legacy wire track", agentId: "claude", updatedAt: "now" }],
      turnsByTrack: {
        "track-1": [
          {
            id: "turn-1",
            prompt: "Explain epoll",
            answerMarkdown: "epoll scales O(events)",
            rawWireEvents: [
              { timestamp: "2026-12-29T09:00:00.000Z", direction: "in", payload: { huge: "frame" } },
            ],
          },
        ],
      },
    });
    const hydrated = readWorkspace(db);
    assert.deepEqual(hydrated.turnsByTrack["track-1"][0].rawWireEvents, []);
    assert.equal(hydrated.turnsByTrack["track-1"][0].answerMarkdown, "epoll scales O(events)");
  } finally {
    db.close();
  }
});

test("legacy project .mellon/tracks.json is imported into SQLite idempotently", async () => {
  await withTempEnv(async (tmp) => {
    const projectDir = path.join(tmp, "project");
    fs.mkdirSync(path.join(projectDir, ".mellon"), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, ".mellon", "tracks.json"),
      JSON.stringify({
        sessions: [{ id: "legacy-track", title: "Old track" }],
        turnsByTrack: {
          "legacy-track": [{ id: "legacy-turn", prompt: "old", answerMarkdown: "answer" }],
        },
      }),
      "utf8",
    );
    const db = await openLocalDatabase({ dbPath: process.env.MELLON_DB_PATH });
    const first = await importLegacyProjectTracks(db, [projectDir]);
    assert.equal(first.tracksImported, 1);
    assert.equal(first.turnsImported, 1);
    const second = await importLegacyProjectTracks(db, [projectDir]);
    assert.equal(second.tracksImported, 0);
    const ws = readWorkspace(db);
    assert.equal(ws.sessions[0].id, "legacy-track");
    assert.equal(ws.turnsByTrack["legacy-track"][0].id, "legacy-turn");
    writeWorkspace(db, { sessions: [] });
    db.close();

    const reopened = await openLocalDatabase({ dbPath: process.env.MELLON_DB_PATH });
    try {
      const restarted = await importLegacyProjectTracks(reopened, [projectDir]);
      assert.equal(restarted.tracksImported, 0, "deleted legacy tracks must stay deleted after restart");
      assert.deepEqual(readWorkspace(reopened).sessions, []);
      assert.deepEqual(readWorkspace(reopened).turnsByTrack, {});
    } finally {
      reopened.close();
    }
  });
});

test("opening a database from a newer schema fails safely", async () => {
  await withTempEnv(async (tmp) => {
    const dbPath = path.join(tmp, "mellon.db");
    const db = await openLocalDatabase({ dbPath });
    db.exec("PRAGMA user_version = 99");
    db.close();
    await assert.rejects(
      openLocalDatabase({ dbPath }),
      (err: unknown) => err instanceof UnsupportedDbSchemaError,
    );
  });
});

test("turn broker buffers events, replays from a cursor, and supports late subscribers", async () => {
  resetTurnBrokerForTests();
  try {
    const turn = createTurn({
      turnId: "turn-broker-1",
      trackId: "track-a",
      agentId: "claude",
      prompt: "hello",
      learningMode: "explain",
    });
    assert.equal(getActiveTurnForTrack("track-a")?.turnId, turn.turnId);
    const liveEvents: TurnEvent[] = [];
    const liveEnds: string[] = [];
    const liveSub = subscribeTurn(turn.turnId, 0, {
      onEvent: (e) => liveEvents.push(e),
      onEnd: (status) => liveEnds.push(status),
    });
    appendTurnEvent(turn.turnId, "delta", { text: "a" });
    appendTurnEvent(turn.turnId, "delta", { text: "b" });
    appendTurnEvent(turn.turnId, "done", { mode: "live" });
    completeTurn(turn.turnId, "done");
    assert.equal(liveEvents.length, 3);
    assert.deepEqual(liveEnds, ["done"]);
    assert.equal(getActiveTurnForTrack("track-a"), undefined);
    assert.equal(getTurn(turn.turnId)?.status, "done");
    liveSub.unsubscribe();

    const replayed: TurnEvent[] = [];
    let replayedEnd = "";
    subscribeTurn(turn.turnId, 1, {
      onEvent: (e) => replayed.push(e),
      onEnd: (status) => {
        replayedEnd = status;
      },
    });
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    assert.deepEqual(
      replayed.map((e) => e.seq),
      [2, 3],
    );
    assert.equal(replayedEnd, "done");
    assert.equal(listTurns({ trackId: "track-a" }).length, 1);
  } finally {
    resetTurnBrokerForTests();
  }
});

test("cancelling a turn runs its registered cancel handler", () => {
  resetTurnBrokerForTests();
  try {
    createTurn({ turnId: "turn-cancel", trackId: "t", agentId: "codex", prompt: "x" });
    let cancelled = false;
    setTurnCancelHandler("turn-cancel", () => {
      cancelled = true;
    });
    assert.equal(cancelTurnForTrack("t"), true);
    assert.equal(cancelled, true);
    completeTurn("turn-cancel", "done");
    assert.equal(cancelTurnForTrack("t"), false);
  } finally {
    resetTurnBrokerForTests();
  }
});

test("worker lanes isolate a hung task from control work and other lanes", async () => {
  const lanes = new WorkerLanePool();
  const order: string[] = [];
  const hung = lanes.run("turn:a", () => new Promise<void>(() => undefined));
  const queuedSameLane = lanes.run("turn:a", () => {
    order.push("same-lane-2");
  });
  const otherLane = lanes.run("turn:b", () => {
    order.push("other-lane");
  });
  await Promise.resolve();
  const control = await lanes.control(() => "control-ok");
  assert.equal(control, "control-ok");
  await otherLane;
  assert.deepEqual(order, ["other-lane"]);
  assert.equal(lanes.pending("turn:a"), 2);
  void hung;
  void queuedSameLane;
});

test("markdown preprocessing stays linear on unclosed math delimiters and preserves code", () => {
  const adversarial = "\\(".repeat(40_000) + "\\[".repeat(40_000);
  const started = Date.now();
  const processed = preprocessStreamingMarkdown(adversarial, true);
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 1500, `expected linear preprocess, took ${elapsed}ms`);
  assert.ok(processed.length > 0);

  const sample =
    "Text \\(a+b\\) and \\[x^2\\]\n```ts\nconst x = \"\\\\(\";\n```\nInline `\\(keep\\)` end";
  const out = preprocessStreamingMarkdown(sample, false);
  assert.ok(out.includes("$a+b$"));
  assert.ok(out.includes("$$\nx^2\n$$"));
  assert.ok(out.includes('const x = "\\\\(";'));
  assert.ok(out.includes("`\\(keep\\)`"));

  const streamingCode = "before\n```js\nconst a = 1;";
  const closed = preprocessStreamingMarkdown(streamingCode, true);
  assert.ok(closed.trimEnd().endsWith("```"));

  const blocks = splitMarkdownBlocks("# Title\n\npara\n\n$$\nx\n$$\n\n```\ncode\n```");
  assert.equal(blocks.length, 4);

  const raw = "Intro.<final_answer> /src/a.ts:1-2 </final_answer>The app works.Plan saved.";
  const cleaned = stripAgentControlTags(raw);
  assert.ok(!cleaned.includes("final_answer"));
  const normalized = preprocessStreamingMarkdown(cleaned, false);
  assert.ok(normalized.includes("Intro.\n\n"));
  assert.ok(normalized.includes("The app works.\n\nPlan saved."));
});

test("readJsonWithBackupFallback recovers a truncated file from .bak", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-bak-"));
  try {
    const file = path.join(tmp, "graph.json");
    fs.writeFileSync(file, "{broken", "utf8");
    fs.writeFileSync(`${file}.bak`, JSON.stringify({ nodes: [1] }), "utf8");
    assert.deepEqual(readJsonWithBackupFallback(file), { nodes: [1] });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a restarted broker replays saved output and never re-executes an interrupted ID", async () => {
  await withTempEnv(async (dir) => {
    const { initializeTurnJournal } = await import("@/lib/acp/turn-broker");
    const input = { turnId: "interrupted-1", trackId: "track-recovery", agentId: "codex", prompt: "hello" } as const;
    initializeTurnJournal(dir);
    createTurn(input);
    appendTurnEvent(input.turnId, "delta", { text: "saved before crash" });
    appendTurnEvent(input.turnId, "permission", { requestId: "expired" });
    resetTurnBrokerForTests();
    initializeTurnJournal(dir);
    try {
      assert.equal(createTurn(input).status, "error");
      assert.equal(getActiveTurnForTrack(input.trackId), undefined);
      const events: TurnEvent[] = [];
      subscribeTurn(input.turnId, 0, { onEvent: (event) => events.push(event), onEnd() {} });
      assert.deepEqual(events.map(({ event }) => event), ["delta", "error"]);
      assert.deepEqual(events[0].data, { text: "saved before crash" });
      assert.match(String((events[1].data as { message: string }).message), /interrupted/i);
    } finally {
      resetTurnBrokerForTests();
    }
  });
});

test("two workspace editors cannot overwrite each other's tracks with stale snapshots", async () => {
  const db = await openLocalDatabase({ inMemory: true });
  try {
    const before = readWorkspace(db);
    const first = writeWorkspace(db, {
      sessions: [{ id: "first-track" }],
      expectedRevision: before.revision ?? null,
    });
    assert.throws(() => writeWorkspace(db, {
      sessions: [{ id: "second-track" }],
      expectedRevision: before.revision ?? null,
    }), /changed in another window/i);
    assert.notEqual(first.revision, before.revision);
    assert.deepEqual(readWorkspace(db).sessions.map(({ id }) => id), ["first-track"]);
    writeWorkspace(db, { draftsByTrack: { "first-track": "draft" }, expectedRevision: null });
    assert.equal(readWorkspace(db).draftsByTrack["first-track"], "draft");
  } finally {
    db.close();
  }
});

test("a corrupt workspace can be restored from a validated snapshot", async () => {
  await withTempEnv(async (dir) => {
    const { restoreWorkspaceDatabase } = await import("@/lib/local-db");
    const dbPath = path.join(dir, "mellon.db");
    const db = await openLocalDatabase({ dbPath });
    writeWorkspace(db, { sessions: [{ id: "valuable-study-track" }] });
    db.close();

    const backupPath = backupFile(dbPath, "restore-test", dir);
    assert.ok(backupPath);
    fs.writeFileSync(dbPath, "damaged database");
    await assert.rejects(openLocalDatabase({ dbPath }), /workspace database is corrupt/i);
    await assert.rejects(restoreWorkspaceDatabase(dbPath, dbPath));
    const preserved = await restoreWorkspaceDatabase(dbPath, backupPath);
    assert.equal(fs.readFileSync(preserved, "utf8"), "damaged database");

    const restored = await openLocalDatabase({ dbPath });
    try {
      assert.equal(readWorkspace(restored).sessions[0].id, "valuable-study-track");
    } finally {
      restored.close();
    }
  });
});

test("a failed SQLite migration preserves the prior schema and a restore snapshot", async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    const db = await openLocalDatabase({ dbPath });
    writeWorkspace(db, { sessions: [{ id: "before-failed-migration" }] });
    db.exec("PRAGMA user_version = 2");
    db.close();

    // An existing table with the proposed name forces the v3 migration to fail.
    const before = fs.readFileSync(dbPath);
    await assert.rejects(openLocalDatabase({ dbPath }), /already exists/i);
    assert.deepEqual(fs.readFileSync(dbPath), before);
    const snapshots = fs.readdirSync(path.join(dir, "backups"));
    const backup = snapshots.find((name) => name.includes("pre-migrate-db-v2"));
    assert.ok(backup);
    // A native snapshot can change the physical page layout.
    const snapshot = path.join(dir, "backups", backup);
    const sqlite = process.getBuiltinModule?.("node:sqlite");
    if (sqlite) {
      const saved = new sqlite.DatabaseSync(snapshot, { readOnly: true });
      try {
        assert.equal(saved.prepare("PRAGMA user_version").get()?.user_version, 2);
        assert.equal(saved.prepare("SELECT id FROM tracks").get()?.id, "before-failed-migration");
      } finally {
        saved.close();
      }
    } else {
      assert.deepEqual(fs.readFileSync(snapshot), before);
    }
  });
});

test("a SIGKILL after publishing a delta leaves that output recoverable", { timeout: 15_000 }, async () => {
  await withTempEnv(async (dir) => {
    const loader = pathToFileURL(path.resolve("scripts/ts-test-loader.mjs")).href;
    const register = `import { register } from "node:module"; register(${JSON.stringify(loader)}, import.meta.url);`;
    const code = `
      import { appendTurnEvent, createTurn, initializeTurnJournal } from "./src/lib/acp/turn-broker.ts";
      initializeTurnJournal(process.env.MELLON_HOME);
      const turn = createTurn({ turnId: "kill-test", trackId: "track", prompt: "test", agentId: "codex" });
      appendTurnEvent(turn.turnId, "delta", { text: "acknowledged delta" });
      process.send("delta saved");
      setInterval(() => {}, 1000);
    `;
    const processWithTurn = spawn(process.execPath, [
      "--import", `data:text/javascript,${encodeURIComponent(register)}`,
      "--input-type=module", "--eval", code,
    ], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
    try {
      const ready = await Promise.race([
        once(processWithTurn, "message").then(([message]) => message),
        once(processWithTurn, "exit").then(([code]) => { throw new Error(`Journal writer exited (${code}).`); }),
      ]);
      assert.equal(ready, "delta saved");
      const killed = once(processWithTurn, "exit");
      processWithTurn.kill("SIGKILL");
      await killed;

      const { initializeTurnJournal } = await import("@/lib/acp/turn-broker");
      const journalDir = path.join(dir, "turn-journal");
      const file = fs.readdirSync(journalDir)[0];
      fs.appendFileSync(path.join(journalDir, file), '{"seq":2,"event":"del');
      resetTurnBrokerForTests();
      initializeTurnJournal(dir);
      const events: TurnEvent[] = [];
      subscribeTurn("kill-test", 0, { onEvent: (event) => events.push(event), onEnd() {} });
      assert.deepEqual(events.map(({ seq, event }) => [seq, event]), [[1, "delta"], [2, "error"]]);
      assert.deepEqual(events[0].data, { text: "acknowledged delta" });
    } finally {
      processWithTurn.kill("SIGKILL");
      resetTurnBrokerForTests();
    }
  });
});

test("clearing the workspace does not resurrect completed journal turns", async () => {
  await withTempEnv(async (dir) => {
    initializeTurnJournal(dir);
    const turn = createTurn({
      turnId: "cleared-turn",
      trackId: "cleared-track",
      agentId: "codex",
      prompt: "Why does a compass point north?",
    });
    appendTurnEvent(turn.turnId, "delta", { text: "done" });
    completeTurn(turn.turnId, "done");
    await saveWorkspaceForClient({
      sessions: [{ id: "cleared-track", title: "Why does a compass point north?" }],
    });
    await saveWorkspaceForClient({ sessions: [] });
    try {
      assert.deepEqual(await listRecoverableTurns({}), []);
    } finally {
      resetTurnBrokerForTests();
    }
  });
});

test("workspace-service batches turn receipts, reads only session IDs, and chunks receipt lookups", async () => {
  await withTempEnv(async (dir) => {
    initializeTurnJournal(dir);
    try {
      // Running-only turns must not open or create the SQLite database.
      createTurn({ turnId: "cold-running", trackId: "keep", agentId: "codex", prompt: "hi" });
      const coldTurns = await listRecoverableTurns({});
      assert.deepEqual(coldTurns.map((t) => t.turnId), ["cold-running"]);
      assert.equal(fs.existsSync(process.env.MELLON_DB_PATH!), false);

      const db = await getLocalDatabase();
      await saveWorkspaceForClient({
        sessions: [{ id: "keep", title: "Keep" }, { id: "drop", title: "Drop" }],
      });

      let readCount = 0;
      let readRows = 0;
      let txCount = 0;
      const origAll = db.all.bind(db);
      const origTx = db.transaction.bind(db);
      db.all = <T = Record<string, unknown>>(sql: string, params?: Parameters<typeof db.all>[1]) => {
        const rows = origAll<T>(sql, params);
        readCount += 1;
        readRows += rows.length;
        return rows;
      };
      db.transaction = <T>(fn: () => T): T => {
        txCount += 1;
        return origTx(fn);
      };
      try {
        // Deleting a track with zero removable completed turns opens no receipt transaction
        // and reads only session IDs instead of the full workspace.
        readCount = 0;
        readRows = 0;
        txCount = 0;
        await patchWorkspaceForClient({ deleteTrackId: "drop" });
        assert.equal(txCount, 1);
        assert.equal(readCount, 1);
        assert.equal(readRows, 1);

        // Deleting a track with multiple removable completed turns batches receipts into one transaction
        // after reading existing receipts (skipping already-acknowledged turns).
        for (const id of ["rm-1", "rm-2", "rm-3"]) {
          createTurn({ turnId: id, trackId: "drop-2", agentId: "codex", prompt: "q" });
          appendTurnEvent(id, "delta", { text: "a" });
          completeTurn(id, "done");
        }
        db.run("INSERT INTO turn_receipts (turn_id, end_seq) VALUES (?, ?)", ["rm-1", 5]);
        readCount = 0;
        readRows = 0;
        txCount = 0;
        await patchWorkspaceForClient({ deleteTrackId: "drop-2" });
        assert.equal(txCount, 2);
        assert.equal(readCount, 2);
        assert.equal(readRows, 2);
        assert.equal(
          db.get<{ end_seq: number }>("SELECT end_seq FROM turn_receipts WHERE turn_id = ?", ["rm-1"])?.end_seq,
          5,
        );
        assert.equal(
          db.get<{ end_seq: number }>("SELECT end_seq FROM turn_receipts WHERE turn_id = ?", ["rm-2"])?.end_seq,
          1,
        );

        // Repeat deletes and saves while acknowledged turns stay in broker memory
        // open zero extra receipt write transactions.
        txCount = 0;
        await patchWorkspaceForClient({ deleteTrackId: "drop-2" });
        assert.equal(txCount, 1);
        txCount = 0;
        await saveWorkspaceForClient({ sessions: [{ id: "keep", title: "Keep" }] });
        assert.equal(txCount, 1);

        // A missing receipt row for a lastSeq === 0 turn must still be recorded once,
        // then skipped on subsequent saves.
        createTurn({ turnId: "rm-zero", trackId: "drop-3", agentId: "codex", prompt: "q" });
        completeTurn("rm-zero", "done");
        txCount = 0;
        await patchWorkspaceForClient({ deleteTrackId: "drop-3" });
        assert.equal(txCount, 2);
        assert.equal(
          db.get<{ end_seq: number }>("SELECT end_seq FROM turn_receipts WHERE turn_id = ?", ["rm-zero"])?.end_seq,
          0,
        );
        txCount = 0;
        await saveWorkspaceForClient({ sessions: [{ id: "keep", title: "Keep" }] });
        assert.equal(txCount, 1);

        // listRecoverableTurns chunks receipt lookups for more than 500 completed turns.
        const totalCompleted = 505;
        db.transaction(() => {
          for (let i = 0; i < totalCompleted; i += 1) {
            const id = `bulk-${i}`;
            createTurn({ turnId: id, trackId: "keep", agentId: "codex", prompt: "q" });
            appendTurnEvent(id, "delta", { text: "a" });
            if (i === 504) appendTurnEvent(id, "delta", { text: "b" });
            completeTurn(id, "done");
            if (i !== 503) {
              db.run("INSERT INTO turn_receipts (turn_id, end_seq) VALUES (?, ?)", [id, 1]);
            }
          }
        });
        readCount = 0;
        readRows = 0;
        const recoverable = await listRecoverableTurns({});
        assert.equal(readCount, 2);
        assert.equal(readRows, totalCompleted + 3);
        assert.deepEqual(
          recoverable.map((t) => t.turnId).sort(),
          ["bulk-503", "bulk-504", "cold-running"],
        );
      } finally {
        db.all = origAll;
        db.transaction = origTx;
      }
    } finally {
      resetTurnBrokerForTests();
    }
  });
});

test("track deletion follows session JSON ids and acknowledges malformed rows", async () => {
  await withTempEnv(async (dir) => {
    initializeTurnJournal(dir);
    try {
      const db = await getLocalDatabase();
      const trackRows: Array<[string, string]> = [
        ["track-delete", JSON.stringify({ id: "session-delete", title: "Delete" })],
        ["row-mismatch", JSON.stringify({ id: "session-keep" })],
        ["malformed", "{broken"],
        ["missing-id", JSON.stringify({ title: "Missing" })],
        ["empty-id", JSON.stringify({ id: "" })],
        ["number-id", JSON.stringify({ id: 42 })],
        ["array-id", JSON.stringify(["session-array"])],
        ["scalar-id", JSON.stringify("session-scalar")],
        ["valid-keep", JSON.stringify({ id: "valid-keep" })],
      ];
      for (const [id, data] of trackRows) {
        db.run("INSERT INTO tracks (id, title, data) VALUES (?, ?, ?)", [id, id, data]);
      }
      const turnTracks: Array<[string, string]> = [
        ["deleted-session-turn", "session-delete"],
        ["deleted-row-turn", "track-delete"],
        ["mismatched-row-turn", "row-mismatch"],
        ["mismatched-session-turn", "session-keep"],
        ["malformed-track-turn", "malformed"],
        ["missing-id-track-turn", "missing-id"],
        ["empty-id-track-turn", "empty-id"],
        ["number-id-track-turn", "number-id"],
        ["array-id-track-turn", "array-id"],
        ["scalar-id-track-turn", "scalar-id"],
        ["valid-track-turn", "valid-keep"],
      ];
      for (const [turnId, trackId] of turnTracks) {
        createTurn({ turnId, trackId, agentId: "codex", prompt: "q" });
        appendTurnEvent(turnId, "delta", { text: "a" });
        completeTurn(turnId, "done");
      }

      await patchWorkspaceForClient({ deleteTrackId: "track-delete" });

      assert.deepEqual(
        readWorkspace(db).sessions.map((session) => session.id).sort(),
        ["session-keep", "valid-keep"],
      );
      assert.deepEqual(
        db.all<{ turn_id: string }>("SELECT turn_id FROM turn_receipts ORDER BY turn_id")
          .map((row) => row.turn_id),
        [
          "array-id-track-turn",
          "deleted-row-turn",
          "deleted-session-turn",
          "empty-id-track-turn",
          "malformed-track-turn",
          "mismatched-row-turn",
          "missing-id-track-turn",
          "number-id-track-turn",
          "scalar-id-track-turn",
        ],
      );
      assert.deepEqual(
        (await listRecoverableTurns({})).map((turn) => turn.turnId).sort(),
        ["mismatched-session-turn", "valid-track-turn"],
      );
    } finally {
      resetTurnBrokerForTests();
    }
  });
});

test("track deletion falls back to shared session parsing without JSON1", async () => {
  await withTempEnv(async (dir) => {
    initializeTurnJournal(dir);
    const db = await getLocalDatabase();
    const origAll = db.all.bind(db);
    try {
      db.run("INSERT INTO tracks (id, title, data) VALUES (?, ?, ?)", [
        "keep-row",
        "Keep",
        JSON.stringify({ id: "keep-session" }),
      ]);
      db.run("INSERT INTO tracks (id, title, data) VALUES (?, ?, ?)", [
        "malformed",
        "Malformed",
        "{broken",
      ]);
      db.run("INSERT INTO tracks (id, title, data) VALUES (?, ?, ?)", [
        "remove-row",
        "Remove",
        JSON.stringify({ id: "remove-session" }),
      ]);
      for (const [turnId, trackId] of [
        ["keep-session-turn", "keep-session"],
        ["keep-row-turn", "keep-row"],
        ["malformed-turn", "malformed"],
        ["remove-turn", "remove-session"],
      ]) {
        createTurn({ turnId, trackId, agentId: "codex", prompt: "q" });
        appendTurnEvent(turnId, "delta", { text: "a" });
        completeTurn(turnId, "done");
      }

      db.all = <T = Record<string, unknown>>(sql: string, params?: Parameters<typeof db.all>[1]) => {
        if (/json_(?:valid|type|extract)/i.test(sql)) {
          throw new Error("no such function: json_valid");
        }
        return origAll<T>(sql, params);
      };

      await patchWorkspaceForClient({ deleteTrackId: "remove-row" });

      assert.deepEqual(
        db.all<{ turn_id: string }>("SELECT turn_id FROM turn_receipts ORDER BY turn_id")
          .map((row) => row.turn_id),
        ["keep-row-turn", "malformed-turn", "remove-turn"],
      );
      assert.deepEqual(
        (await listRecoverableTurns({})).map((turn) => turn.turnId),
        ["keep-session-turn"],
      );
    } finally {
      db.all = origAll;
      resetTurnBrokerForTests();
    }
  });
});

test("TurnJournal.recover handles multi-delta, header-only, >64KB partial tail, >64KB lines, and uncommitted files", async () => {
  await withTempEnv(async (dir) => {
    const journalDir = path.join(dir, "turn-journal");
    const journal = new TurnJournal(dir);
    const base = {
      trackId: "track-ht",
      agentId: "codex" as const,
      status: "running" as const,
      lastSeq: 0,
      createdAt: "2026-12-29T00:00:00.000Z",
    };

    // 1. Multi-delta completed turn (readEvents must still replay every event).
    journal.create({ ...base, turnId: "multi-delta", prompt: "multi" });
    for (let seq = 1; seq <= 25; seq++) {
      journal.append("multi-delta", { seq, event: "delta", data: { text: `d${seq}` } });
    }
    journal.append("multi-delta", { seq: 26, event: "done", data: { mode: "live" } });

    // 2. Header-only file (no committed events yet).
    journal.create({ ...base, turnId: "header-only", prompt: "only header" });
    journal.close("header-only");

    const journalFile = (turnId: string) =>
      path.join(journalDir, `${createHash("sha256").update(turnId).digest("hex")}.ndjson`);

    // 3. Partial tail >64KB must truncate to lastNewline + 1 and never unlink.
    journal.create({ ...base, turnId: "large-partial-tail", prompt: "tail" });
    journal.append("large-partial-tail", { seq: 1, event: "delta", data: { text: "committed" } });
    journal.close("large-partial-tail");
    const tailFile = journalFile("large-partial-tail");
    const committedSize = fs.statSync(tailFile).size;
    fs.appendFileSync(tailFile, `{"seq":2,"event":"delta","data":{"text":"${"z".repeat(80 * 1024)}`);

    // 4. Multi-byte UTF-8 straddling the 4KB header chunk boundary and the 64KB tail chunk boundary.
    const emptyHeader = JSON.stringify({
      version: 1, turnId: "utf8-head-split", trackId: base.trackId, agentId: base.agentId,
      prompt: "", createdAt: base.createdAt,
    });
    const promptMarker = '"prompt":"';
    const promptPrefixBytes = Buffer.byteLength(
      emptyHeader.slice(0, emptyHeader.indexOf(promptMarker) + promptMarker.length),
      "utf8",
    );
    const largePrompt = `${"a".repeat(4095 - promptPrefixBytes)}🚀${"λ".repeat(40 * 1024)}`;
    journal.create({ ...base, turnId: "utf8-head-split", prompt: largePrompt });
    journal.append("utf8-head-split", { seq: 1, event: "done", data: {} });

    const marker = "MARKER";
    const baseLine = `${JSON.stringify({ seq: 2, event: "done", data: { text: marker } })}\n`;
    const markerIndex = baseLine.indexOf(marker);
    const suffixLength =
      65533 - Buffer.byteLength(baseLine.slice(markerIndex + marker.length), "utf8");
    const splitTailText = `prefix-${"s".repeat(suffixLength)}🚀`;
    journal.create({ ...base, turnId: "utf8-tail-split", prompt: "tail utf8" });
    journal.append("utf8-tail-split", { seq: 1, event: "delta", data: { text: "first" } });
    journal.append("utf8-tail-split", { seq: 2, event: "done", data: { text: splitTailText } });

    // 5. Empty and newline-less uncommitted files must be unlinked.
    const emptyFile = path.join(journalDir, `${"0".repeat(64)}.ndjson`);
    const noNewlineFile = path.join(journalDir, `${"1".repeat(64)}.ndjson`);
    fs.writeFileSync(emptyFile, "");
    fs.writeFileSync(noNewlineFile, '{"version":1,"turnId":"uncommitted"');

    const recovered = new TurnJournal(dir).recover();
    const byId = new Map(recovered.map((t) => [t.turnId, t]));

    assert.equal(byId.size, 5);
    assert.equal(byId.get("multi-delta")?.status, "done");
    assert.equal(byId.get("multi-delta")?.lastSeq, 26);
    assert.equal(journal.readEvents("multi-delta").length, 26);

    assert.equal(byId.get("header-only")?.status, "error");
    assert.equal(byId.get("header-only")?.lastSeq, 1);
    assert.deepEqual(journal.readEvents("header-only").map((e) => [e.seq, e.event]), [[1, "error"]]);

    assert.ok(fs.existsSync(tailFile), "partial-tail file >64KB must not be unlinked");
    assert.equal(byId.get("large-partial-tail")?.status, "error");
    assert.equal(byId.get("large-partial-tail")?.lastSeq, 2);
    assert.ok(fs.statSync(tailFile).size > committedSize, "interrupted error appended after truncating partial tail");
    const tailEvents = journal.readEvents("large-partial-tail");
    assert.deepEqual(tailEvents.map((e) => [e.seq, e.event]), [[1, "delta"], [2, "error"]]);
    assert.deepEqual(tailEvents[0].data, { text: "committed" });
    assert.deepEqual(tailEvents[1].data, {
      interrupted: true,
      message: "The agent turn was interrupted when Mellon restarted. Saved output is available.",
    });

    assert.equal(byId.get("utf8-head-split")?.prompt, largePrompt);
    assert.equal(byId.get("utf8-head-split")?.status, "done");
    assert.equal(byId.get("utf8-tail-split")?.status, "done");
    assert.equal(byId.get("utf8-tail-split")?.lastSeq, 2);
    assert.deepEqual(journal.readEvents("utf8-tail-split")[1].data, { text: splitTailText });

    assert.equal(fs.existsSync(emptyFile), false);
    assert.equal(fs.existsSync(noNewlineFile), false);
  });
});

test("TurnJournal.recover skips newline-terminated malformed journals without unlinking them", async () => {
  await withTempEnv(async (dir) => {
    const journalDir = path.join(dir, "turn-journal");
    const journal = new TurnJournal(dir);
    const base = {
      trackId: "track-ht",
      agentId: "codex" as const,
      status: "running" as const,
      lastSeq: 0,
      createdAt: "2026-12-29T00:00:00.000Z",
    };
    const journalFile = (turnId: string) =>
      path.join(journalDir, `${createHash("sha256").update(turnId).digest("hex")}.ndjson`);

    journal.create({ ...base, turnId: "malformed-last", prompt: "bad last" });
    journal.close("malformed-last");
    const malformedLastFile = journalFile("malformed-last");
    fs.appendFileSync(malformedLastFile, "{not json}\n");

    const malformedHeaderFile = path.join(journalDir, `${"2".repeat(64)}.ndjson`);
    fs.writeFileSync(malformedHeaderFile, '{"version":1\n');

    const recovered = new TurnJournal(dir).recover();
    assert.deepEqual(recovered, []);
    assert.equal(fs.existsSync(malformedLastFile), true);
    assert.equal(fs.existsSync(malformedHeaderFile), true);
  });
});

test("broker surfaces corrupt middle journal on deferred replay without deleting it or re-running the turn", async () => {
  await withTempEnv(async (dir) => {
    resetTurnBrokerForTests();
    initializeTurnJournal(dir);
    const input = {
      turnId: "corrupt-middle",
      trackId: "track-corrupt",
      agentId: "codex" as const,
      prompt: "keep my saved turn",
    };
    const live = createTurn(input);
    appendTurnEvent(live.turnId, "delta", { text: "saved before corruption" });
    appendTurnEvent(live.turnId, "done", { mode: "live" });
    completeTurn(live.turnId, "done");
    resetTurnBrokerForTests();

    const journalFile = path.join(
      dir,
      "turn-journal",
      `${createHash("sha256").update(input.turnId).digest("hex")}.ndjson`,
    );
    const lines = fs.readFileSync(journalFile, "utf8").trimEnd().split("\n");
    assert.equal(lines.length, 3);
    fs.writeFileSync(
      journalFile,
      `${lines[0]}\n{"not-json"\n${lines[1]}\n${lines[2]}\n`,
    );
    const before = fs.readFileSync(journalFile);

    initializeTurnJournal(dir);
    try {
      const recovered = getTurn(input.turnId);
      assert.ok(recovered, "valid header and last event advertise the turn");
      assert.equal(recovered.status, "done");
      assert.equal(recovered.lastSeq, 2);
      assert.equal(getActiveTurnForTrack(input.trackId), undefined);

      const events: TurnEvent[] = [];
      const ends: string[] = [];
      const subscription = subscribeTurn(input.turnId, 0, {
        onEvent: (entry) => events.push(entry),
        onEnd: (status) => ends.push(status),
      });
      assert.equal(subscription.found, true);
      subscription.unsubscribe();
      await new Promise<void>((resolve) => queueMicrotask(resolve));

      assert.equal(events.length, 1);
      assert.equal(events[0].seq, 3);
      assert.equal(events[0].event, "error");
      assert.equal((events[0].data as { corrupted?: boolean }).corrupted, true);
      assert.equal((events[0].data as { interrupted?: boolean }).interrupted, true);
      assert.match(String((events[0].data as { message?: string }).message), /corrupt/i);
      assert.deepEqual(ends, ["error"]);

      assert.equal(getTurn(input.turnId)?.status, "error");
      assert.equal(getActiveTurnForTrack(input.trackId), undefined);
      assert.deepEqual(listTurns({ trackId: input.trackId, activeOnly: true }), []);
      assert.deepEqual(
        fs.readFileSync(journalFile),
        before,
        "corrupt journal must be preserved on deferred replay",
      );

      // Retrying the same turn ID attaches to the recovered error turn and never starts a provider turn.
      const retry = createTurn(input);
      assert.equal(retry.turnId, input.turnId);
      assert.equal(retry.status, "error");
      assert.deepEqual(listTurns({ trackId: input.trackId, activeOnly: true }), []);
    } finally {
      resetTurnBrokerForTests();
    }
  });
});

test("TurnJournal.recover rejects unexpected short reads without truncating or unlinking journals", async () => {
  await withTempEnv(async (dir) => {
    const journalDir = path.join(dir, "turn-journal");
    const journal = new TurnJournal(dir);
    const turnId = "short-read";
    journal.create({
      turnId,
      trackId: "track-ht",
      agentId: "codex",
      prompt: "short read",
      status: "running",
      lastSeq: 0,
      createdAt: "2026-12-29T00:00:00.000Z",
    });
    journal.append(turnId, { seq: 1, event: "delta", data: { text: "keep" } });
    journal.append(turnId, { seq: 2, event: "done", data: { mode: "live" } });
    journal.close(turnId);
    const file = path.join(
      journalDir,
      `${createHash("sha256").update(turnId).digest("hex")}.ndjson`,
    );
    const before = fs.readFileSync(file);

    // Fragmented reads still succeed when every requested byte eventually arrives.
    const fragmentedRead: ReadSync = (fd, buffer, offset, length, position) =>
      fs.readSync(fd, buffer, offset, Math.min(7, length), position);
    const recovered = new TurnJournal(dir, { readSync: fragmentedRead }).recover();
    assert.deepEqual(
      recovered.map((turn) => [turn.turnId, turn.status, turn.lastSeq]),
      [[turnId, "done", 2]],
    );
    assert.deepEqual(fs.readFileSync(file), before);

    // EOF on the first header read must not look like an uncommitted file to unlink.
    let calls = 0;
    const failHeaderRead: ReadSync = (fd, buffer, offset, length, position) => {
      calls += 1;
      if (calls === 1) return 0;
      return fs.readSync(fd, buffer, offset, length, position);
    };
    assert.deepEqual(new TurnJournal(dir, { readSync: failHeaderRead }).recover(), []);
    assert.equal(calls, 1);
    assert.deepEqual(fs.readFileSync(file), before);
    assert.equal(fs.existsSync(file), true);

    // EOF during the tail scan must not truncate the committed events.
    calls = 0;
    const failTailRead: ReadSync = (fd, buffer, offset, length, position) => {
      calls += 1;
      if (calls === 2) return 0;
      return fs.readSync(fd, buffer, offset, length, position);
    };
    assert.deepEqual(new TurnJournal(dir, { readSync: failTailRead }).recover(), []);
    assert.equal(calls, 2);
    assert.deepEqual(fs.readFileSync(file), before);
    assert.equal(fs.existsSync(file), true);
  });
});
