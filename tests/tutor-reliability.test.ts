import test from "node:test";
import assert from "node:assert/strict";
import { makeTurn } from "./make-turn";
import {
  extractConceptsFromAnswer,
  mergeConceptsIntoGraph,
  EMPTY_KNOWLEDGE_GRAPH,
  consolidateConcepts,
} from "@/lib/knowledge-graph";
import { recoverAssessments } from "@/lib/recover-assessments";
import { trackRoadmap, roadmapSchema } from "@/lib/roadmap";
import { turnUsageLabel } from "@/lib/acp/usage-analytics";

const tag = (data: unknown) =>
  "Answer. <mellon-concepts>" + JSON.stringify(data) + "</mellon-concepts>";
const raw = {
  concepts: [{ label: "KV cache" }],
  outcome: "gap",
  evidence: "Duplicated a token",
};
const meta = { trackId: "track", turnId: "second", mode: "explain" as const };
test("only one unambiguous concept inherits block evidence", () => {
  assert.equal(
    extractConceptsFromAnswer(tag(raw)).extracted?.concepts[0].outcome,
    "gap",
  );
  const many = { ...raw, concepts: [...raw.concepts, { label: "Attention" }] };
  assert.ok(
    extractConceptsFromAnswer(tag(many)).extracted?.concepts.every(
      (c) => !c.outcome,
    ),
  );
});
test("recover missed assessments once from saved attempts", () => {
  const graph = mergeConceptsIntoGraph(
    EMPTY_KNOWLEDGE_GRAPH,
    { concepts: raw.concepts, edges: [] },
    meta,
  );
  const turns = [
    makeTurn({ isStreaming: false, answerMarkdown: "What is cached?" }),
    makeTurn({
      isStreaming: false,
      id: "second",
      prompt: "Duplicate the token",
      answerMarkdown: tag(raw),
    }),
  ];
  const repaired = recoverAssessments(graph, { track: turns });
  assert.equal(repaired.nodes[0].mastery, "gap");
  assert.equal(repaired.nodes[0].evidence[0].outcome, "gap");
  assert.deepEqual(recoverAssessments(repaired, { track: turns }), repaired);
});
test("aliases share evidence but the inference stack stays distinct", () => {
  const g = mergeConceptsIntoGraph(
    EMPTY_KNOWLEDGE_GRAPH,
    {
      concepts: [
        { label: "Forward pass" },
        { label: "Inference (forward pass)" },
        { label: "AI inference stack" },
      ],
      edges: [],
    },
    meta,
  );
  assert.equal(consolidateConcepts(g).nodes.length, 2);
});
test("an explicit edit takes precedence and a supplied gap cannot advance a step", () => {
  const plan = roadmapSchema.parse({
    goal: "Engines",
    done: [],
    current: "Caching",
    next: ["Serving"],
  });
  const turns = [
    makeTurn({ isStreaming: false, roadmapOverride: plan }),
    makeTurn({
      isStreaming: false,
      answerMarkdown: tag({ ...raw, roadmap: "advance" }),
    }),
  ];
  assert.deepEqual(trackRoadmap(turns), plan);
});
test("cached tokens are separate from fresh input and total context", () => {
  const label = turnUsageLabel({
    inputTokens: 331,
    cachedReadTokens: 16646,
    outputTokens: 187,
    totalTokens: 17164,
    contextUsed: 17164,
    contextLimit: 100000,
    costUsd: 0,
    reasoningTokens: 0,
  });
  assert.match(label, /331 new/);
  assert.match(label, /cached/);
  assert.match(label, /187 out/);
  assert.match(label, /context/);
});

test("old refresh lists stay optional and manual choices take precedence", () => {
  const plan = roadmapSchema.parse({
    goal: "Learn serving",
    current: "Loop invariants",
    done: ["Attention"],
    next: ["Generalization", "Batching"],
  });
  const turns = [
    makeTurn({
      isStreaming: false,
      answerMarkdown:
        "Prerequisite refresh:\n\n- Loop invariant\n- Generalization",
    }),
    makeTurn({ isStreaming: false, answerMarkdown: tag({ roadmap: plan }) }),
  ];
  const cleaned = trackRoadmap(turns);
  assert.equal(cleaned?.current, "Batching");
  assert.deepEqual(cleaned?.optional, ["Loop invariants", "Generalization"]);
  assert.deepEqual(
    trackRoadmap([
      ...turns,
      makeTurn({ isStreaming: false, roadmapOverride: plan }),
      turns[1],
    ]),
    plan,
  );
});
