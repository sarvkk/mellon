import assert from "node:assert/strict";
import test from "node:test";
import { makeTurn } from "./make-turn";
import { createClientRuntime } from "@/lib/client-runtime/runtime";
import {
  TransportRpcError,
  type ClientTransport,
  type TurnStreamHandle,
} from "@/lib/client-runtime/types";
import { openLocalDatabase, type LocalDb } from "@/lib/local-db";
import {
  workspaceWriteRequestSchema,
  type WorkspaceSnapshotPayload,
} from "@/lib/wire";
import {
  readWorkspace,
  writeWorkspace,
  type WorkspaceSnapshot,
} from "@/lib/workspace-store";

function wrapCountingDb(db: LocalDb) {
  let turnSelectCalls = 0;
  let turnRowsRead = 0;
  const wrapped: LocalDb = {
    get kind() {
      return db.kind;
    },
    get dbPath() {
      return db.dbPath;
    },
    get schemaVersion() {
      return db.schemaVersion;
    },
    get inTransaction() {
      return db.inTransaction;
    },
    exec: (sql) => db.exec(sql),
    run: (sql, params) => db.run(sql, params),
    all: <T = Record<string, unknown>>(
      sql: string,
      params?: Parameters<LocalDb["all"]>[1],
    ) => {
      const rows = db.all<T>(sql, params);
      if (/FROM\s+turns\b/i.test(sql)) {
        turnSelectCalls += 1;
        turnRowsRead += rows.length;
      }
      return rows;
    },
    get: <T = Record<string, unknown>>(
      sql: string,
      params?: Parameters<LocalDb["get"]>[1],
    ) => db.get<T>(sql, params),
    transaction: (fn) => db.transaction(fn),
    persist: () => db.persist(),
    close: () => db.close(),
  };
  return {
    db: wrapped,
    reset() {
      turnSelectCalls = 0;
      turnRowsRead = 0;
    },
    stats() {
      return { turnSelectCalls, turnRowsRead };
    },
  };
}

function makeDbBackedTransport(
  rawDb: LocalDb,
  countingDb: LocalDb,
  saved: WorkspaceSnapshotPayload[],
  saveOverride?: (
    workspace: WorkspaceSnapshotPayload,
    baseSave: () => Promise<{ savedAt: string; revision: string }>,
  ) => Promise<{ savedAt: string; revision: string } | null>,
): ClientTransport {
  return {
    kind: "http",
    async loadWorkspace() {
      const workspace = readWorkspace(rawDb) as unknown as WorkspaceSnapshotPayload;
      return { storage: "sqlite", workspace, hasData: true };
    },
    async saveWorkspace(workspace) {
      const baseSave = async () => {
        saved.push(workspace);
        return writeWorkspace(
          countingDb,
          workspace as unknown as Partial<WorkspaceSnapshot>,
        );
      };
      return saveOverride ? saveOverride(workspace, baseSave) : baseSave();
    },
    flushWorkspaceBeacon() {},
    async listTurns() {
      return [];
    },
    async startTurn(): Promise<TurnStreamHandle> {
      throw new Error("unused");
    },
    async resumeTurn(): Promise<TurnStreamHandle> {
      throw new Error("unused");
    },
    async cancelTurn() {
      return { cancelled: true };
    },
    async resolvePermission() {
      return { ok: true };
    },
    dispose() {},
  };
}

function seedTwentyTrackWorkspace(db: LocalDb) {
  const sessions = Array.from({ length: 20 }, (_, i) => ({
    id: `track-${i}`,
    title: `Track ${i}`,
    agentId: "claude" as const,
    updatedAt: "2026-12-29T00:00:00.000Z",
  }));
  const turnsByTrack: Record<string, ReturnType<typeof makeTurn>[]> = {};
  for (const session of sessions) {
    turnsByTrack[session.id] = Array.from({ length: 2 }, (_, idx) =>
      makeTurn({
        id: `${session.id}-turn-${idx}`,
        prompt: `P-${idx}`,
        answerMarkdown: `A-${idx}`,
        isStreaming: false,
      }),
    );
  }
  writeWorkspace(db, {
    sessions,
    turnsByTrack: turnsByTrack as unknown as WorkspaceSnapshot["turnsByTrack"],
    activeSessionId: "track-0",
    expectedRevision: null,
  });
  return { sessions, turnsByTrack };
}

test("dirty-track workspace save sends only changed track, skips unchanged SQL reads, and keeps recoverySnapshot full", async () => {
  const rawDb = await openLocalDatabase({ inMemory: true });
  const counter = wrapCountingDb(rawDb);
  const saved: WorkspaceSnapshotPayload[] = [];
  let runtime: ReturnType<typeof createClientRuntime> | null = null;
  try {
    seedTwentyTrackWorkspace(rawDb);
    const transport = makeDbBackedTransport(rawDb, counter.db, saved);
    runtime = createClientRuntime(transport);
    await runtime.hydrate();

    const waitSaved = () =>
      new Promise<void>((resolve, reject) => {
        runtime?.setHooks({
          onSaveStatus: (scope, error) => {
            if (scope !== "workspace") return;
            if (error) reject(new Error(error));
            else resolve();
          },
        });
        runtime?.retrySave("workspace");
      });

    // Update 1 of 20 tracks.
    runtime.updateTrackTurns("track-0", (prev) => [
      ...prev.slice(0, -1),
      { ...prev[prev.length - 1], answerMarkdown: "updated answer" },
    ]);
    counter.reset();
    await waitSaved();

    assert.equal(saved.length, 1);
    const payload = saved[0];
    assert.deepEqual(Object.keys(payload.turnsByTrack ?? {}), ["track-0"]);
    assert.equal(payload.unchangedTrackIds?.length, 19);
    assert.ok(!payload.unchangedTrackIds?.includes("track-0"));
    assert.equal(counter.stats().turnSelectCalls, 1);
    assert.equal(counter.stats().turnRowsRead, 2);

    // Wire schema accepts the delta payload.
    assert.equal(workspaceWriteRequestSchema.safeParse({ workspace: payload }).success, true);

    // recoverySnapshot() stays 100% full across all 20 tracks.
    const recovery = runtime.recoverySnapshot();
    assert.equal(Object.keys(recovery.turnsByTrack ?? {}).length, 20);
    assert.equal(recovery.unchangedTrackIds, undefined);

    // Metadata-only save skips the turns SELECT completely.
    runtime.setSessions((prev) =>
      prev.map((s) => (s.id === "track-1" ? { ...s, title: "Renamed Track 1" } : s)),
    );
    counter.reset();
    await waitSaved();

    assert.deepEqual(Object.keys(saved[1].turnsByTrack ?? {}), []);
    assert.equal(saved[1].unchangedTrackIds?.length, 20);
    assert.equal(counter.stats().turnSelectCalls, 0);
    assert.equal(counter.stats().turnRowsRead, 0);

    const persisted = readWorkspace(rawDb);
    assert.equal(persisted.sessions.find((s) => s.id === "track-1")?.title, "Renamed Track 1");
    assert.equal(persisted.turnsByTrack["track-0"]?.[1]?.answerMarkdown, "updated answer");
    assert.equal(persisted.turnsByTrack["track-1"]?.length, 2);
  } finally {
    runtime?.dispose();
    rawDb.close();
  }
});

test("delete -> save -> undo with same array ref re-sends restored track turns", async () => {
  const rawDb = await openLocalDatabase({ inMemory: true });
  const counter = wrapCountingDb(rawDb);
  const saved: WorkspaceSnapshotPayload[] = [];
  let runtime: ReturnType<typeof createClientRuntime> | null = null;
  try {
    seedTwentyTrackWorkspace(rawDb);
    const transport = makeDbBackedTransport(rawDb, counter.db, saved);
    runtime = createClientRuntime(transport);
    await runtime.hydrate();

    const waitSaved = () =>
      new Promise<void>((resolve, reject) => {
        runtime?.setHooks({
          onSaveStatus: (scope, error) => {
            if (scope !== "workspace") return;
            if (error) reject(new Error(error));
            else resolve();
          },
        });
        runtime?.retrySave("workspace");
      });

    const deletedSession = runtime.getState().sessions.find((s) => s.id === "track-3")!;
    const deletedTurnsRef = runtime.getState().turnsByTrack["track-3"];

    // Delete track-3 and commit save.
    runtime.setSessions((prev) => prev.filter((s) => s.id !== "track-3"));
    await waitSaved();
    assert.equal(
      readWorkspace(rawDb).sessions.some((s) => s.id === "track-3"),
      false,
    );

    // Undo restores the session and the exact same turns array reference.
    runtime.setSessions((prev) => [...prev, deletedSession]);
    runtime.setTurnsByTrack((prev) => ({ ...prev, "track-3": deletedTurnsRef }));
    await waitSaved();

    const undoPayload = saved[saved.length - 1];
    assert.ok(!undoPayload.unchangedTrackIds?.includes("track-3"));
    assert.equal(undoPayload.turnsByTrack?.["track-3"]?.length, 2);

    const persisted = readWorkspace(rawDb);
    assert.equal(persisted.turnsByTrack["track-3"]?.length, 2);
    assert.equal(persisted.turnsByTrack["track-3"]?.[0]?.id, "track-3-turn-0");
  } finally {
    runtime?.dispose();
    rawDb.close();
  }
});

test("failed save keeps baseline, 409 conflict resets baseline, and in-flight edits commit only pre-send refs", async () => {
  const rawDb = await openLocalDatabase({ inMemory: true });
  const counter = wrapCountingDb(rawDb);
  const saved: WorkspaceSnapshotPayload[] = [];
  let mode: "fail" | "conflict" | "hold" | "ok" = "ok";
  let releaseHold!: () => void;
  let holdStarted!: () => void;
  let runtime: ReturnType<typeof createClientRuntime> | null = null;
  try {
    seedTwentyTrackWorkspace(rawDb);
    const transport = makeDbBackedTransport(rawDb, counter.db, saved, async (workspace, baseSave) => {
      if (mode === "fail") throw new Error("Network down");
      if (mode === "conflict") {
        throw new TransportRpcError("Workspace conflict", { status: 409 });
      }
      if (mode === "hold") {
        holdStarted();
        await new Promise<void>((resolve) => {
          releaseHold = resolve;
        });
      }
      return baseSave();
    });
    runtime = createClientRuntime(transport);
    await runtime.hydrate();

    const waitStatus = () =>
      new Promise<string | null>((resolve) => {
        runtime?.setHooks({
          onSaveStatus: (scope, error) => {
            if (scope === "workspace") resolve(error);
          },
        });
        runtime?.retrySave("workspace");
      });

    // Generic failure does not advance lastSavedTurnsByTrack.
    runtime.updateTrackTurns("track-0", (prev) => [
      ...prev.slice(0, -1),
      { ...prev[prev.length - 1], answerMarkdown: "v1" },
    ]);
    mode = "fail";
    assert.equal(await waitStatus(), "Network down");

    // In-flight edit during save must not be falsely marked saved.
    mode = "hold";
    const started = new Promise<void>((resolve) => {
      holdStarted = resolve;
    });
    const firstHoldDone = waitStatus();
    await started;
    runtime.updateTrackTurns("track-0", (prev) => [
      ...prev.slice(0, -1),
      { ...prev[prev.length - 1], answerMarkdown: "v2-during-save" },
    ]);
    releaseHold();
    assert.equal(await firstHoldDone, null);
    assert.deepEqual(Object.keys(saved[0].turnsByTrack ?? {}), ["track-0"]);
    assert.equal(saved[0].turnsByTrack?.["track-0"]?.[1]?.answerMarkdown, "v1");

    mode = "ok";
    assert.equal(await waitStatus(), null);
    assert.deepEqual(Object.keys(saved[1].turnsByTrack ?? {}), ["track-0"]);
    assert.equal(saved[1].turnsByTrack?.["track-0"]?.[1]?.answerMarkdown, "v2-during-save");

    // 409 conflict clears lastSavedTurnsByTrack so next save re-sends all 20 tracks.
    mode = "conflict";
    assert.equal(await waitStatus(), "Workspace conflict");
    mode = "ok";
    assert.equal(await waitStatus(), null);
    assert.equal(Object.keys(saved[2].turnsByTrack ?? {}).length, 20);
    assert.equal(saved[2].unchangedTrackIds, undefined);
  } finally {
    runtime?.dispose();
    rawDb.close();
  }
});

test("migrate seeds lastSavedTurnsByTrack only after migrate save succeeds", async () => {
  const saved: WorkspaceSnapshotPayload[] = [];
  let shouldFail = true;
  const transport: ClientTransport = {
    kind: "http",
    async loadWorkspace() {
      return { storage: "sqlite", workspace: {}, hasData: false };
    },
    async saveWorkspace(workspace) {
      if (shouldFail) throw new Error("Migrate failed");
      saved.push(workspace);
      return { savedAt: "now", revision: "rev-1" };
    },
    flushWorkspaceBeacon() {},
    async listTurns() {
      return [];
    },
    async startTurn(): Promise<TurnStreamHandle> {
      throw new Error("unused");
    },
    async resumeTurn(): Promise<TurnStreamHandle> {
      throw new Error("unused");
    },
    async cancelTurn() {
      return { cancelled: true };
    },
    async resolvePermission() {
      return { ok: true };
    },
    dispose() {},
  };

  const runtime = createClientRuntime(transport);
  try {
    runtime.setSessions([
      { id: "m-1", title: "M1", agentId: "claude", updatedAt: "now" },
      { id: "m-2", title: "M2", agentId: "claude", updatedAt: "now" },
    ]);
    runtime.setTurnsByTrack({
      "m-1": [makeTurn({ id: "t1", prompt: "p1", answerMarkdown: "a1", isStreaming: false })],
      "m-2": [makeTurn({ id: "t2", prompt: "p2", answerMarkdown: "a2", isStreaming: false })],
    });
    await runtime.hydrate();
    assert.equal(saved.length, 0);

    // Failed migrate did not seed baseline, so retry sends both tracks.
    shouldFail = false;
    const waitSaved = () =>
      new Promise<void>((resolve, reject) => {
        runtime.setHooks({
          onSaveStatus: (scope, error) => {
            if (scope !== "workspace") return;
            if (error) reject(new Error(error));
            else resolve();
          },
        });
        runtime.retrySave("workspace");
      });
    await waitSaved();
    assert.deepEqual(Object.keys(saved[0].turnsByTrack ?? {}).sort(), ["m-1", "m-2"]);
    assert.equal(saved[0].unchangedTrackIds, undefined);

    // Next metadata-only save reuses committed refs.
    runtime.setActiveSessionId("m-2");
    await waitSaved();
    assert.deepEqual(Object.keys(saved[1].turnsByTrack ?? {}), []);
    assert.deepEqual(saved[1].unchangedTrackIds?.sort(), ["m-1", "m-2"]);
  } finally {
    runtime.dispose();
  }
});

test("writeWorkspace ignores unsafe unchangedTrackIds, preserves deletion, chunks >500 tracks, and routes NUL/lone-surrogate IDs to per-ID fallback", async () => {
  const rawDb = await openLocalDatabase({ inMemory: true });
  const turnQueries: Array<{ sql: string; params: unknown[] }> = [];
  const trackingDb: LocalDb = {
    get kind() {
      return rawDb.kind;
    },
    get dbPath() {
      return rawDb.dbPath;
    },
    get schemaVersion() {
      return rawDb.schemaVersion;
    },
    get inTransaction() {
      return rawDb.inTransaction;
    },
    exec: (sql) => rawDb.exec(sql),
    run: (sql, params) => rawDb.run(sql, params),
    all: <T = Record<string, unknown>>(
      sql: string,
      params?: Parameters<LocalDb["all"]>[1],
    ) => {
      if (/FROM\s+turns\b/i.test(sql)) {
        turnQueries.push({ sql, params: params ? [...params] : [] });
      }
      return rawDb.all<T>(sql, params);
    },
    get: <T = Record<string, unknown>>(
      sql: string,
      params?: Parameters<LocalDb["get"]>[1],
    ) => rawDb.get<T>(sql, params),
    transaction: (fn) => rawDb.transaction(fn),
    persist: () => rawDb.persist(),
    close: () => rawDb.close(),
  };
  try {
    const nullId = "bad\0id";
    const surrogateId = "lone-\uD800-id";
    const manySessions = Array.from({ length: 505 }, (_, i) => ({
      id: `bulk-${i}`,
      title: `Bulk ${i}`,
    }));
    writeWorkspace(rawDb, {
      sessions: [
        ...manySessions,
        { id: "keep-unchanged", title: "Keep" },
        { id: "delete-me", title: "Delete" },
      ],
      turnsByTrack: {
        "keep-unchanged": [{ id: "ku-1", answerMarkdown: "keep" }],
        "delete-me": [{ id: "dm-1", answerMarkdown: "gone" }],
      },
    });

    turnQueries.length = 0;
    writeWorkspace(trackingDb, {
      sessions: [
        ...manySessions,
        { id: "keep-unchanged", title: "Keep" },
        { id: "brand-new", title: "Brand New" },
        { id: nullId, title: "Null ID" },
        { id: surrogateId, title: "Surrogate ID" },
      ],
      turnsByTrack: {
        "brand-new": [{ id: "bn-1", answerMarkdown: "new" }],
        "bulk-0": [{ id: "b0-1", answerMarkdown: "caller-supplied" }],
        [nullId]: [{ id: "n-1", answerMarkdown: "null-turn" }],
        [surrogateId]: [{ id: "s-1", answerMarkdown: "surr-turn" }],
      },
      // Include brand-new, caller-supplied bulk-0, and deleted delete-me.
      unchangedTrackIds: ["keep-unchanged", "brand-new", "bulk-0", "delete-me"],
    });

    // 506 chunkable dirty tracks => 2 chunked IN queries (500 + 6), plus 2 per-ID fallback queries.
    const inQueries = turnQueries.filter((q) => /WHERE track_id IN \(/.test(q.sql));
    const eqQueries = turnQueries.filter((q) => /WHERE track_id = \?/.test(q.sql));
    assert.equal(inQueries.length, 2);
    assert.equal(inQueries[0].params.length, 500);
    assert.equal(inQueries[1].params.length, 6);
    assert.deepEqual(
      eqQueries.map((q) => q.params),
      [[nullId], [surrogateId]],
    );
    assert.ok(inQueries.every((q) => !q.params.includes(nullId) && !q.params.includes(surrogateId)));

    const snap = readWorkspace(rawDb);
    assert.equal(snap.sessions.some((s) => s.id === "delete-me"), false);
    assert.equal(snap.turnsByTrack["delete-me"], undefined);
    assert.equal(snap.turnsByTrack["keep-unchanged"]?.[0]?.answerMarkdown, "keep");
    assert.equal(snap.turnsByTrack["brand-new"]?.[0]?.answerMarkdown, "new");
    assert.equal(snap.turnsByTrack["bulk-0"]?.[0]?.answerMarkdown, "caller-supplied");
  } finally {
    rawDb.close();
  }
});
