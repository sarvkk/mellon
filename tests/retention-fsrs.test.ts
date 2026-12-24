import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  DAY_MS,
  applyImplicitRepetition,
  buildTriagePlan,
  computePrerequisiteWeights,
  computeRetrievability,
  createInitialFsrsState,
  scheduleFsrsReview,
} from "@/lib/fsrs";
import {
  EMPTY_KNOWLEDGE_GRAPH,
  ensureNodeFsrs,
  getDueConcepts,
  getGraphTriagePlan,
  gradeConceptInGraph,
  mergeConceptsIntoGraph,
  type KnowledgeGraphData,
} from "@/lib/knowledge-graph";
import { closeLocalDatabase } from "@/lib/local-db";
import {
  gradeConceptInStore,
  loadKnowledgeGraphFromStore,
  saveKnowledgeGraphToStore,
} from "@/lib/knowledge-graph-store";

test("FSRS power-law retrievability hits 0.9 at elapsed == stability and scales intervals across ratings", () => {
  const rAtS = computeRetrievability(10, 10);
  assert.ok(Math.abs(rAtS - 0.9) < 1e-6, `expected 0.9, got ${rAtS}`);

  const t0 = Date.UTC(2026, 0, 1);
  const initial = createInitialFsrsState(t0);
  const afterGood = scheduleFsrsReview(initial, 3, t0 + DAY_MS);
  const afterEasy = scheduleFsrsReview(initial, 4, t0 + DAY_MS);
  assert.ok(afterEasy.stability > afterGood.stability);
  assert.equal(afterGood.reps, 1);
  assert.equal(afterGood.lapses, 0);

  // Passing again after stability elapses grows stability meaningfully.
  const nextDue = Date.parse(afterGood.dueAt);
  const afterSecondGood = scheduleFsrsReview(afterGood, 3, nextDue);
  assert.ok(afterSecondGood.stability > afterGood.stability * 1.5);

  // Lapse shrinks stability and increments lapses.
  const afterLapse = scheduleFsrsReview(afterSecondGood, 1, nextDue + DAY_MS);
  assert.ok(afterLapse.stability < afterSecondGood.stability);
  assert.equal(afterLapse.lapses, 1);
  assert.equal(afterLapse.state, "relearning");
});

test("FIRe propagates fractional implicit repetition along prerequisite edges and knocks out overdue prerequisites", () => {
  const t0 = Date.UTC(2026, 0, 1);
  const tLater = t0 + 5 * DAY_MS;

  const edges = [
    { source: "logs", target: "quorum", relation: "prerequisite" as const, trackIds: ["t1"], weight: 1 },
    { source: "quorum", target: "raft-commit", relation: "prerequisite" as const, trackIds: ["t1"], weight: 1 },
  ];

  const weights = computePrerequisiteWeights("raft-commit", edges, 0.6, 4);
  assert.equal(weights.get("quorum"), 0.6);
  assert.equal(weights.get("logs"), 0.36);

  // Build graph where all 3 nodes are overdue at tLater.
  const graph: KnowledgeGraphData = {
    version: 1,
    updatedAt: new Date(t0).toISOString(),
    nodes: [
      {
        id: "logs",
        label: "Append-Only Logs",
        summary: "Durable ordered entries",
        mastery: "practiced",
        trackIds: ["t1"],
        projectIds: [],
        evidence: [],
        updatedAt: new Date(t0).toISOString(),
        fsrs: createInitialFsrsState(t0),
      },
      {
        id: "quorum",
        label: "Quorum Intersection",
        summary: "Any two majorities overlap",
        mastery: "practiced",
        trackIds: ["t1"],
        projectIds: [],
        evidence: [],
        updatedAt: new Date(t0).toISOString(),
        fsrs: createInitialFsrsState(t0),
      },
      {
        id: "raft-commit",
        label: "Raft Commit Rule",
        summary: "Leader only commits entries from its own term",
        mastery: "practiced",
        trackIds: ["t1"],
        projectIds: [],
        evidence: [],
        updatedAt: new Date(t0).toISOString(),
        fsrs: createInitialFsrsState(t0),
      },
    ],
    edges,
  };

  // Before grading, all 3 are due, and triage compresses 3 due nodes into 1 frontier target!
  assert.equal(getDueConcepts(graph, tLater).length, 3);
  const triage = getGraphTriagePlan(graph, { nowMs: tLater, maxTargets: 5 });
  assert.equal(triage.totalDue, 3);
  assert.equal(triage.targets.length, 1);
  assert.equal(triage.targets[0].conceptId, "raft-commit");
  assert.equal(triage.eliminatedByFire, 2);

  // Grading raft-commit Easy WITHOUT verifiedTransfer boosts FSRS and triggers FIRe
  // while capping automatic mastery at "practiced" (mastered requires transfer proof).
  const graded = gradeConceptInGraph(graph, {
    conceptId: "raft-commit",
    rating: 4,
    nowMs: tLater,
  });
  assert.equal(graded.updatedNode?.mastery, "practiced");
  assert.ok(graded.knockedOutIds.includes("quorum"));
  assert.ok(graded.knockedOutIds.includes("logs"));
  assert.equal(getDueConcepts(graded.graph, tLater).length, 0);

  // Explicit verifiedTransfer: true promotes to "mastered".
  const transferred = gradeConceptInGraph(graph, {
    conceptId: "raft-commit",
    rating: 4,
    verifiedTransfer: true,
    nowMs: tLater,
  });
  assert.equal(transferred.updatedNode?.mastery, "mastered");

  // Sanity check direct applyImplicitRepetition
  const direct = applyImplicitRepetition(createInitialFsrsState(t0), 0.55, tLater);
  assert.equal(direct.knockedOutDue, true);
  assert.ok(Date.parse(direct.state.dueAt) > tLater);
});

test("buildTriagePlan identifies Knowledge Frontier nodes whose prerequisites are ready", () => {
  const t0 = Date.UTC(2026, 0, 1);
  const plan = buildTriagePlan(
    [
      {
        id: "a",
        label: "Promises",
        summary: "Async value containers",
        mastery: "mastered",
        fsrs: { ...createInitialFsrsState(t0), dueAt: new Date(t0 + 10 * DAY_MS).toISOString() },
      },
      {
        id: "b",
        label: "Async Iterators",
        summary: "Pull-based async streams",
        mastery: "introduced",
        fsrs: { ...createInitialFsrsState(t0), dueAt: new Date(t0 + 10 * DAY_MS).toISOString() },
      },
    ],
    [{ source: "a", target: "b", relation: "prerequisite" }],
    { nowMs: t0 + DAY_MS },
  );
  assert.equal(plan.totalDue, 0);
  assert.equal(plan.frontier.length, 1);
  assert.equal(plan.frontier[0].conceptId, "b");
});

test("SQLite knowledge-graph store persists FSRS state, recall prompts, and grades across reopen", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-fsrs-store-"));
  const prevHome = process.env.MELLON_HOME;
  const prevDb = process.env.MELLON_DB_PATH;
  process.env.MELLON_HOME = tmp;
  process.env.MELLON_DB_PATH = path.join(tmp, "mellon.db");
  try {
    const graph = mergeConceptsIntoGraph(
      EMPTY_KNOWLEDGE_GRAPH,
      {
        concepts: [
          {
            label: "Memory Barriers",
            summary: "Prevent CPU and compiler reordering across synchronization points",
            mastery: "introduced",
            prompt: "Why can a store-load reorder happen on x86 TSO without a fence?",
          },
        ],
        edges: [],
      },
      { trackId: "t1", turnId: "turn-1", mode: "explain" },
    );

    const savedWorkspace = await saveKnowledgeGraphToStore(graph);
    closeLocalDatabase();

    const reloaded = await loadKnowledgeGraphFromStore();
    assert.equal(reloaded.nodes.length, 1);
    assert.equal(reloaded.nodes[0].recallPrompts?.[0]?.question.includes("x86 TSO"), true);
    assert.ok(ensureNodeFsrs(reloaded.nodes[0]).stability >= 1);

    // Grade in micro-drill popover (self-rated Easy caps at "practiced").
    const graded = await gradeConceptInStore({ conceptId: "memory-barriers", rating: 4 });
    assert.equal(graded.updatedNode?.mastery, "practiced");
    assert.equal(graded.updatedNode?.fsrs?.reps, 1);
    assert.equal(fs.existsSync(path.join(tmp, "knowledge-graph.json")), true);

    // Simulate a stale workspace window adding an unrelated concept and saving:
    // server reconciliation must preserve the micro-drill grade!
    const staleWithNewConcept = mergeConceptsIntoGraph(
      savedWorkspace,
      { concepts: [{ label: "Cache Coherence", summary: "MESI protocol", mastery: "introduced" }], edges: [] },
      { trackId: "t2", turnId: "turn-2", mode: "explain" },
    );
    await saveKnowledgeGraphToStore(staleWithNewConcept);
    const afterStaleSave = await loadKnowledgeGraphFromStore();
    const preserved = afterStaleSave.nodes.find((n) => n.id === "memory-barriers");
    assert.equal(preserved?.fsrs?.reps, 1);
    assert.equal(preserved?.mastery, "practiced");
    assert.equal(afterStaleSave.nodes.length, 2);
  } finally {
    closeLocalDatabase();
    if (prevHome === undefined) delete process.env.MELLON_HOME;
    else process.env.MELLON_HOME = prevHome;
    if (prevDb === undefined) delete process.env.MELLON_DB_PATH;
    else process.env.MELLON_DB_PATH = prevDb;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
