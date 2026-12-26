import test from "node:test";
import assert from "node:assert/strict";
import { DAY, feedbackEvents, weeklyEvidence, counterKey, recordLearning, readCounts, sumCounts } from "@/lib/learning-insights";
import type { ConceptEvidence, KnowledgeGraphData } from "@/lib/knowledge-graph";

const now = Date.UTC(2026, 4, 15, 12);
function evidence(day: number, outcome: ConceptEvidence["outcome"], turnId = "turn" + day): ConceptEvidence {
  return { trackId: "track", turnId, mode: "quiz", outcome, note: "Private feedback",
    timestamp: new Date(now - day * DAY).toISOString() };
}
function graph(...entries: ConceptEvidence[]): KnowledgeGraphData {
  const updatedAt = new Date(now).toISOString();
  return { version: 1, updatedAt, edges: [], nodes: [{id:"test", label:"Private label", summary:"",
    projectIds:[], trackIds:[], mastery:"practiced", updatedAt, evidence: entries}] };
}

test("transfer requires actual evidence and delayed transfer requires seven elapsed days", () => {
  const first = evidence(7, "recalled");
  const last = evidence(0, "transferred");
  const self = evidence(1, "transferred", "review-1");
  assert.equal(weeklyEvidence(graph(first, self), now).transfers.length, 0);
  assert.deepEqual(feedbackEvents(graph(first), first.turnId), ["attempts"]);
  assert.deepEqual(feedbackEvents(graph(first, self, last), last.turnId), ["delayed"]);
  assert.deepEqual(feedbackEvents(graph(evidence(6.99,"recalled"), last), last.turnId), []);
  assert.equal(weeklyEvidence(graph(first, last), now).transfers.length, 1);
});

test("two current gaps remain open until a demonstrated recovery", () => {
  const gaps = [evidence(5, "gap"), evidence(2, "gap"), evidence(1, "recalled", "review-1")];
  assert.equal(weeklyEvidence(graph(...gaps), now).recurring.length, 1);
  const resolved = graph(...gaps, evidence(0, "recalled"));
  assert.equal(weeklyEvidence(resolved, now).recurring.length, 0);
  assert.deepEqual(feedbackEvents(resolved, "turn0"), ["recoveries"]);
  assert.equal(weeklyEvidence(graph(evidence(7,"gap"), evidence(0,"gap")), now).recurring.length, 0);
});

test("local counts retain only seven days and never store source fields", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let raw = "invalid";
  Object.defineProperty(globalThis, "localStorage", {configurable:true, value:{
    getItem: () => raw,
    setItem: (key:string, value:string) => { assert.equal(key, counterKey); raw = value; },
  }});
  try {
    for (let day = 10; day >= 0; day--) recordLearning(["reviews"], now - day * DAY);
    recordLearning(feedbackEvents(graph(evidence(0,"gap")), "turn0"), now);
    assert.equal(readCounts(now).length, 7);
    assert.deepEqual(sumCounts(readCounts(now)), {attempts:1, returns:0, reviews:7, recoveries:0, delayed:0});
    assert.doesNotMatch(raw, /Private|turn0|track|note|path|token/);
    assert.deepEqual(readCounts(now + 7 * DAY), []);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
