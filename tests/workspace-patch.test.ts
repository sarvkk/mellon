import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openLocalDatabase } from "@/lib/local-db";
import {
  patchWorkspace,
  readWorkspace,
  WorkspaceConflictError,
} from "@/lib/workspace-store";
import { searchWorkspaceFts } from "@/lib/search-fts";

describe("patchWorkspace incremental mutations & SQLite preferences", () => {
  it("upserts/deletes tracks, turns, drafts, and preferences incrementally with FTS sync", async () => {
    const db = await openLocalDatabase({ inMemory: true });
    try {
      const r1 = patchWorkspace(db, {
        upsertTrack: {
          session: { id: "t1", title: "FlashAttention Tiling", agentId: "claude" },
        },
        upsertTurn: {
          trackId: "t1",
          turn: { id: "turn-1", prompt: "Derive online softmax rescaling", answer: "Keep running max m_i." },
        },
        setDraft: { trackId: "t1", text: "WIP follow-up" },
        preferences: {
          labDrafts: { "lab-1": { code: "def f(): pass", generation: 2, failedAttempts: 1, revealedHintCount: 0, updatedAt: "2026-12-26T00:00:00Z" } },
          keybinds: { overrides: { toggleTheme: "Alt+X" }, custom: [] },
        },
      });

      const snap1 = readWorkspace(db);
      assert.equal(snap1.sessions.length, 1);
      assert.equal(snap1.sessions[0].title, "FlashAttention Tiling");
      assert.equal(snap1.turnsByTrack.t1?.length, 1);
      assert.equal(snap1.draftsByTrack.t1, "WIP follow-up");
      const labDrafts = snap1.preferences?.labDrafts as
        | Record<string, { generation: number }>
        | undefined;
      assert.equal(labDrafts?.["lab-1"]?.generation, 2);

      const ftsHits = searchWorkspaceFts(db, "softmax");
      assert.ok(ftsHits.some((h) => h.trackId === "t1"));

      // Optimistic concurrency check rejects stale revision.
      assert.throws(() => {
        patchWorkspace(db, {
          upsertTrack: { session: { id: "t1", title: "Stale" } },
          expectedRevision: "wrong-rev",
        });
      }, WorkspaceConflictError);

      // Delete turn, clear draft, and remove one preference key.
      patchWorkspace(db, {
        deleteTurn: { trackId: "t1", turnId: "turn-1" },
        setDraft: { trackId: "t1", text: "" },
        preferences: { keybinds: null },
        expectedRevision: r1.revision,
      });

      const snap2 = readWorkspace(db);
      assert.equal(snap2.turnsByTrack.t1?.length, 0);
      assert.equal(snap2.draftsByTrack.t1, undefined);
      assert.equal(snap2.preferences?.keybinds, undefined);
      assert.ok(snap2.preferences?.labDrafts);
    } finally {
      db.close();
    }
  });
});
