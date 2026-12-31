import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openLocalDatabase, type SqlParam } from "@/lib/local-db";
import { createClientRuntime } from "@/lib/client-runtime/runtime";
import type { ClientTransport } from "@/lib/client-runtime/types";
import type { WorkspaceSnapshotPayload } from "@/lib/wire";
import { readWorkspace, writeWorkspace } from "@/lib/workspace-store";
import { makeTurn } from "./make-turn";

type WireTurn = NonNullable<WorkspaceSnapshotPayload["turnsByTrack"]>[string][number];

function makeWireTurn(overrides: Parameters<typeof makeTurn>[0]): WireTurn {
  return makeTurn(overrides) as unknown as WireTurn;
}

function makeFakeTransport(initial: WorkspaceSnapshotPayload) {
  let rev = 1;
  const saved: WorkspaceSnapshotPayload[] = [];
  let saveImpl: ClientTransport["saveWorkspace"] = async (workspace) => {
    saved.push(workspace);
    rev += 1;
    return { savedAt: "2026-12-29T10:00:00.000Z", revision: `rev-${rev}` };
  };

  const transport: ClientTransport = {
    kind: "http",
    async loadWorkspace() {
      return { storage: "sqlite", hasData: true, workspace: initial };
    },
    saveWorkspace(workspace) {
      return saveImpl(workspace);
    },
    flushWorkspaceBeacon() {},
    async listTurns() {
      return [];
    },
    async startTurn() {
      throw new Error("unused");
    },
    async resumeTurn() {
      throw new Error("unused");
    },
    async cancelTurn() {
      return { cancelled: false };
    },
    async resolvePermission() {
      return { ok: true };
    },
    dispose() {},
  };

  return {
    transport,
    saved,
    setSaveImpl(next: ClientTransport["saveWorkspace"]) {
      saveImpl = next;
    },
  };
}

function flushOnce(runtime: ReturnType<typeof createClientRuntime>): Promise<string | null> {
  return new Promise((resolve) => {
    runtime.setHooks({
      onSaveStatus: (scope, error) => {
        if (scope === "workspace") resolve(error);
      },
    });
    runtime.retrySave("workspace");
  });
}

describe("metadata-only workspace saves", () => {
  it("omits sessions and turnsByTrack on metadata-only mutations and keeps recoverySnapshot full", async () => {
    const fake = makeFakeTransport({
      revision: "rev-1",
      sessions: [{ id: "t1", title: "Track 1", agentId: "claude", updatedAt: "now" }],
      turnsByTrack: { t1: [makeWireTurn({ id: "turn-1", isStreaming: false, answerMarkdown: "hi" })] },
      activeSessionId: "t1",
      selectedModels: { claude: "claude-sonnet-4-5" },
      selectedEfforts: {},
      showCalibration: true,
    });
    const runtime = createClientRuntime(fake.transport);
    try {
      await runtime.hydrate();

      runtime.setActiveSessionId("t2");
      assert.equal(await flushOnce(runtime), null);
      assert.equal(fake.saved.length, 1);
      assert.equal("sessions" in fake.saved[0], false);
      assert.equal("turnsByTrack" in fake.saved[0], false);
      assert.equal(fake.saved[0].activeSessionId, "t2");
      assert.equal(fake.saved[0].expectedRevision, "rev-1");

      runtime.setSelectedModels({ claude: "claude-opus-4-5" });
      assert.equal(await flushOnce(runtime), null);
      assert.equal(fake.saved.length, 2);
      assert.equal("sessions" in fake.saved[1], false);
      assert.equal("turnsByTrack" in fake.saved[1], false);
      assert.deepEqual(fake.saved[1].selectedModels, { claude: "claude-opus-4-5" });
      assert.equal(fake.saved[1].expectedRevision, "rev-2");

      const recovery = runtime.recoverySnapshot();
      assert.equal(recovery.sessions?.length, 1);
      assert.equal(recovery.turnsByTrack?.t1?.length, 1);

      // Content mutation sends both sessions and turnsByTrack together; once
      // saved, the next metadata mutation returns to metadata-only.
      runtime.updateTrackTurns("t1", (prev) => [
        ...prev,
        makeTurn({ id: "turn-2", isStreaming: false, answerMarkdown: "next" }),
      ]);
      assert.equal(await flushOnce(runtime), null);
      assert.equal(fake.saved[2].sessions?.length, 1);
      assert.equal(fake.saved[2].turnsByTrack?.t1?.length, 2);

      runtime.setShowCalibration(false);
      assert.equal(await flushOnce(runtime), null);
      assert.equal("sessions" in fake.saved[3], false);
      assert.equal("turnsByTrack" in fake.saved[3], false);
      assert.equal(fake.saved[3].showCalibration, false);
    } finally {
      runtime.dispose();
    }
  });

  it("keeps sessions and turnsByTrack on later saves when initial migration save fails", async () => {
    const fake = makeFakeTransport({
      sessions: [{ id: "imported-1", title: "Imported", agentId: "claude", updatedAt: "now" }],
      turnsByTrack: {
        "imported-1": [makeWireTurn({ id: "turn-imp", isStreaming: false, answerMarkdown: "keep me" })],
      },
    });
    const attempted: WorkspaceSnapshotPayload[] = [];
    fake.setSaveImpl(async (workspace) => {
      attempted.push(workspace);
      throw new Error("disk full");
    });

    const runtime = createClientRuntime(fake.transport);
    try {
      // Seed local drafts only (contentGen stays 0) so migrate === true is triggered
      // without a prior setSessions/setTurnsByTrack bump.
      runtime.setDraftsByTrack({ "imported-1": "local draft" });
      await runtime.hydrate();
      assert.equal(attempted.length, 1);
      assert.equal(attempted[0].sessions?.[0]?.id, "imported-1");
      assert.deepEqual(attempted[0].draftsByTrack, { "imported-1": "local draft" });

      // Subsequent metadata-only mutation must still send full content and drafts.
      runtime.setActiveSessionId("imported-1");
      assert.equal(await flushOnce(runtime), "disk full");
      assert.equal(attempted.length, 2);
      assert.equal(attempted[1].sessions?.[0]?.id, "imported-1");
      assert.equal(attempted[1].turnsByTrack?.["imported-1"]?.length, 1);
      assert.deepEqual(attempted[1].draftsByTrack, { "imported-1": "local draft" });
      assert.deepEqual(attempted[1].drafts, []);
      assert.equal(attempted[1].composerDraft, "");

      // Once a full save succeeds, it includes migrated drafts, and later
      // metadata-only mutations omit content and drafts.
      fake.setSaveImpl(async (workspace) => {
        fake.saved.push(workspace);
        return { savedAt: "2026-12-29T10:00:00.000Z", revision: "rev-migrated" };
      });
      runtime.setSelectedModels({ claude: "claude-opus-4-5" });
      assert.equal(await flushOnce(runtime), null);
      assert.equal(fake.saved[0].sessions?.[0]?.id, "imported-1");
      assert.equal(fake.saved[0].turnsByTrack?.["imported-1"]?.length, 1);
      assert.deepEqual(fake.saved[0].draftsByTrack, { "imported-1": "local draft" });
      assert.deepEqual(fake.saved[0].drafts, []);
      assert.equal(fake.saved[0].composerDraft, "");

      runtime.setActiveSessionId("other");
      assert.equal(await flushOnce(runtime), null);
      assert.equal("sessions" in fake.saved[1], false);
      assert.equal("turnsByTrack" in fake.saved[1], false);
      assert.equal("draftsByTrack" in fake.saved[1], false);
      assert.equal("drafts" in fake.saved[1], false);
      assert.equal("composerDraft" in fake.saved[1], false);
      assert.equal(fake.saved[1].expectedRevision, "rev-migrated");
    } finally {
      runtime.dispose();
    }
  });

  it("does not advance savedContentGen past mutations made during an in-flight save", async () => {
    const fake = makeFakeTransport({
      revision: "rev-1",
      sessions: [{ id: "t1", title: "Track 1", agentId: "claude", updatedAt: "now" }],
      turnsByTrack: { t1: [] },
      activeSessionId: "t1",
    });
    let releaseInFlight!: () => void;
    let enteredInFlight!: () => void;
    const inFlightStarted = new Promise<void>((resolve) => {
      enteredInFlight = resolve;
    });
    fake.setSaveImpl(async (workspace) => {
      fake.saved.push(workspace);
      enteredInFlight();
      await new Promise<void>((resolve) => {
        releaseInFlight = resolve;
      });
      return { savedAt: "2026-12-29T10:00:00.000Z", revision: "rev-2" };
    });

    const runtime = createClientRuntime(fake.transport);
    try {
      await runtime.hydrate();
      runtime.updateTrackTurns("t1", () => [
        makeTurn({ id: "turn-1", isStreaming: false, answerMarkdown: "first" }),
      ]);
      const firstSave = flushOnce(runtime);
      await inFlightStarted;

      // Mutate content while save for gen 1 is in flight (bumps to gen 2).
      runtime.updateTrackTurns("t1", (prev) => [
        ...prev,
        makeTurn({ id: "turn-2", isStreaming: false, answerMarkdown: "second" }),
      ]);
      releaseInFlight();
      assert.equal(await firstSave, null);

      fake.setSaveImpl(async (workspace) => {
        fake.saved.push(workspace);
        return { savedAt: "2026-12-29T10:00:00.000Z", revision: "rev-3" };
      });
      runtime.setActiveSessionId("t1");
      assert.equal(await flushOnce(runtime), null);
      assert.equal(fake.saved[1].sessions?.length, 1);
      assert.equal(fake.saved[1].turnsByTrack?.t1?.length, 2);
    } finally {
      runtime.dispose();
    }
  });

  it("skips tracks and turns SQL reads in writeWorkspace for metadata-only saves", async () => {
    const db = await openLocalDatabase({ inMemory: true });
    try {
      const seeded = writeWorkspace(db, {
        sessions: [{ id: "t1", title: "Track 1", agentId: "claude" }],
        turnsByTrack: { t1: [{ id: "turn-1", prompt: "p", answerMarkdown: "a" }] },
        activeSessionId: "t1",
        selectedModels: { claude: "claude-sonnet-4-5" },
      });

      const queriedTables: string[] = [];
      const origAll = db.all.bind(db);
      db.all = (<T>(sql: string, params?: SqlParam[]) => {
        if (/\bFROM\s+tracks\b/i.test(sql)) queriedTables.push("tracks");
        if (/\bFROM\s+turns\b/i.test(sql)) queriedTables.push("turns");
        return origAll<T>(sql, params);
      }) as typeof db.all;

      const updated = writeWorkspace(db, {
        activeSessionId: "t2",
        selectedModels: { claude: "claude-opus-4-5" },
        showCalibration: false,
        expectedRevision: seeded.revision,
      });

      assert.deepEqual(queriedTables, []);
      assert.notEqual(updated.revision, seeded.revision);
      const snap = readWorkspace(db);
      assert.equal(snap.sessions.length, 1);
      assert.equal(snap.turnsByTrack.t1?.length, 1);
      assert.equal(snap.activeSessionId, "t2");
      assert.deepEqual(snap.selectedModels, { claude: "claude-opus-4-5" });
      assert.equal(snap.showCalibration, false);
    } finally {
      db.close();
    }
  });
});

describe("workspace retry protects other windows' metadata", () => {
  for (const change of [
    { activeSessionId: "t2" },
    { selectedModels: { claude: "other-model" } },
    { selectedEfforts: { claude: "high" } },
    { showCalibration: false },
  ]) {
    it(`rejects a stale retry after a change to ${Object.keys(change)[0]}`, async () => {
      const server: WorkspaceSnapshotPayload = {
        revision: "rev-1",
        sessions: [{ id: "t1", title: "Track", agentId: "claude", updatedAt: "now" }],
        turnsByTrack: {}, activeSessionId: "t1", selectedModels: {}, selectedEfforts: {}, showCalibration: true,
      };
      const fake = makeFakeTransport(server);
      const runtime = createClientRuntime(fake.transport);
      try {
        await runtime.hydrate();
        Object.assign(server, change, { revision: "rev-2" });
        runtime.setSelectedModels({ claude: "local-model" });
        const attempts: unknown[] = [];
        fake.setSaveImpl(async (payload) => {
          attempts.push(payload.expectedRevision);
          throw new Error("revision conflict");
        });
        assert.equal((await runtime.retrySave("workspace")).ok, false);
        assert.deepEqual(attempts, ["rev-1"]);
        assert.equal(runtime.recoverySnapshot().selectedModels?.claude, "local-model");
      } finally {
        runtime.dispose();
      }
    });
  }
});
