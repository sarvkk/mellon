import test from "node:test";
import assert from "node:assert/strict";

import {
  DAY_MS,
  buildPrerequisiteIndex,
  buildTriagePlan,
  computePrerequisiteWeights,
  createInitialFsrsState,
} from "@/lib/fsrs";
import {
  EMPTY_KNOWLEDGE_GRAPH,
  canonicalEdgeKey,
  consolidateConcepts,
  gradeConceptInGraph,
  mergeConceptsIntoGraph,
  reconcileKnowledgeGraphs,
  slugifyConceptId,
  type ConceptEdge,
  type ConceptNode,
  type KnowledgeGraphData,
} from "@/lib/knowledge-graph";
import {
  computeCommunities,
  computeDownstreamUnlockCounts,
  computeFrontierIds,
  computeNeighborhood,
  computePrerequisiteLayers,
  findBlockingPath,
  seedNodePositions,
} from "@/lib/knowledge-graph-analytics";

function makeConcept(
  id: string,
  mastery: ConceptNode["mastery"] = "practiced",
  ts = Date.UTC(2026, 0, 1),
): ConceptNode {
  return {
    id,
    label: id,
    summary: `Summary for ${id}`,
    mastery,
    trackIds: ["t1"],
    projectIds: [],
    evidence: [],
    updatedAt: new Date(ts).toISOString(),
    fsrs: createInitialFsrsState(ts),
  };
}

test("slugifyConceptId preserves ASCII slugs, avoids non-ASCII collisions, and hashes >64-char truncations", () => {
  assert.equal(slugifyConceptId("KV cache"), "kv-cache");
  assert.equal(slugifyConceptId("C++"), "c-plus-plus");
  assert.equal(slugifyConceptId("C#"), "c-sharp");

  const hindi = slugifyConceptId("ज्ञान");
  const kanji = slugifyConceptId("数学");
  assert.notEqual(hindi, "concept");
  assert.notEqual(kanji, "concept");
  assert.notEqual(hindi, kanji);

  const prefix = "distributed-consensus-protocol-invariant-with-extremely-long-name";
  const a = slugifyConceptId(`${prefix}-alpha`);
  const b = slugifyConceptId(`${prefix}-beta`);
  assert.notEqual(a, b);
  assert.ok(a.length <= 64 && b.length <= 64);
});

test("typed edges coexist across extraction, reconciliation, and consolidation; deletedEdgeKeys persist", () => {
  const base = mergeConceptsIntoGraph(
    EMPTY_KNOWLEDGE_GRAPH,
    {
      concepts: [{ label: "Logs" }, { label: "Raft" }],
      edges: [{ from: "Logs", to: "Raft", relation: "relates_to" }],
    },
    { trackId: "t1", turnId: "turn-1", mode: "explain" },
  );

  // Adding an explicit prerequisite on the same endpoints must NOT be swallowed by relates_to.
  const withPrereq = mergeConceptsIntoGraph(
    base,
    {
      concepts: [],
      edges: [{ from: "Logs", to: "Raft", relation: "prerequisite" }],
    },
    { trackId: "t1", turnId: "turn-2", mode: "explain" },
  );

  assert.equal(withPrereq.edges.length, 2);
  assert.ok(withPrereq.edges.some((e) => e.relation === "relates_to"));
  assert.ok(withPrereq.edges.some((e) => e.relation === "prerequisite"));

  // Symmetric relations normalize regardless of direction.
  assert.equal(
    canonicalEdgeKey("logs", "raft", "relates_to"),
    canonicalEdgeKey("raft", "logs", "relates_to"),
  );
  assert.notEqual(
    canonicalEdgeKey("logs", "raft", "prerequisite"),
    canonicalEdgeKey("raft", "logs", "prerequisite"),
  );

  // Deleting an edge via deletedEdgeKeys prevents resurrection during reconciliation.
  const relatesKey = canonicalEdgeKey("logs", "raft", "relates_to");
  const withoutRelates: KnowledgeGraphData = {
    ...withPrereq,
    edges: withPrereq.edges.filter((e) => e.relation !== "relates_to"),
  };
  const reconciled = reconcileKnowledgeGraphs(
    withPrereq,
    withoutRelates,
    [],
    Date.now(),
    [relatesKey],
  );
  assert.equal(reconciled.edges.length, 1);
  assert.equal(reconciled.edges[0].relation, "prerequisite");

  // Consolidation preserves distinct typed edges after synonym merging.
  const synGraph: KnowledgeGraphData = {
    version: 1,
    updatedAt: new Date().toISOString(),
    nodes: [makeConcept("key-value-cache"), makeConcept("attention")],
    edges: [
      { source: "attention", target: "key-value-cache", relation: "relates_to", trackIds: ["t1"], weight: 1 },
      { source: "attention", target: "key-value-cache", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    ],
  };
  const consolidated = consolidateConcepts(synGraph);
  assert.equal(consolidated.edges.length, 2);
});

test("FIRe does not falsely claim a gap prerequisite was knocked out of the due queue", () => {
  const t0 = Date.UTC(2026, 0, 1);
  const tLater = t0 + 5 * DAY_MS;

  const graph: KnowledgeGraphData = {
    version: 1,
    updatedAt: new Date(t0).toISOString(),
    nodes: [
      makeConcept("quorum", "gap", t0),
      makeConcept("raft-commit", "practiced", t0),
    ],
    edges: [
      { source: "quorum", target: "raft-commit", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    ],
  };

  // Triage must not claim raft-commit knocks out the gap prerequisite.
  const triage = buildTriagePlan(
    graph.nodes.map((n) => ({
      id: n.id,
      label: n.label,
      summary: n.summary,
      mastery: n.mastery,
      fsrs: n.fsrs!,
    })),
    graph.edges,
    { nowMs: tLater },
  );
  const raftTarget = triage.targets.find((t) => t.conceptId === "raft-commit");
  assert.equal(raftTarget?.knocksOutIds.includes("quorum") ?? false, false);

  // Grading raft-commit propagates implicit credit but does NOT report quorum as knocked out while it's a gap.
  const graded = gradeConceptInGraph(graph, {
    conceptId: "raft-commit",
    rating: 4,
    nowMs: tLater,
  });
  assert.equal(graded.knockedOutIds.includes("quorum"), false);
  assert.equal(graded.propagatedIds.includes("quorum"), true);
});

test("buildPrerequisiteIndex matches direct edge traversal in computePrerequisiteWeights", () => {
  const edges: ConceptEdge[] = [
    { source: "a", target: "b", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "b", target: "c", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "a", target: "c", relation: "relates_to", trackIds: ["t1"], weight: 1 },
  ];
  const index = buildPrerequisiteIndex(edges);
  assert.deepEqual(
    computePrerequisiteWeights("c", index, 0.55, 4),
    computePrerequisiteWeights("c", edges, 0.55, 4),
  );
});

test("computePrerequisiteLayers handles DAG depth and condenses prerequisite cycles safely", () => {
  const nodes = ["a", "b", "c", "d", "e"].map((id) => makeConcept(id));
  const edges: ConceptEdge[] = [
    { source: "a", target: "b", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "b", target: "c", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    // Cycle between c and d
    { source: "c", target: "d", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "d", target: "c", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "d", target: "e", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
  ];

  const layers = computePrerequisiteLayers(nodes, edges);
  assert.equal(layers.hasHierarchy, true);
  assert.equal(layers.layerByNode.get("a"), 0);
  assert.equal(layers.layerByNode.get("b"), 1);
  assert.equal(layers.layerByNode.get("c"), 2);
  assert.equal(layers.layerByNode.get("d"), 2);
  assert.equal(layers.layerByNode.get("e"), 3);
  assert.equal(layers.cycleNodeIds.has("c"), true);
  assert.equal(layers.cycleNodeIds.has("d"), true);
  assert.equal(layers.cycleNodeIds.has("a"), false);
});

test("findBlockingPath traces shortest remediation chain from root gap to target concept", () => {
  const nodes = [
    makeConcept("logs", "gap"),
    makeConcept("quorum", "practiced"),
    makeConcept("raft", "introduced"),
    makeConcept("unrelated", "gap"),
  ];
  const edges: ConceptEdge[] = [
    { source: "logs", target: "quorum", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "quorum", target: "raft", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "unrelated", target: "raft", relation: "relates_to", trackIds: ["t1"], weight: 1 },
  ];

  const result = findBlockingPath("raft", nodes, edges, new Set(["logs"]));
  assert.equal(result.rootBlockerId, "logs");
  assert.deepEqual(result.shortestChain, ["logs", "quorum", "raft"]);
  assert.equal(result.blockerIds.has("unrelated"), false);
  assert.equal(result.pathEdgeKeys.size, 2);
});

test("computeNeighborhood supports multi-hop and directional filtering", () => {
  const edges: ConceptEdge[] = [
    { source: "a", target: "b", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "b", target: "c", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "c", target: "d", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
  ];

  const up1 = computeNeighborhood("c", edges, { hops: 1, direction: "upstream" });
  assert.deepEqual(Array.from(up1.nodeIds).sort(), ["b", "c"]);

  const up2 = computeNeighborhood("c", edges, { hops: 2, direction: "upstream" });
  assert.deepEqual(Array.from(up2.nodeIds).sort(), ["a", "b", "c"]);

  const down1 = computeNeighborhood("c", edges, { hops: 1, direction: "downstream" });
  assert.deepEqual(Array.from(down1.nodeIds).sort(), ["c", "d"]);
});

test("frontier, downstream unlocks, communities, and neighbor-aware layout seeding work cleanly", () => {
  const nodes = [
    makeConcept("a", "mastered"),
    makeConcept("b", "introduced"),
    makeConcept("c", "introduced"),
  ];
  const edges: ConceptEdge[] = [
    { source: "a", target: "b", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
    { source: "b", target: "c", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
  ];

  const frontier = computeFrontierIds(nodes, edges, new Set());
  assert.equal(frontier.has("b"), true);
  assert.equal(frontier.has("c"), false);

  const unlocks = computeDownstreamUnlockCounts(nodes, edges);
  assert.equal(unlocks.get("a"), 2);
  assert.equal(unlocks.get("b"), 1);
  assert.equal(unlocks.get("c"), 0);

  const comm = computeCommunities(nodes, edges);
  assert.ok(comm.hubIds.size >= 1);

  // Saved position for `a` is preserved and new neighbor `b` seeds near `a`.
  const seeded = seedNodePositions(nodes, edges, { a: { x: 200, y: -150, pinned: true } });
  assert.deepEqual(seeded.get("a"), { x: 200, y: -150, pinned: true });
  const posB = seeded.get("b")!;
  assert.ok(Math.hypot(posB.x - 200, posB.y - -150) <= 60);
});

test("regression: Unicode combining marks stay distinct and supplementary truncation stays valid UTF-16", () => {
  assert.notEqual(slugifyConceptId("दिन"), slugifyConceptId("दान"));
  const longEmoji = "🚀".repeat(70);
  const id = slugifyConceptId(longEmoji);
  // Ensure no unpaired UTF-16 surrogates
  assert.equal(id.isWellFormed(), true);
});

test("regression: iterative Tarjan SCC handles 10,000-node chain and large cycle without stack overflow", () => {
  const n = 10_000;
  const nodes = Array.from({ length: n }, (_, i) => ({ id: `n-${i}` }));
  const edges: ConceptEdge[] = Array.from({ length: n - 1 }, (_, i) => ({
    source: `n-${i}`,
    target: `n-${i + 1}`,
    relation: "prerequisite",
    trackIds: ["t1"],
    weight: 1,
  }));

  const chainLayers = computePrerequisiteLayers(nodes, edges);
  assert.equal(chainLayers.maxLayer, n - 1);
  assert.equal(chainLayers.layerByNode.get("n-0"), 0);
  assert.equal(chainLayers.layerByNode.get(`n-${n - 1}`), n - 1);
  assert.equal(chainLayers.cycleNodeIds.size, 0);

  // Close the chain into a 10,000-node cycle
  edges.push({ source: `n-${n - 1}`, target: "n-0", relation: "prerequisite", trackIds: ["t1"], weight: 1 });
  const cycleLayers = computePrerequisiteLayers(nodes, edges);
  assert.equal(cycleLayers.cycleNodeIds.size, n);
  assert.equal(cycleLayers.maxLayer, 0);
});

test("regression: edgeTombstones block stale resurrection and manualOverride: false survives stale true snapshots", () => {
  const t0 = Date.UTC(2026, 0, 1);
  const t1 = t0 + 10_000;
  const t2 = t0 + 20_000;

  const original: KnowledgeGraphData = {
    version: 1,
    updatedAt: new Date(t0).toISOString(),
    nodes: [
      { ...makeConcept("a", "mastered", t0), manualOverride: true },
      makeConcept("b", "practiced", t0),
    ],
    edges: [{ source: "a", target: "b", relation: "prerequisite", trackIds: ["t1"], weight: 1 }],
  };

  // Delete edge and unlock manualOverride at t1
  const edgeKey = canonicalEdgeKey("a", "b", "prerequisite");
  const afterDelete = reconcileKnowledgeGraphs(
    original,
    {
      ...original,
      updatedAt: new Date(t1).toISOString(),
      nodes: [
        { ...original.nodes[0], manualOverride: false, updatedAt: new Date(t1).toISOString() },
        original.nodes[1],
      ],
      edges: [],
    },
    [],
    t1,
    [edgeKey],
  );
  assert.equal(afterDelete.edges.length, 0);
  assert.equal(afterDelete.nodes.find((n) => n.id === "a")?.manualOverride, false);

  // Stale snapshot from t0 must NOT resurrect the deleted edge or re-lock manualOverride
  const afterStale = reconcileKnowledgeGraphs(afterDelete, original, [], t2, []);
  assert.equal(afterStale.edges.length, 0);
  assert.equal(afterStale.nodes.find((n) => n.id === "a")?.manualOverride, false);
});

test("regression: seedNodePositions ignores Object.prototype keys like constructor and toString", () => {
  const nodes = [{ id: "constructor" }, { id: "toString" }, { id: "neighbor" }];
  const edges: ConceptEdge[] = [
    { source: "constructor", target: "neighbor", relation: "relates_to", trackIds: ["t1"], weight: 1 },
  ];
  const seeded = seedNodePositions(nodes, edges, {});
  for (const n of nodes) {
    const pos = seeded.get(n.id)!;
    assert.equal(Number.isFinite(pos.x), true);
    assert.equal(Number.isFinite(pos.y), true);
  }
});
