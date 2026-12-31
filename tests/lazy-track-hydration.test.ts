import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openLocalDatabase } from "@/lib/local-db";
import { createClientRuntime } from "@/lib/client-runtime/runtime";
import type { ClientTransport } from "@/lib/client-runtime/types";
import type { HarnessTurn } from "@/lib/acp/protocol";
import type { WorkspaceSnapshotPayload } from "@/lib/wire";
import {
  readTrackTurns,
  readWorkspace,
  workspaceHasData,
  writeWorkspace,
} from "@/lib/workspace-store";
import { makeTurn } from "./make-turn";

describe("lazy track hydration", () => {
  it("readWorkspace({ lazyTurns: true }) returns only active track turns plus turnCountsByTrack", async () => {
    const db = await openLocalDatabase({ inMemory: true });
    try {
      writeWorkspace(db, {
        sessions: [
          { id: "track-a", title: "Active Track", agentId: "claude" },
          { id: "track-b", title: "Inactive Track", agentId: "codex" },
          { id: "track-c", title: "Empty Track", agentId: "agy" },
        ],
        turnsByTrack: {
          "track-a": [
            { id: "a-1", prompt: "Q1", answerMarkdown: "A1" },
            { id: "a-2", prompt: "Q2", answerMarkdown: "A2" },
          ],
          "track-b": [
            { id: "b-1", prompt: "BQ1", answerMarkdown: "BA1" },
            { id: "b-2", prompt: "BQ2", answerMarkdown: "BA2" },
            { id: "b-3", prompt: "BQ3", answerMarkdown: "BA3" },
          ],
          "track-c": [],
        },
        activeSessionId: "track-a",
      });

      const lazy = readWorkspace(db, { lazyTurns: true });
      assert.equal(lazy.sessions.length, 3);
      assert.deepEqual(lazy.loadedTrackIds, ["track-a"]);
      assert.equal(lazy.turnsByTrack["track-a"]?.length, 2);
      assert.equal("track-b" in lazy.turnsByTrack, false);
      assert.equal("track-c" in lazy.turnsByTrack, false);
      assert.deepEqual(lazy.turnCountsByTrack, {
        "track-a": 2,
        "track-b": 3,
        "track-c": 0,
      });
      assert.equal(workspaceHasData(lazy), true);

      // Per-track loader returns the full ordered turns for an inactive track.
      const trackBTurns = readTrackTurns(db, "track-b");
      assert.deepEqual(
        trackBTurns.map((t) => t.id),
        ["b-1", "b-2", "b-3"],
      );
    } finally {
      db.close();
    }
  });

  it("writeWorkspace preserves SQLite turns of unloaded inactive tracks omitted from turnsByTrack", async () => {
    const db = await openLocalDatabase({ inMemory: true });
    try {
      const seeded = writeWorkspace(db, {
        sessions: [
          { id: "track-a", title: "Active Track", agentId: "claude" },
          { id: "track-b", title: "Inactive Track", agentId: "codex" },
        ],
        turnsByTrack: {
          "track-a": [{ id: "a-1", prompt: "Q1", answerMarkdown: "A1" }],
          "track-b": [
            { id: "b-1", prompt: "Keep me 1", answerMarkdown: "Still here 1" },
            { id: "b-2", prompt: "Keep me 2", answerMarkdown: "Still here 2" },
          ],
        },
        activeSessionId: "track-a",
      });

      // Simulate a client that only loaded track-a saving a new turn on track-a
      // while omitting track-b from turnsByTrack.
      writeWorkspace(db, {
        sessions: [
          { id: "track-a", title: "Active Track", agentId: "claude" },
          { id: "track-b", title: "Inactive Track", agentId: "codex" },
        ],
        turnsByTrack: {
          "track-a": [
            { id: "a-1", prompt: "Q1", answerMarkdown: "A1" },
            { id: "a-2", prompt: "Q2", answerMarkdown: "A2" },
          ],
        },
        activeSessionId: "track-a",
        expectedRevision: seeded.revision,
      });

      const full = readWorkspace(db);
      assert.equal(full.turnsByTrack["track-a"]?.length, 2);
      assert.equal(full.turnsByTrack["track-b"]?.length, 2);
      assert.deepEqual(
        full.turnsByTrack["track-b"]?.map((t) => t.id),
        ["b-1", "b-2"],
      );
    } finally {
      db.close();
    }
  });

  it("ClientRuntime hydrates active track on boot, deduplicates lazy loads on switch, and preserves unloaded tracks on save", async () => {
    const db = await openLocalDatabase({ inMemory: true });
    try {
      writeWorkspace(db, {
        sessions: [
          { id: "track-a", title: "Active", agentId: "claude", updatedAt: "now" },
          { id: "track-b", title: "Inactive", agentId: "codex", updatedAt: "now" },
        ],
        turnsByTrack: {
          "track-a": [makeTurn({ id: "a-1", agentId: "claude", isStreaming: false, answerMarkdown: "hi" }) as unknown as { id: string }],
          "track-b": [
            makeTurn({ id: "b-1", agentId: "codex", isStreaming: false, answerMarkdown: "lazy 1" }) as unknown as { id: string },
            makeTurn({ id: "b-2", agentId: "codex", isStreaming: false, answerMarkdown: "lazy 2" }) as unknown as { id: string },
          ],
        },
        activeSessionId: "track-a",
      });

      const loadCalls: string[] = [];
      let resolveTrackB!: (turns: HarnessTurn[]) => void;
      const trackBDeferred = new Promise<HarnessTurn[]>((resolve) => {
        resolveTrackB = resolve;
      });

      const transport: ClientTransport = {
        kind: "http",
        async loadWorkspace(options) {
          const workspace = readWorkspace(db, options);
          return {
            storage: "sqlite",
            hasData: workspaceHasData(workspace),
            workspace: workspace as unknown as WorkspaceSnapshotPayload,
          };
        },
        async loadTrackTurns(trackId) {
          loadCalls.push(trackId);
          if (trackId === "track-b") {
            return trackBDeferred;
          }
          return readTrackTurns(db, trackId) as unknown as HarnessTurn[];
        },
        async saveWorkspace(workspace) {
          return writeWorkspace(db, workspace as Parameters<typeof writeWorkspace>[1]);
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

      const runtime = createClientRuntime(transport);
      try {
        await runtime.hydrate();

        // Only active track turns are present initially; inactive track is unloaded.
        assert.equal(runtime.getState().turnsByTrack["track-a"]?.length, 1);
        assert.equal("track-b" in runtime.getState().turnsByTrack, false);
        assert.equal(runtime.isTrackLoaded("track-a"), true);
        assert.equal(runtime.isTrackLoaded("track-b"), false);
        assert.equal(runtime.getState().turnCountsByTrack["track-b"], 2);

        // Mutating track-a and saving must NOT wipe track-b in SQLite.
        runtime.updateTrackTurns("track-a", (prev) => [
          ...prev,
          makeTurn({ id: "a-2", agentId: "claude", isStreaming: false, answerMarkdown: "second" }),
        ]);
        const saveResult = await runtime.retrySave("workspace");
        assert.equal(saveResult.ok, true);
        assert.equal(readTrackTurns(db, "track-b").length, 2);

        // Rapidly switching / calling ensureTrackLoaded deduplicates into one request.
        runtime.setActiveSessionId("track-b");
        const p1 = runtime.ensureTrackLoaded("track-b");
        const p2 = runtime.ensureTrackLoaded("track-b");
        assert.equal(loadCalls.filter((id) => id === "track-b").length, 1);
        assert.equal(runtime.getState().loadingTrackIds["track-b"], true);

        resolveTrackB(readTrackTurns(db, "track-b") as unknown as HarnessTurn[]);
        const [r1, r2] = await Promise.all([p1, p2]);
        assert.equal(r1.length, 2);
        assert.equal(r2.length, 2);
        assert.equal(runtime.isTrackLoaded("track-b"), true);
        assert.equal(runtime.getState().loadingTrackIds["track-b"], undefined);
        assert.deepEqual(
          runtime.getState().turnsByTrack["track-b"]?.map((t) => t.id),
          ["b-1", "b-2"],
        );
      } finally {
        runtime.dispose();
      }
    } finally {
      db.close();
    }
  });
});
