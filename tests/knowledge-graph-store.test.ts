import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createInitialFsrsState } from "@/lib/fsrs";
import {
  EMPTY_KNOWLEDGE_GRAPH,
  mergeConceptsIntoGraph,
  slugifyConceptId,
  type ConceptEvidence,
  type ConceptNode,
  type KnowledgeGraphData,
} from "@/lib/knowledge-graph";
import {
  gradeConceptInStore,
  loadKnowledgeGraphFromStore,
  loadStudyGraph,
  saveKnowledgeGraphToStore,
  seedAndGradeConceptInStore,
} from "@/lib/knowledge-graph-store";
import { getLocalDatabase, openLocalDatabase } from "@/lib/local-db";
import { makeTurn } from "./make-turn";
import { withTempEnv } from "./temp-env";

test("knowledge graph read cache hits, collapses app_state metadata read, isolates mutations, and invalidates on save/external edits", async (t) => {
  await withTempEnv(async (tmp) => {
    const initial = mergeConceptsIntoGraph(
      EMPTY_KNOWLEDGE_GRAPH,
      { concepts: [{ label: "B-tree" }], edges: [] },
      { trackId: "track-1", turnId: "turn-1", mode: "explain" },
    );
    const saved = await saveKnowledgeGraphToStore(initial);
    const db = await getLocalDatabase();
    const jsonPath = path.join(tmp, "knowledge-graph.json");

    const allMock = t.mock.method(db, "all");
    const readFileMock = t.mock.method(fs, "readFileSync");
    const countJsonReads = () =>
      readFileMock.mock.calls.filter(({ arguments: [p] }) => {
        const file = String(p);
        return file === jsonPath || file === `${jsonPath}.bak`;
      }).length;
    const countTableScans = () =>
      allMock.mock.calls.filter(({ arguments: [sql] }) =>
        /\bFROM (knowledge_concepts|knowledge_edges)\b/.test(sql),
      ).length;

    // Repeated reads hit the cache without re-scanning concept/edge tables or reading JSON.
    const hit1 = await loadKnowledgeGraphFromStore();
    const hit2 = await loadKnowledgeGraphFromStore();
    assert.equal(hit1.revision, saved.revision);
    assert.equal(hit2.nodes.length, 1);
    assert.equal(countTableScans(), 0);
    assert.equal(countJsonReads(), 0);

    // Mutating a returned graph must not poison the cached entry.
    hit1.nodes[0].label = "POISONED";
    hit1.nodes.push({ ...hit1.nodes[0], id: "injected", label: "Injected" });
    const afterMutate = await loadKnowledgeGraphFromStore();
    assert.equal(afterMutate.nodes.length, 1);
    assert.equal(afterMutate.nodes[0].label, "B-tree");
    assert.equal(countTableScans(), 0);

    // saveKnowledgeGraphToStore refreshes the cache immediately.
    const updated = mergeConceptsIntoGraph(
      afterMutate,
      { concepts: [{ label: "LSM tree" }], edges: [] },
      { trackId: "track-2", turnId: "turn-2", mode: "explain" },
    );
    const saved2 = await saveKnowledgeGraphToStore(updated);
    allMock.mock.resetCalls();
    readFileMock.mock.resetCalls();
    const afterSave = await loadKnowledgeGraphFromStore();
    assert.equal(afterSave.revision, saved2.revision);
    assert.equal(afterSave.nodes.length, 2);
    assert.equal(countTableScans(), 0);
    assert.equal(countJsonReads(), 0);

    // On node:sqlite, an external connection write bumps PRAGMA data_version and invalidates even if revision is unchanged.
    if (db.kind === "node:sqlite") {
      const otherDb = await openLocalDatabase({ dbPath: db.dbPath });
      try {
        const target = afterSave.nodes[0];
        const editedNode = { ...target, summary: "External SQLite edit" };
        otherDb.run(
          "UPDATE knowledge_concepts SET summary = ?, data = ? WHERE id = ?",
          [editedNode.summary, JSON.stringify(editedNode), target.id],
        );
      } finally {
        otherDb.close();
      }
      allMock.mock.resetCalls();
      const afterExternalDb = await loadKnowledgeGraphFromStore();
      assert.equal(afterExternalDb.nodes[0].summary, "External SQLite edit");
      assert.ok(countTableScans() > 0);
    }

    // External JSON edit invalidates cache and collapses app_state metadata reads into 1 query.
    allMock.mock.resetCalls();
    readFileMock.mock.resetCalls();
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const external = mergeConceptsIntoGraph(
      saved2,
      { concepts: [{ label: "Skip list" }], edges: [] },
      { trackId: "track-3", turnId: "turn-3", mode: "explain" },
    );
    fs.writeFileSync(jsonPath, `${JSON.stringify({ ...external, updatedAt: futureIso }, null, 2)}\n`);
    const afterExternalJson = await loadKnowledgeGraphFromStore();
    assert.equal(afterExternalJson.nodes.some((n) => n.label === "Skip list"), true);
    const appStateReads = allMock.mock.calls.filter(({ arguments: [sql] }) =>
      /\bFROM app_state\b/.test(sql),
    );
    assert.equal(appStateReads.length, 1);
    assert.equal(countJsonReads(), 1);

    // External .bak edit invalidates cache when primary JSON is corrupt.
    const evenNewerIso = new Date(Date.now() + 120_000).toISOString();
    const fromBak = mergeConceptsIntoGraph(
      afterExternalJson,
      { concepts: [{ label: "Bloom filter" }], edges: [] },
      { trackId: "track-4", turnId: "turn-4", mode: "explain" },
    );
    fs.writeFileSync(jsonPath, "{corrupt");
    fs.writeFileSync(`${jsonPath}.bak`, `${JSON.stringify({ ...fromBak, updatedAt: evenNewerIso }, null, 2)}\n`);
    const afterBak = await loadKnowledgeGraphFromStore();
    assert.equal(afterBak.nodes.some((n) => n.label === "Bloom filter"), true);

    // Changing MELLON_HOME with the same LocalDb instance must not hit the old path's cache.
    const altHome = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-alt-home-"));
    const prevHome = process.env.MELLON_HOME;
    try {
      const altIso = new Date(Date.now() + 180_000).toISOString();
      const altGraph = mergeConceptsIntoGraph(
        afterBak,
        { concepts: [{ label: "Raft" }], edges: [] },
        { trackId: "track-5", turnId: "turn-5", mode: "explain" },
      );
      fs.writeFileSync(
        path.join(altHome, "knowledge-graph.json"),
        `${JSON.stringify({ ...altGraph, updatedAt: altIso }, null, 2)}\n`,
      );
      process.env.MELLON_HOME = altHome;
      const fromAltHome = await loadKnowledgeGraphFromStore();
      assert.equal(fromAltHome.nodes.some((n) => n.label === "Raft"), true);
    } finally {
      if (prevHome === undefined) delete process.env.MELLON_HOME;
      else process.env.MELLON_HOME = prevHome;
      fs.rmSync(altHome, { recursive: true, force: true });
    }
  });
});

test("study graph recovers ordered evidence across many tracks", async (t) => {
  await withTempEnv(async () => {
    const trackIds = [
      "__proto__",
      ...Array.from({ length: 998 }, (_, i) => `track-${i}`),
      "quoted'?",
      "legacy\0id",
    ];
    const tracksWithAttempts = new Set([trackIds[0], trackIds[500], ...trackIds.slice(-2)]);
    const graph = mergeConceptsIntoGraph(
      EMPTY_KNOWLEDGE_GRAPH,
      { concepts: [{ label: "KV cache" }], edges: [] },
      { trackId: trackIds[0], turnId: "attempt", mode: "explain" },
    );
    const node = graph.nodes[0];
    const evidence = trackIds.map((trackId) => ({ ...node.evidence[0], trackId }));
    const settled: ConceptEvidence = { ...evidence[0], trackId: "settled", outcome: "recalled" };
    await saveKnowledgeGraphToStore({
      ...graph,
      nodes: [{ ...node, evidence: [...evidence, settled] }],
    });

    const db = await getLocalDatabase();
    const insertTurn = (trackId: string, id: string, seq: number, data: string) =>
      db.run("INSERT INTO turns (track_id, id, seq, data) VALUES (?, ?, ?, ?)", [trackId, id, seq, data]);
    const prior = JSON.stringify(makeTurn({ isStreaming: false, answerMarkdown: "What is cached?" }));
    const assessment = (note: string) =>
      `Answer. <mellon-concepts>${JSON.stringify({
        concepts: [{ label: "KV cache" }], outcome: "gap", evidence: note,
      })}</mellon-concepts>`;
    const attempt = (note: string) => JSON.stringify(makeTurn({
      id: "attempt",
      isStreaming: false,
      prompt: "Duplicate the token",
      answerMarkdown: assessment(note),
    }));
    db.transaction(() => {
      for (const trackId of [...tracksWithAttempts, settled.trackId]) {
        insertTurn(trackId, "z-first", 3, attempt("Earlier assessment"));
        insertTurn(trackId, "a-second", 3, attempt(`Assessment for ${trackId}`));
        insertTurn(trackId, "prior", 0, prior);
        insertTurn(trackId, "broken", 1, "{");
        insertTurn(trackId, "wrong-shape", 4, JSON.stringify({
          id: "attempt", answerMarkdown: assessment("Missing prompt"),
        }));
      }
    });

    const saved = await loadKnowledgeGraphFromStore();
    const reads = t.mock.method(db, "all");
    const recovered = await loadStudyGraph();
    const turnReads = reads.mock.calls.filter(({ arguments: [sql] }) => /\bFROM turns\b/.test(sql)).length;
    t.diagnostic(`${db.kind}: ${turnReads} turn reads for ${trackIds.length} candidate tracks`);
    assert.equal(turnReads, 3);
    assert.equal(recovered.nodes[0].evidence.length, saved.nodes[0].evidence.length);
    for (const [i, entry] of saved.nodes[0].evidence.entries()) {
      const expected = tracksWithAttempts.has(entry.trackId)
        ? { ...entry, outcome: "gap", note: `Assessment for ${entry.trackId}` }
        : entry;
      assert.deepEqual(recovered.nodes[0].evidence[i], expected);
    }
  });
});

test("loadStudyGraph caches unchanged recovery scans and invalidates on local or external DB writes", async (t) => {
  await withTempEnv(async () => {
    const graph = mergeConceptsIntoGraph(
      EMPTY_KNOWLEDGE_GRAPH,
      { concepts: [{ label: "WAL" }], edges: [] },
      { trackId: "track-1", turnId: "turn-1", mode: "explain" },
    );
    await saveKnowledgeGraphToStore(graph);
    const db = await getLocalDatabase();
    db.run(
      "INSERT INTO turns (track_id, id, seq, data) VALUES (?, ?, ?, ?)",
      ["track-1", "turn-1", 0, JSON.stringify(makeTurn({ id: "turn-1", isStreaming: false }))],
    );

    const reads = t.mock.method(db, "all");
    const countTurnReads = () =>
      reads.mock.calls.filter(({ arguments: [sql] }) => /\bFROM turns\b/.test(sql)).length;

    await loadStudyGraph();
    assert.equal(countTurnReads(), 1);

    reads.mock.resetCalls();
    await loadStudyGraph();
    assert.equal(countTurnReads(), 0);

    const epochBefore = db.writeEpoch;
    db.run(
      "INSERT INTO turns (track_id, id, seq, data) VALUES (?, ?, ?, ?)",
      ["track-1", "turn-2", 1, JSON.stringify(makeTurn({ id: "turn-2", isStreaming: false }))],
    );
    assert.ok(db.writeEpoch > epochBefore);

    reads.mock.resetCalls();
    await loadStudyGraph();
    assert.equal(countTurnReads(), 1);

    reads.mock.resetCalls();
    await loadStudyGraph();
    assert.equal(countTurnReads(), 0);

    if (db.kind === "node:sqlite") {
      const otherDb = await openLocalDatabase({ dbPath: db.dbPath });
      try {
        otherDb.run(
          "INSERT INTO turns (track_id, id, seq, data) VALUES (?, ?, ?, ?)",
          ["track-1", "turn-3", 2, JSON.stringify(makeTurn({ id: "turn-3", isStreaming: false }))],
        );
      } finally {
        otherDb.close();
      }
      reads.mock.resetCalls();
      await loadStudyGraph();
      assert.equal(countTurnReads(), 1);
    }
  });
});

test("studyGraphCache stays warm across non-turns writes and invalidates on turns writes or db.exec", async (t) => {
  await withTempEnv(async () => {
    const graph = mergeConceptsIntoGraph(
      EMPTY_KNOWLEDGE_GRAPH,
      { concepts: [{ label: "MVCC" }], edges: [] },
      { trackId: "track-1", turnId: "turn-1", mode: "explain" },
    );
    await saveKnowledgeGraphToStore(graph);
    const db = await getLocalDatabase();
    db.run(
      "INSERT INTO turns (track_id, id, seq, data) VALUES (?, ?, ?, ?)",
      ["track-1", "turn-1", 0, JSON.stringify(makeTurn({ id: "turn-1", isStreaming: false }))],
    );

    const reads = t.mock.method(db, "all");
    const countTurnReads = () =>
      reads.mock.calls.filter(({ arguments: [sql] }) => /\bFROM turns\b/.test(sql)).length;

    await loadStudyGraph();
    assert.equal(countTurnReads(), 1);

    // Same-connection writes to drafts, app_state, and tracks bump writeEpoch only.
    const writeEpochBefore = db.writeEpoch;
    const turnsEpochBefore = db.turnsWriteEpoch;
    const now = new Date().toISOString();
    db.run(
      "INSERT INTO drafts (track_id, text, updated_at) VALUES (?, ?, ?)",
      ["track-1", "draft text", now],
    );
    db.run(
      "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)",
      ["preferences", "{}", now],
    );
    db.run(
      "INSERT INTO tracks (id, title, updated_at, sort_order, data) VALUES (?, ?, ?, ?, ?)",
      ["track-1", "Track 1", now, 0, "{}"],
    );
    assert.equal(db.writeEpoch, writeEpochBefore + 3);
    assert.equal(db.turnsWriteEpoch, turnsEpochBefore);

    reads.mock.resetCalls();
    await loadStudyGraph();
    assert.equal(countTurnReads(), 0);

    // INSERT / UPDATE / DELETE on turns bump turnsWriteEpoch and invalidate the cache.
    const turn2Data = JSON.stringify(makeTurn({ id: "turn-2", isStreaming: false }));
    let prevTurnsEpoch = db.turnsWriteEpoch;
    db.run(
      "INSERT INTO turns (track_id, id, seq, data) VALUES (?, ?, ?, ?)",
      ["track-1", "turn-2", 1, turn2Data],
    );
    assert.equal(db.turnsWriteEpoch, prevTurnsEpoch + 1);
    reads.mock.resetCalls();
    await loadStudyGraph();
    assert.equal(countTurnReads(), 1);

    prevTurnsEpoch = db.turnsWriteEpoch;
    db.run(
      "UPDATE turns SET data = ? WHERE track_id = ? AND id = ?",
      [turn2Data, "track-1", "turn-2"],
    );
    assert.equal(db.turnsWriteEpoch, prevTurnsEpoch + 1);
    reads.mock.resetCalls();
    await loadStudyGraph();
    assert.equal(countTurnReads(), 1);

    prevTurnsEpoch = db.turnsWriteEpoch;
    db.run("DELETE FROM turns WHERE track_id = ? AND id = ?", ["track-1", "turn-2"]);
    assert.equal(db.turnsWriteEpoch, prevTurnsEpoch + 1);
    reads.mock.resetCalls();
    await loadStudyGraph();
    assert.equal(countTurnReads(), 1);

    // db.exec bumps turnsWriteEpoch unconditionally (fail-closed).
    prevTurnsEpoch = db.turnsWriteEpoch;
    db.exec("SELECT 1");
    assert.equal(db.turnsWriteEpoch, prevTurnsEpoch + 1);
    reads.mock.resetCalls();
    await loadStudyGraph();
    assert.equal(countTurnReads(), 1);
  });
});

test("study graph skips turn scans after an unrelated grade and returns the new revision", async (t) => {
  await withTempEnv(async () => {
    const timestamp = "2026-01-01T00:00:00.000Z";
    const pending = makeNode("wal", timestamp, {
      evidence: [{ trackId: "track-1", turnId: "turn-1", mode: "explain", timestamp }],
    });
    const reviewed = makeNode("mvcc", timestamp);
    const original = await saveKnowledgeGraphToStore({
      ...EMPTY_KNOWLEDGE_GRAPH,
      nodes: [pending, reviewed],
    });
    const db = await getLocalDatabase();
    db.run(
      "INSERT INTO turns (track_id, id, seq, data) VALUES (?, ?, ?, ?)",
      ["track-1", "turn-1", 0, JSON.stringify(makeTurn({ id: "turn-1", isStreaming: false }))],
    );
    const reads = t.mock.method(db, "all");
    const countTurnReads = () =>
      reads.mock.calls.filter(({ arguments: [sql] }) => /\bFROM turns\b/.test(sql)).length;

    await loadStudyGraph();
    assert.equal(countTurnReads(), 1);
    const graded = await gradeConceptInStore({ conceptId: reviewed.id, rating: 3 });
    assert.notEqual(graded.graph.revision, original.revision);
    assert.equal(graded.updatedNode?.fsrs?.reps, 1);

    reads.mock.resetCalls();
    assert.deepEqual(await loadStudyGraph(), graded.graph);
    assert.deepEqual(await loadStudyGraph(), graded.graph);
    assert.equal(countTurnReads(), 0);
  });
});

test("study graph rechecks recovery when pending evidence inputs change", async (t) => {
  const timestamp = "2026-01-01T00:00:00.000Z";
  const note = "Missed crash-recovery replay step";
  const evidence: ConceptEvidence = { trackId: "track-1", turnId: "attempt", mode: "quiz", timestamp };
  const pending = makeNode("wal", timestamp, { label: "WAL", evidence: [evidence] });
  const cases = [
    { input: "label", before: { ...pending, label: "MVCC" } },
    { input: "track ID", before: { ...pending, evidence: [{ ...evidence, trackId: "other-track" }] } },
    { input: "turn ID", before: { ...pending, evidence: [{ ...evidence, turnId: "other-turn" }] } },
    { input: "existing note", before: { ...pending, evidence: [{ ...evidence, note }] } },
    { input: "assessed status", before: { ...pending, evidence: [{ ...evidence, outcome: "recalled" }] } },
    {
      input: "mode",
      before: { ...pending, evidence: [{ ...evidence, mode: "explain", note }] },
      after: { ...pending, evidence: [{ ...evidence, note }] },
    },
  ] satisfies Array<{ input: string; before: ConceptNode; after?: ConceptNode }>;

  for (const { input, before, after = pending } of cases) {
    await t.test(input, async (caseTest) => {
      await withTempEnv(async () => {
        const original = await saveKnowledgeGraphToStore({
          ...EMPTY_KNOWLEDGE_GRAPH,
          nodes: [before],
        });
        const db = await getLocalDatabase();
        const attempt = makeTurn({
          id: "attempt",
          isStreaming: false,
          prompt: "My answer is that WAL writes data pages first.",
          answerMarkdown: `<mellon-concepts>${JSON.stringify({
            concepts: [{ label: "WAL", outcome: "gap", evidence: note }],
          })}</mellon-concepts>`,
        });
        db.run(
          "INSERT INTO turns (track_id, id, seq, data) VALUES (?, ?, ?, ?)",
          ["track-1", attempt.id, 0, JSON.stringify(attempt)],
        );
        assert.equal((await loadStudyGraph()).revision, original.revision);
        await saveKnowledgeGraphToStore({ ...original, nodes: [after] }, { replace: true });

        const reads = caseTest.mock.method(db, "all");
        const loaded = await loadStudyGraph();
        assert.equal(
          reads.mock.calls.filter(({ arguments: [sql] }) => /\bFROM turns\b/.test(sql)).length,
          1,
        );
        assert.deepEqual(loaded.nodes[0].evidence, after.evidence[0].note === note
          ? after.evidence
          : [{ ...evidence, outcome: "gap", note }]);
      });
    });
  }
});

test("study graph consolidates legacy synonym IDs even when pending evidence is unchanged", async () => {
  await withTempEnv(async () => {
    const timestamp = "2026-01-01T00:00:00.000Z";
    const pending = makeNode("wal", timestamp, {
      evidence: [{ trackId: "track-1", turnId: "turn-1", mode: "explain", timestamp }],
    });
    const original = await saveKnowledgeGraphToStore({
      ...EMPTY_KNOWLEDGE_GRAPH,
      nodes: [pending, makeNode("kv-cache", timestamp)],
    });
    assert.equal((await loadStudyGraph()).revision, original.revision);

    // Seed a legacy SQLite snapshot. The public save path consolidates IDs before writing.
    const db = await getLocalDatabase();
    const legacy = makeNode("key-value-cache", timestamp);
    db.transaction(() => {
      db.run("UPDATE knowledge_concepts SET data = ? WHERE id = ?", [
        JSON.stringify(legacy), "kv-cache",
      ]);
      db.run("UPDATE app_state SET value = ? WHERE key = 'knowledge_graph_revision'", [
        JSON.stringify("legacy-revision"),
      ]);
    });
    assert.ok((await loadKnowledgeGraphFromStore()).nodes.some((node) => node.id === legacy.id));

    const loaded = await loadStudyGraph();
    assert.notEqual(loaded.revision, "legacy-revision");
    assert.deepEqual(loaded.nodes.map((node) => node.id).sort(), ["kv-cache", "wal"]);
  });
});

function makeNode(id: string, tsIso: string, overrides?: Partial<ConceptNode>): ConceptNode {
  const tsMs = Date.parse(tsIso);
  return {
    id,
    label: `Label ${id}`,
    summary: `Summary for ${id}`,
    mastery: "practiced",
    trackIds: ["t1"],
    projectIds: ["p1"],
    evidence: [],
    updatedAt: tsIso,
    fsrs: createInitialFsrsState(tsMs),
    recallPrompts: [
      {
        id: `rp-${id}`,
        question: `Explain ${id}`,
        expectedInvariant: `Summary for ${id}`,
        createdAt: tsIso,
        source: "tutor",
      },
    ],
    ...overrides,
  };
}

test("saveKnowledgeGraphToStore diffs concepts, recall prompts, edges, and batches app_state", async (t) => {
  await withTempEnv(async () => {
    const t0 = "2026-01-01T00:00:00.000Z";
    const t1 = "2026-01-02T00:00:00.000Z";
    const nodes = Array.from({ length: 50 }, (_, i) =>
      makeNode(`c-${i}`, t0, i === 0
        ? {
            recallPrompts: [
              { id: "rp-keep", question: "Keep me", createdAt: t0, source: "tutor" },
              { id: "rp-drop", question: "Drop me", createdAt: t0, source: "tutor" },
              { id: "rp-move", question: "Move me", createdAt: t0, source: "tutor" },
            ],
          }
        : undefined),
    );
    const initial: KnowledgeGraphData = {
      version: 1,
      updatedAt: t0,
      nodes,
      edges: [
        { source: "c-0", target: "c-1", relation: "prerequisite", trackIds: ["t1"], weight: 1 },
        // Pipe-delimiter collision pair: must stay distinct via JSON tuple diff key.
        { source: "a|b", target: "c", relation: "relates_to", trackIds: ["t1"], weight: 1 },
        { source: "a", target: "b|c", relation: "relates_to", trackIds: ["t1"], weight: 1 },
        { source: "c-1", target: "c-2", relation: "relates_to", trackIds: ["t1"], weight: 1 },
      ],
    };

    const savedInitial = await saveKnowledgeGraphToStore(initial, { replace: true });
    const db = await getLocalDatabase();

    // Update 1 node, shrink its prompts, move rp-move to c-1, delete 1 edge, update 1 edge, add 1 edge.
    const nextNodes = savedInitial.nodes.map((node) => {
      if (node.id === "c-0") {
        return {
          ...node,
          summary: "Updated invariant",
          updatedAt: t1,
          recallPrompts: [{ id: "rp-keep", question: "Keep me", createdAt: t0, source: "tutor" as const }],
        };
      }
      if (node.id === "c-1") {
        return {
          ...node,
          updatedAt: t1,
          recallPrompts: [
            ...(node.recallPrompts ?? []),
            { id: "rp-move", question: "Move me", createdAt: t0, source: "tutor" as const },
          ],
        };
      }
      return node;
    });
    const nextEdges = [
      { source: "c-0", target: "c-1", relation: "prerequisite" as const, trackIds: ["t1"], weight: 2 },
      { source: "a|b", target: "c", relation: "relates_to" as const, trackIds: ["t1"], weight: 1 },
      { source: "c-2", target: "c-3", relation: "part_of" as const, trackIds: ["t1"], weight: 1 },
    ];

    const runs = t.mock.method(db, "run");
    await saveKnowledgeGraphToStore(
      { ...savedInitial, updatedAt: t1, nodes: nextNodes, edges: nextEdges },
      { replace: true },
    );

    const calls = runs.mock.calls.map(({ arguments: [sql, params] }) => ({
      sql: String(sql),
      params,
    }));
    const conceptDeletes = calls.filter((c) => /DELETE FROM knowledge_concepts/i.test(c.sql));
    const conceptUpserts = calls.filter((c) => /INSERT INTO knowledge_concepts/i.test(c.sql));
    const promptDeletes = calls.filter((c) => /DELETE FROM recall_prompts/i.test(c.sql));
    const promptUpserts = calls.filter((c) => /INSERT INTO recall_prompts/i.test(c.sql));
    const edgeDeletes = calls.filter((c) => /DELETE FROM knowledge_edges/i.test(c.sql));
    const edgeUpserts = calls.filter((c) => /INSERT INTO knowledge_edges/i.test(c.sql));
    const appStateUpserts = calls.filter((c) => /INSERT INTO app_state/i.test(c.sql));

    assert.equal(conceptDeletes.length, 0);
    assert.equal(conceptUpserts.length, 2); // c-0 and c-1 only
    assert.equal(promptDeletes.length, 1);
    assert.deepEqual(promptDeletes[0].params, ["rp-drop"]);
    assert.equal(promptUpserts.length, 1); // rp-move moved to c-1; rp-keep untouched
    assert.equal(promptUpserts[0].params?.[0], "rp-move");
    assert.equal(promptUpserts[0].params?.[1], "c-1");
    assert.equal(edgeDeletes.length, 2); // a->b|c and c-1->c-2 deleted; a|b->c kept
    assert.equal(edgeUpserts.length, 2); // c-0->c-1 weight updated and c-2->c-3 added
    assert.equal(appStateUpserts.length, 1); // single multi-row upsert

    // node:sqlite returns null-prototype row objects; copy to plain objects before deepEqual.
    const remainingPrompts = db
      .all<{ id: string; concept_id: string }>(
        "SELECT id, concept_id FROM recall_prompts WHERE id IN ('rp-keep', 'rp-drop', 'rp-move') ORDER BY id",
      )
      .map((row) => ({ ...row }));
    assert.deepEqual(remainingPrompts, [
      { id: "rp-keep", concept_id: "c-0" },
      { id: "rp-move", concept_id: "c-1" },
    ]);
    const remainingEdges = db
      .all<{ source: string; target: string; weight: number }>(
        "SELECT source, target, weight FROM knowledge_edges ORDER BY source, target",
      )
      .map((row) => ({ ...row }));
    assert.deepEqual(remainingEdges, [
      { source: "a|b", target: "c", weight: 1 },
      { source: "c-0", target: "c-1", weight: 2 },
      { source: "c-2", target: "c-3", weight: 1 },
    ]);
  });
});

test("seedAndGradeConceptInStore handles unseeded, seeded, synonym consolidation, cache refresh, and preserves .bak", async (t) => {
  await withTempEnv(async (tmp) => {
    const t0 = "2026-01-01T00:00:00.000Z";
    const jsonPath = path.join(tmp, "knowledge-graph.json");
    const bakPath = `${jsonPath}.bak`;

    const initialGraph = await saveKnowledgeGraphToStore(
      {
        version: 1,
        updatedAt: t0,
        nodes: [
          makeNode("existing-concept", t0, {
            trackIds: ["study-1"],
            evidence: [{ trackId: "study-1", turnId: "turn-0", mode: "explain", timestamp: t0 }],
          }),
        ],
        edges: [],
      },
      { replace: true },
    );
    const preFlightRaw = fs.readFileSync(jsonPath, "utf8");

    // (a) Unseeded concept: writes [seed, grade] evidence with flight trackId and preserves pre-flight .bak.
    const unseededId = slugifyConceptId("Write Ahead Log");
    const unseeded = await seedAndGradeConceptInStore({
      conceptId: unseededId,
      seed: {
        label: "Write Ahead Log",
        summary: "Verified via Flight Simulator (sabotage) in src/wal.ts",
        mastery: "practiced",
        trackId: "flight:f1",
        turnId: "flight-seed-f1",
        mode: "crucible",
        projectId: "proj-1",
      },
      grade: {
        rating: 4,
        verifiedTransfer: true,
        confidence: 3,
        note: "Survived sabotage flight",
      },
    });
    assert.ok(unseeded.updatedNode);
    assert.equal(unseeded.updatedNode.trackIds[0], "flight:f1");
    assert.equal(unseeded.updatedNode.mastery, "mastered");
    assert.equal(unseeded.updatedNode.fsrs?.reps, 1);
    assert.equal(unseeded.updatedNode.evidence.length, 2);
    assert.equal(unseeded.updatedNode.evidence[0].turnId, "flight-seed-f1");
    assert.equal(unseeded.updatedNode.evidence[0].outcome, undefined);
    assert.equal(unseeded.updatedNode.evidence[1].trackId, "flight:f1");
    assert.equal(unseeded.updatedNode.evidence[1].outcome, "transferred");
    assert.equal(unseeded.updatedNode.evidence[1].confidence, 3);
    assert.equal(fs.readFileSync(bakPath, "utf8"), preFlightRaw);
    assert.equal(JSON.parse(fs.readFileSync(jsonPath, "utf8")).revision, unseeded.graph.revision);

    // Read cache is refreshed immediately after seedAndGradeConceptInStore.
    const db = await getLocalDatabase();
    const allMock = t.mock.method(db, "all");
    const cachedAfterSeed = await loadKnowledgeGraphFromStore();
    assert.equal(cachedAfterSeed.revision, unseeded.graph.revision);
    assert.equal(
      allMock.mock.calls.filter(({ arguments: [sql] }) =>
        /\bFROM (knowledge_concepts|knowledge_edges)\b/.test(sql),
      ).length,
      0,
    );
    allMock.mock.restore();

    // (b) Already-seeded concept: does not emit a duplicate seed evidence entry.
    const alreadySeeded = await seedAndGradeConceptInStore({
      conceptId: "existing-concept",
      seed: {
        label: "Existing Concept",
        summary: "Should not re-seed",
        mastery: "practiced",
        trackId: "flight:f2",
        turnId: "flight-seed-f2",
        mode: "crucible",
        projectId: "proj-2",
      },
      grade: {
        rating: 4,
        verifiedTransfer: true,
        note: "Passed on existing concept",
      },
    });
    assert.ok(alreadySeeded.updatedNode);
    assert.equal(alreadySeeded.updatedNode.evidence.length, 2); // original turn-0 + grade only
    assert.equal(alreadySeeded.updatedNode.evidence.some((e) => e.turnId === "flight-seed-f2"), false);
    assert.equal(alreadySeeded.updatedNode.trackIds[0], "study-1");
    assert.equal(alreadySeeded.updatedNode.projectIds.includes("proj-2"), false);
    assert.notEqual(initialGraph.revision, alreadySeeded.graph.revision);

    // (c) Unconsolidated synonym in SQLite (`key-value-cache`, reps: 5) increments to reps: 6.
    const synonymNode = makeNode("key-value-cache", t0, {
      label: "Key-Value Cache",
      fsrs: {
        ...createInitialFsrsState(Date.parse(t0)),
        state: "review",
        reps: 5,
        stability: 12,
      },
    });
    db.run(
      `INSERT INTO knowledge_concepts
        (id, label, summary, mastery, stability, difficulty, reps, lapses, due_at, updated_at, data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        synonymNode.id,
        synonymNode.label,
        synonymNode.summary,
        synonymNode.mastery,
        synonymNode.fsrs!.stability,
        synonymNode.fsrs!.difficulty,
        synonymNode.fsrs!.reps,
        synonymNode.fsrs!.lapses,
        synonymNode.fsrs!.dueAt,
        synonymNode.updatedAt,
        JSON.stringify(synonymNode),
      ],
    );
    const kvId = slugifyConceptId("Key Value Cache");
    assert.equal(kvId, "kv-cache");
    const consolidated = await seedAndGradeConceptInStore({
      conceptId: kvId,
      seed: {
        label: "Key Value Cache",
        summary: "Verified via Flight Simulator",
        mastery: "practiced",
        trackId: "flight:f3",
        turnId: "flight-seed-f3",
        mode: "crucible",
      },
      grade: {
        rating: 4,
        verifiedTransfer: true,
        note: "Survived KV cache flight",
      },
    });
    assert.ok(consolidated.updatedNode);
    assert.equal(consolidated.updatedNode.id, "kv-cache");
    assert.equal(consolidated.updatedNode.fsrs?.reps, 6);
    assert.equal(consolidated.graph.nodes.some((n) => n.id === "key-value-cache"), false);
    assert.equal(
      db.get("SELECT id FROM knowledge_concepts WHERE id = 'key-value-cache'"),
      null,
    );
    assert.equal(consolidated.updatedNode.evidence.some((e) => e.turnId === "flight-seed-f3"), false);
  });
});

test("study graph filters out tracks without outcomes in SQL while keeping context turns for matches", async (t) => {
  await withTempEnv(async () => {
    const emptyTrackIds = ["empty-1", "empty-2", "empty\0legacy"];
    const matchTrackId = "match-track";
    const allTrackIds = [...emptyTrackIds, matchTrackId];
    const graph = mergeConceptsIntoGraph(
      EMPTY_KNOWLEDGE_GRAPH,
      { concepts: [{ label: "WAL" }], edges: [] },
      { trackId: matchTrackId, turnId: "attempt", mode: "explain" },
    );
    const node = graph.nodes[0];
    await saveKnowledgeGraphToStore({
      ...graph,
      nodes: [{ ...node, evidence: allTrackIds.map((trackId) => ({ ...node.evidence[0], trackId })) }],
    });

    const db = await getLocalDatabase();
    const insertTurn = (trackId: string, id: string, seq: number, data: string) =>
      db.run("INSERT INTO turns (track_id, id, seq, data) VALUES (?, ?, ?, ?)", [trackId, id, seq, data]);
    db.transaction(() => {
      for (const trackId of emptyTrackIds) {
        insertTurn(trackId, "t-0", 0, JSON.stringify(makeTurn({ id: "t-0", isStreaming: false, answerMarkdown: "No marker here" })));
        insertTurn(trackId, "t-1", 1, JSON.stringify(makeTurn({ id: "t-1", isStreaming: false, answerMarkdown: "Still plain chat" })));
      }
      insertTurn(matchTrackId, "ctx-0", 0, JSON.stringify(makeTurn({ id: "ctx-0", isStreaming: false, answerMarkdown: "What problem does WAL solve?" })));
      insertTurn(matchTrackId, "ctx-1", 1, JSON.stringify(makeTurn({ id: "ctx-1", isStreaming: false, answerMarkdown: "Follow-up prompt before grading." })));
      insertTurn(
        matchTrackId,
        "attempt",
        2,
        JSON.stringify(makeTurn({
          id: "attempt",
          isStreaming: false,
          prompt: "It ensures durability before overwriting data pages.",
          answerMarkdown: `Good. <mellon-concepts>${JSON.stringify({
            concepts: [{ label: "WAL", inherited: true }],
            outcome: "gap",
            evidence: "Missed crash-recovery replay step",
          })}</mellon-concepts>`,
        })),
      );
    });

    const saved = await loadKnowledgeGraphFromStore();
    const returnedRows: Array<{ track_id?: string; data: string }> = [];
    const origAll = db.all.bind(db);
    t.mock.method(db, "all", (sql: string, params?: Parameters<typeof db.all>[1]) => {
      const rows = origAll<{ track_id?: string; data: string }>(sql, params);
      if (/\bFROM turns\b/.test(sql)) returnedRows.push(...rows);
      return rows;
    });
    const parseMock = t.mock.method(JSON, "parse");

    const recovered = await loadStudyGraph();

    const parsedTexts = parseMock.mock.calls.map(({ arguments: [text] }) => String(text));
    assert.ok(parsedTexts.every((text) => !text.includes("No marker here") && !text.includes("Still plain chat")));
    parseMock.mock.restore();

    assert.equal(returnedRows.length, 3);
    assert.deepEqual(
      returnedRows.map((row) => [row.track_id, (JSON.parse(row.data) as { id: string }).id]),
      [
        [matchTrackId, "ctx-0"],
        [matchTrackId, "ctx-1"],
        [matchTrackId, "attempt"],
      ],
    );
    const matchEv = recovered.nodes[0].evidence.find((ev) => ev.trackId === matchTrackId);
    const savedMatchEv = saved.nodes[0].evidence.find((ev) => ev.trackId === matchTrackId);
    assert.deepEqual(matchEv, {
      ...savedMatchEv,
      outcome: "gap",
      note: "Missed crash-recovery replay step",
    });
    for (const trackId of emptyTrackIds) {
      assert.equal(recovered.nodes[0].evidence.find((ev) => ev.trackId === trackId)?.outcome, undefined);
    }
  });
});

test("gradeConceptInStore runs 1 transaction with 0 JSON reads when warm, enforces projectId, grades legacy synonyms, and refreshes cache", async (t) => {
  await withTempEnv(async (tmp) => {
    const t0 = "2026-01-01T00:00:00.000Z";
    const jsonPath = path.join(tmp, "knowledge-graph.json");
    const saved = await saveKnowledgeGraphToStore(
      {
        version: 1,
        updatedAt: t0,
        nodes: [makeNode("target", t0, { projectIds: ["proj-a"] })],
        edges: [],
      },
      { replace: true },
    );

    const db = await getLocalDatabase();
    let topLevelTx = 0;
    const origTx = db.transaction.bind(db);
    t.mock.method(db, "transaction", <T>(fn: () => T): T => {
      if (!db.inTransaction) topLevelTx += 1;
      return origTx(fn);
    });
    const readFileSyncMock = t.mock.method(fs, "readFileSync");
    const readFileAsyncMock = t.mock.method(fs.promises, "readFile");
    const countJsonReads = () =>
      [...readFileSyncMock.mock.calls, ...readFileAsyncMock.mock.calls].filter(
        ({ arguments: [p] }) => {
          const file = String(p);
          return file === jsonPath || file === `${jsonPath}.bak`;
        },
      ).length;

    // Cross-project grade is rejected without mutating DB or JSON.
    const rejected = await gradeConceptInStore({
      conceptId: "target",
      rating: 4,
      projectId: "proj-b",
    });
    assert.equal(rejected.updatedNode, null);
    assert.equal(countJsonReads(), 0);
    assert.equal(JSON.parse(fs.readFileSync(jsonPath, "utf8")).revision, saved.revision);

    // Warm grade runs 1 top-level transaction, 0 JSON reads, and forwards all fields.
    topLevelTx = 0;
    readFileSyncMock.mock.resetCalls();
    readFileAsyncMock.mock.resetCalls();
    const graded = await gradeConceptInStore({
      conceptId: "target",
      rating: 4,
      verifiedTransfer: true,
      projectId: "proj-a",
      note: "Verified transfer check",
      confidence: 4,
    });
    assert.equal(topLevelTx, 1);
    assert.equal(countJsonReads(), 0);
    assert.ok(graded.updatedNode);
    assert.equal(graded.updatedNode.mastery, "mastered");
    assert.equal(graded.updatedNode.fsrs?.reps, 1);
    assert.equal(graded.updatedNode.evidence.at(-1)?.note, "Verified transfer check");
    assert.equal(graded.updatedNode.evidence.at(-1)?.confidence, 4);
    assert.equal(graded.updatedNode.evidence.at(-1)?.outcome, "transferred");
    assert.equal(JSON.parse(fs.readFileSync(jsonPath, "utf8")).revision, graded.graph.revision);

    // graphCache is refreshed immediately after warm grade.
    const allMock = t.mock.method(db, "all");
    readFileSyncMock.mock.resetCalls();
    readFileAsyncMock.mock.resetCalls();
    const cached = await loadKnowledgeGraphFromStore();
    assert.equal(cached.revision, graded.graph.revision);
    assert.equal(cached.nodes[0].fsrs?.reps, 1);
    assert.equal(
      allMock.mock.calls.filter(({ arguments: [sql] }) =>
        /\bFROM (knowledge_concepts|knowledge_edges)\b/.test(sql),
      ).length,
      0,
    );
    assert.equal(countJsonReads(), 0);
    allMock.mock.restore();

    // Cold grade (invalidated JSON mtime) still runs 1 top-level transaction and 1 JSON read.
    topLevelTx = 0;
    readFileSyncMock.mock.resetCalls();
    readFileAsyncMock.mock.resetCalls();
    const st = fs.statSync(jsonPath);
    const bumped = new Date(st.mtimeMs + 1000);
    fs.utimesSync(jsonPath, bumped, bumped);
    const coldGraded = await gradeConceptInStore({
      conceptId: "target",
      rating: 3,
      projectId: "proj-a",
    });
    assert.equal(topLevelTx, 1);
    assert.equal(countJsonReads(), 1);
    assert.equal(coldGraded.updatedNode?.fsrs?.reps, 2);

    // Legacy synonym ID ("key-value-cache") still grades before post-grade consolidation.
    const synonymNode = makeNode("key-value-cache", t0, {
      label: "Key-Value Cache",
      projectIds: ["proj-a"],
      fsrs: {
        ...createInitialFsrsState(Date.parse(t0)),
        state: "review",
        reps: 5,
        stability: 12,
      },
    });
    db.run(
      `INSERT INTO knowledge_concepts
        (id, label, summary, mastery, stability, difficulty, reps, lapses, due_at, updated_at, data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        synonymNode.id,
        synonymNode.label,
        synonymNode.summary,
        synonymNode.mastery,
        synonymNode.fsrs!.stability,
        synonymNode.fsrs!.difficulty,
        synonymNode.fsrs!.reps,
        synonymNode.fsrs!.lapses,
        synonymNode.fsrs!.dueAt,
        synonymNode.updatedAt,
        JSON.stringify(synonymNode),
      ],
    );
    topLevelTx = 0;
    const synonymGraded = await gradeConceptInStore({
      conceptId: "key-value-cache",
      rating: 4,
      projectId: "proj-a",
    });
    assert.equal(topLevelTx, 1);
    assert.ok(synonymGraded.updatedNode);
    assert.equal(synonymGraded.updatedNode.fsrs?.reps, 6);
    assert.equal(synonymGraded.graph.nodes.some((n) => n.id === "key-value-cache"), false);
    assert.equal(synonymGraded.graph.nodes.find((n) => n.id === "kv-cache")?.fsrs?.reps, 6);
    assert.equal(db.get("SELECT id FROM knowledge_concepts WHERE id = 'key-value-cache'"), null);
  });
});
