import test from "node:test";
import assert from "node:assert/strict";
import {activeTrack, trackContext, trackTitle} from "@/lib/track-context";
import {reviewQueue, gradeConceptInGraph, evidenceLabel, type KnowledgeGraphData} from "@/lib/knowledge-graph";
import {afterGrade, resumeBatch} from "@/lib/review-batch";

const now = Date.UTC(2026, 3, 21);
const old = new Date(now - 864000000).toISOString();
function graph(): KnowledgeGraphData {
  return {
    version: 1, updatedAt: old,
    nodes: Array.from({length: 8}, (_, index) => ({
      id: String(index), label: "Concept " + index, summary: "Summary",
      mastery: "practiced", trackIds: ["t"], projectIds: [index ? "a" : "b"],
      updatedAt: old, evidence: [],
    })),
    edges: [{source: "0", target: "1", relation: "prerequisite", trackIds: ["t"], weight: 1}],
  };
}

test("track names skip slash commands and multiline excerpts, and expired snoozes reappear", () => {
  assert.equal(trackTitle("/quiz  Test   causality\nSecret excerpt"), "Test causality");
  const track = {id: "t", title: "Name", updatedAt: old, agentId: "codex" as const};
  assert.ok(activeTrack({...track, snoozedUntil: old}, now));
  assert.ok(!activeTrack({...track, snoozedUntil: new Date(now + 1000).toISOString()}, now));
  assert.ok(!activeTrack({...track, archived: true}));
  assert.ok(!activeTrack({...track, settled: true}));
});

test("project grades never refresh another project's prerequisites or assert transfer", () => {
  const data = graph();
  const queue = reviewQueue(data, "a", undefined, now);
  assert.equal(queue.triage.totalDue, 7);
  assert.equal(queue.triage.targets.length, 5);
  assert.equal(queue.triage.eliminatedByFire, 0);
  const result = gradeConceptInGraph(data, {projectId:"a", conceptId:"1", rating:4, nowMs:now});
  assert.deepEqual(result.propagatedIds, []);
  assert.equal(reviewQueue(result.graph, "b", undefined, now).due.length, 1);
  assert.equal(result.updatedNode?.mastery, "practiced");
  assert.equal(evidenceLabel(result.updatedNode!.evidence[0]), "Self-rated recall");
  assert.equal(gradeConceptInGraph(data, {projectId:"a", conceptId:"0", rating:3}).updatedNode, null);
});

test("resumed batches do not refill, repeat a miss, or apply an old answer to a new target", () => {
  const plan = reviewQueue(graph(), "a", undefined, now).triage;
  const batch = {...resumeBatch(plan, null), attempt:"My explanation", revealed:true};
  assert.deepEqual(resumeBatch(plan, batch), batch);
  const changed = {...plan, targets: plan.targets.slice(1)};
  assert.equal(resumeBatch(changed, batch).attempt, "");
  let next = afterGrade(plan, batch);
  assert.equal(next.remaining.length, 4);
  assert.equal(next.revealed, false);
  assert.ok(!next.remaining.includes(batch.remaining[0]));
  for (let i = 0; i < 4; i++) next = afterGrade(plan, next);
  assert.equal(next.remaining.length, 0);
});

test("continuation uses visible questions even when concept metadata exceeds the preview window", () => {
  const track = {id: "t", title: "Name", updatedAt: old, agentId: "codex" as const};
  const context = (answerMarkdown: string) => trackContext(track, [
    {answerMarkdown} as Parameters<typeof trackContext>[1][number],
  ]);
  const metadata = `<mellon-concepts>{"concepts":[{"summary":"${"x".repeat(4100)}","prompt":"Hidden recall?"}]}`;
  assert.equal(context(`What comes next?
${metadata}</mellon-concepts>`).question, "What comes next?");
  assert.equal(context(`Done.
${metadata}`).action, "Continue track");
});

test("a dismissed return point stays dismissed before its turns load", () => {
  const track = {id: "t", title: "Name", updatedAt: old, agentId: "codex" as const};
  const turn = {id: "a", answerMarkdown: "What comes next?"} as Parameters<typeof trackContext>[1][number];
  const loaded = trackContext(track, [turn]).returnKey;
  assert.equal(trackContext(track, [], "", true, 1).returnKey, loaded);
  assert.notEqual(trackContext(track, [turn, {...turn, id: "b"}]).returnKey, loaded);
  assert.notEqual(trackContext(track, [turn], "A draft").returnKey, loaded);
});
