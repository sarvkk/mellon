import { prepareTutorTurn } from "@/lib/acp/tutor-context";
import test from "node:test";
import assert from "node:assert/strict";
import { makeTurn } from "./make-turn";
import { buildStudySystemPrompt } from "@/lib/llm/providers/config";
import { buildGraphMemoryContext } from "@/lib/learner-memory";
import {
  buildHandoffPrompt,
  httpStudyHistory,
  studyHistory,
} from "@/lib/agent-handoff";
import {
  EMPTY_KNOWLEDGE_GRAPH,
  extractConceptsFromAnswer,
  mergeConceptsIntoGraph,
} from "@/lib/knowledge-graph";
import { compareRuns, scenarios } from "../scripts/tutor-scenarios";

const meta = { trackId: "a", turnId: "1", mode: "quiz" as const };
const graph = mergeConceptsIntoGraph(
  EMPTY_KNOWLEDGE_GRAPH,
  {
    concepts: [
      { label: "Binary Search", mastery: "gap" },
      { label: "KV Cache", mastery: "gap" },
    ],
    edges: [],
  },
  meta,
);

test("explain permits teaching without a compulsory checkpoint", () => {
  assert.match(buildStudySystemPrompt("explain"), /without a question/i);
});
test("short replies keep the track topic and never fall back to unrelated concepts", () => {
  assert.equal(buildGraphMemoryContext(graph, { prompt: "idk" }), null);
  const brief = buildGraphMemoryContext(graph, {
    prompt: "idk",
    objective: "KV Cache",
  });
  assert.match(brief!.promptSection, /KV Cache/);
  assert.doesNotMatch(brief!.promptSection, /Binary/);
});
test("a failed retry contributes neither the question nor the error to handoff", () => {
  const turns = [
    makeTurn({
      isStreaming: false,
      prompt: "Learn inference",
      answerMarkdown: "Why cache?",
    }),
    makeTurn({
      isStreaming: false,
      prompt: "retry",
      answerMarkdown: "Could not run Codex: quota",
    }),
  ];
  assert.equal(studyHistory(turns).length, 1);
  const prompt = buildHandoffPrompt({
    fromAgentId: "codex",
    toAgentId: "claude",
    learningMode: "explain",
    turns,
  });
  assert.match(prompt, /Why cache/);
  assert.doesNotMatch(prompt, /retry|quota/);
});
test("echoes get practice only and independent recall precedes transfer", () => {
  const payload = (o: string, application = "") =>
    extractConceptsFromAnswer(
      `<mellon-concepts>{"concepts":[{"label":"Cache","outcome":"${o}","evidence":"Used prior state ${o}","application":"${application}"}]}</mellon-concepts>`,
    ).extracted!;
  const echo = mergeConceptsIntoGraph(
    EMPTY_KNOWLEDGE_GRAPH,
    payload("transferred"),
    {
      ...meta,
      attempt: "The cat sat on",
      previousAnswer: "Try: The cat sat on",
    },
  );
  assert.equal(echo.nodes[0].mastery, "practiced");
  assert.equal(echo.nodes[0].evidence[0].outcome, undefined);
  const recalled = mergeConceptsIntoGraph(echo, payload("recalled"), {
    ...meta,
    turnId: "2",
    attempt: "Reuse keys for past tokens",
    previousAnswer: "What can be reused?",
  });
  for (const claim of ["", "an invented application"]) {
    const repeated = mergeConceptsIntoGraph(recalled, payload("transferred", claim), {
      ...meta,
      turnId: "repeat",
      attempt: "Reuse the keys from earlier tokens",
      previousAnswer: "Why use a cache?",
    });
    assert.equal(repeated.nodes[0].mastery, "practiced");
  }
  const transfer = mergeConceptsIntoGraph(recalled, payload("transferred", "common document prefix across requests"), {
    ...meta,
    turnId: "3",
    attempt: "Reuse the common document prefix across requests",
    previousAnswer: "How would two users share work?",
  });
  assert.equal(transfer.nodes[0].mastery, "mastered");
});
test("provider comparison requires the same scenario set", () => {
  assert.throws(() => compareRuns({ a: {}, b: {} }));
  const answers = Object.fromEntries(
    scenarios.map((s) => [s.id, "A short reply."]),
  );
  assert.equal(
    compareRuns({ a: answers, b: answers }).length,
    2 * scenarios.length,
  );
});

test("session policy, dynamic memory and resume each have independent lifetimes", () => {
  const ctx = { memory: "review inference", resume: "last question" };
  const fresh = prepareTutorTurn("idk", "policy", ctx);
  assert.match(fresh.text, /policy.*last question.*review inference/s);
  assert.equal(
    prepareTutorTurn("idk", "policy", ctx, fresh.snapshot).text,
    "idk",
  );
  const changed = prepareTutorTurn(
    "next",
    "policy",
    { ...ctx, memory: "new gap" },
    fresh.snapshot,
  );
  assert.match(changed.text, /new gap/);
  assert.doesNotMatch(changed.text, /policy|last question/);
  assert.match(
    prepareTutorTurn(
      "next",
      "policy",
      { ...ctx, switched: true },
      fresh.snapshot,
    ).text,
    /last question/,
  );
});

test("an explanation alone cannot clear an observed misconception", () => {
  const gap = mergeConceptsIntoGraph(
    EMPTY_KNOWLEDGE_GRAPH,
    {
      concepts: [
        {
          label: "KV Cache",
          outcome: "gap",
          evidence: "Confused cached keys with probabilities",
        },
      ],
      edges: [],
    },
    {
      ...meta,
      mode: "explain",
      previousAnswer: "What does the cache store?",
      attempt: "probabilities",
    },
  );
  const again = mergeConceptsIntoGraph(
    gap,
    { concepts: [{ label: "KV Cache", mastery: "mastered" }], edges: [] },
    {
      ...meta,
      turnId: "2",
      mode: "explain",
      attempt: "explain it again",
      previousAnswer: "It saves keys and values.",
    },
  );
  assert.equal(again.nodes[0].mastery, "gap");
  assert.equal(again.nodes[0].evidence[0].outcome, "gap");
  assert.equal(again.nodes[0].evidence[1].outcome, undefined);
});

test("first claimed transfer is capped at practice and incomplete answers are ignored", () => {
  const claimed = mergeConceptsIntoGraph(
    EMPTY_KNOWLEDGE_GRAPH,
    {
      concepts: [
        {
          label: "Cache",
          outcome: "transferred",
          mastery: "mastered",
          evidence: "Applied to a server",
        },
      ],
      edges: [],
    },
    {
      ...meta,
      attempt: "Reuse the shared prefix",
      previousAnswer: "How can the server avoid repeated work?",
    },
  );
  assert.equal(claimed.nodes[0].mastery, "practiced");
  assert.deepEqual(
    studyHistory([
      makeTurn({
        isStreaming: false,
        incomplete: true,
        answerMarkdown: "partial",
      }),
    ]),
    [],
  );
});

test("HTTP history keeps the goal and the last tutor question without replaying handoff scaffolding", () => {
  const turns = Array.from({ length: 22 }, (_, i) =>
    makeTurn({
      isStreaming: false,
      prompt: "Step " + i,
      answerMarkdown: "Answer " + i,
    }),
  );
  turns.push(
    makeTurn({
      isStreaming: false,
      prompt: "[Mellon track handoff: a → b]\nold history",
      answerMarkdown: "What changed? <mellon-concepts>{}</mellon-concepts>",
    }),
  );
  const history = httpStudyHistory(turns);
  assert.equal(history.length, 20);
  assert.equal(history[0].prompt, "Step 0");
  assert.equal(history.at(-1)?.answer.trim(), "What changed?");
  assert.doesNotMatch(JSON.stringify(history), /old history|mellon-concepts/);
});
