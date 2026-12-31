import test from "node:test";
import assert from "node:assert/strict";
import {
  gradeConceptInGraph,
  type KnowledgeGraphData,
} from "@/lib/knowledge-graph";
import { afterGrade, resumeBatch } from "@/lib/review-batch";

function makeGraph(mastery: "gap" | "introduced" = "gap"): KnowledgeGraphData {
  return {
    version: 1,
    updatedAt: "2026-12-30T00:00:00.000Z",
    nodes: [
      {
        id: "wal-checkpoint",
        label: "WAL checkpointing",
        summary: "Flushing dirty pages before truncating the log",
        mastery,
        trackIds: ["track-1"],
        projectIds: ["proj-1"],
        updatedAt: "2026-12-30T00:00:00.000Z",
        evidence: [],
      },
    ],
    edges: [],
  };
}

test("gradeConceptInGraph marks assisted passes, caps FSRS interval, and keeps gaps open until unaided", () => {
  const nowMs = Date.parse("2026-12-31T00:00:00.000Z");

  const assisted = gradeConceptInGraph(makeGraph("gap"), {
    conceptId: "wal-checkpoint",
    rating: 4,
    usedHint: true,
    nowMs,
  });
  const unaided = gradeConceptInGraph(makeGraph("gap"), {
    conceptId: "wal-checkpoint",
    rating: 4,
    usedHint: false,
    nowMs,
  });

  assert.ok(assisted.updatedNode);
  assert.ok(unaided.updatedNode);

  // Assisted pass records assisted evidence and does not resolve a gap on its own.
  assert.equal(assisted.updatedNode.mastery, "gap");
  assert.equal(assisted.updatedNode.evidence.at(-1)?.assisted, true);
  assert.match(assisted.updatedNode.evidence.at(-1)?.note ?? "", /with hint/i);

  // Unaided pass resolves the gap to practiced and schedules a longer interval.
  assert.equal(unaided.updatedNode.mastery, "practiced");
  assert.equal(unaided.updatedNode.evidence.at(-1)?.assisted, undefined);
  assert.ok(
    Date.parse(assisted.updatedNode.fsrs!.dueAt) < Date.parse(unaided.updatedNode.fsrs!.dueAt),
    "assisted recall should come due sooner than unaided Easy recall",
  );
});

test("review-batch preserves usedHint on resume and clears it after grading", () => {
  const plan = {
    generatedAt: "2026-12-31T00:00:00.000Z",
    targets: [
      {
        conceptId: "c1",
        label: "Concept 1",
        summary: "",
        mastery: "gap" as const,
        prompt: {
          id: "p1",
          question: "Q1",
          createdAt: "2026-12-31T00:00:00.000Z",
          source: "fallback" as const,
        },
        priority: 1,
        reason: "Due",
        retrievability: 0.4,
        stabilityDays: 1,
        overdueDays: 2,
        knocksOutIds: [],
      },
      {
        conceptId: "c2",
        label: "Concept 2",
        summary: "",
        mastery: "gap" as const,
        prompt: {
          id: "p2",
          question: "Q2",
          createdAt: "2026-12-31T00:00:00.000Z",
          source: "fallback" as const,
        },
        priority: 2,
        reason: "Due",
        retrievability: 0.5,
        stabilityDays: 1,
        overdueDays: 1,
        knocksOutIds: [],
      },
    ],
    totalDue: 2,
    compressedCount: 0,
    eliminatedByFire: 0,
    frontier: [],
  };

  const resumed = resumeBatch(plan, {
    remaining: ["c1", "c2"],
    size: 2,
    attempt: "my draft",
    confidence: 3,
    revealed: false,
    usedHint: true,
  });
  assert.equal(resumed.usedHint, true);

  const next = afterGrade(plan, resumed);
  assert.deepEqual(next.remaining, ["c2"]);
  assert.equal(next.usedHint, undefined);
});
