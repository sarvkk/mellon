import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_KNOWLEDGE_GRAPH, mergeConceptsIntoGraph, type ConceptEvidence } from "@/lib/knowledge-graph";
import {
  loadKnowledgeGraphFromStore,
  loadStudyGraph,
  saveKnowledgeGraphToStore,
} from "@/lib/knowledge-graph-store";
import { getLocalDatabase } from "@/lib/local-db";
import { makeTurn } from "./make-turn";
import { withTempEnv } from "./temp-env";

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
