import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { EMPTY_KNOWLEDGE_GRAPH, mergeConceptsIntoGraph, type ConceptEvidence } from "@/lib/knowledge-graph";
import {
  loadKnowledgeGraphFromStore,
  loadStudyGraph,
  saveKnowledgeGraphToStore,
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
