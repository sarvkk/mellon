import test from "node:test";
import assert from "node:assert/strict";
import { visibleAnswerMarkdown } from "@/lib/answer-markdown";
import {
  extractConceptsFromAnswer,
  mergeConceptsIntoGraph,
  EMPTY_KNOWLEDGE_GRAPH,
} from "@/lib/knowledge-graph";
import { makeTurn } from "./make-turn";
import {
  reduceTurnEvent,
  resetTurnForReplay,
} from "@/lib/client-runtime/reconcile";
import { AcpSessionManager } from "@/lib/acp/session-manager";

test("partial and malformed tutor control text stays out of rendered answers", () => {
  const json = '{"concepts":[{"label":"Cache"}]}';
  for (const tail of [
    `<mellon-concepts>${json}</mellon-concepts>`,
    `< m ellon? formatting note\n< m ellon-concepts>${json}</mellon-concepts>`,
    "<hidden>note</hidden>",
    `<mellon_concepts>${json}`,
  ]) {
    for (let i = 1; i <= tail.length; i++)
      assert.equal(
        visibleAnswerMarkdown("Reply.\n" + tail.slice(0, i), true),
        "Reply.",
      );
    assert.equal(visibleAnswerMarkdown("Reply.\n" + tail), "Reply.");
  }
  assert.equal(
    extractConceptsFromAnswer(`< m ellon-concepts>${json}</mellon-concepts>`)
      .extracted?.concepts[0].label,
    "Cache",
  );
  assert.equal(visibleAnswerMarkdown("x < m, y < n"), "x < m, y < n");
});
test("explicit first-turn attempts are assessable while questions and quotes stay ungraded", () => {
  const grade = (attempt: string) =>
    mergeConceptsIntoGraph(
      EMPTY_KNOWLEDGE_GRAPH,
      {
        concepts: [
          {
            label: "Cache",
            outcome: "gap",
            evidence: "Confused keys with probabilities",
          },
        ],
        edges: [],
      },
      { attempt, turnId: "1", trackId: "x", mode: "explain" },
    ).nodes[0];
  assert.equal(
    grade("You asked what a KV cache stores. My answer is token probabilities.")
      .mastery,
    "gap",
  );
  assert.equal(
    grade("I think the KV cache stores probabilities.").evidence[0].outcome,
    "gap",
  );
  for (const s of [
    "What is stored in a KV cache?",
    "Explain why my answer is wrong",
    "My answer is",
    "I think I need help",
    "My answer is missing?",
    'They said "My answer is tokens"',
  ])
    assert.equal(grade(s).mastery, "introduced", s);
});
test("first text latency survives later deltas but resets on replay", () => {
  const turn = reduceTurnEvent(
    makeTurn(),
    "delta",
    { text: "A", firstTextMs: 1120 },
    "codex",
  ).turn;
  assert.equal(
    reduceTurnEvent(turn, "delta", { text: "B" }, "codex").turn.firstTextMs,
    1120,
  );
  assert.equal(resetTurnForReplay(turn).firstTextMs, undefined);
});
test("Codex reasoning effort is set once even when no config notification follows", async () => {
  const manager = new AcpSessionManager();
  manager.registerSession("track", {
    sessionId: "s",
    configOptions: [{ id: "reasoning_effort", currentValue: "high" }],
  });
  const calls: string[] = [];
  for (let i = 0; i < 2; i++)
    await manager.applyEffort("s", "low", async (method) => {
      calls.push(method);
      return { jsonrpc: "2.0", id: 1, result: {} };
    });
  assert.deepEqual(calls, ["session/set_config_option"]);
});

import { recoverAssessments } from "@/lib/recover-assessments";
test("saved first-turn gaps can be restored without replaying a review twice", () => {
  const answerMarkdown =
    'Correction. <mellon-concepts>{"concepts":[{"label":"Cache","outcome":"gap","evidence":"Confused cached keys with scores"}]}</mellon-concepts>';
  const turn = makeTurn({
    id: "1",
    prompt: "My answer is token probabilities.",
    isStreaming: false,
    answerMarkdown,
  });
  const old = mergeConceptsIntoGraph(
    EMPTY_KNOWLEDGE_GRAPH,
    { concepts: [{ label: "Cache" }], edges: [] },
    { mode: "explain", trackId: "t", turnId: "1" },
  );
  const recovered = recoverAssessments(old, { t: [turn] });
  assert.equal(recovered.nodes[0].mastery, "gap");
  assert.deepEqual(recoverAssessments(recovered, { t: [turn] }), recovered);
});

import { normalizeWorkspaceSnapshot } from "@/lib/client-runtime/reconcile";
import { ACP_AGENTS } from "@/lib/acp/protocol";
test("normalizeWorkspaceSnapshot falls back to a valid agentId for drafts, sessions, and turns", () => {
  const normalized = normalizeWorkspaceSnapshot({
    sessions: [
      { id: "s1", title: "Legacy", agentId: "removed-agent", updatedAt: "now" },
      { id: "s2", title: "Valid", agentId: "claude", updatedAt: "now" },
    ],
    turnsByTrack: {
      s1: [{ ...makeTurn({ id: "t1" }), agentId: "unknown-agent" as unknown as "claude" }],
    },
    drafts: [
      { id: "d1", text: "notes", updatedAt: "now" },
      { id: "d2", text: "with unknown", agentId: "ghost", updatedAt: "now" },
      { id: "d3", text: "with valid", agentId: "codex", updatedAt: "now" },
    ],
  });

  assert.equal(normalized.sessions[0].agentId, "opencode");
  assert.equal(normalized.sessions[1].agentId, "claude");
  assert.equal(normalized.turnsByTrack.s1[0].agentId, "opencode");
  assert.equal(normalized.drafts.length, 3);
  assert.equal(normalized.drafts[0].agentId, "opencode");
  assert.equal(normalized.drafts[1].agentId, "opencode");
  assert.equal(normalized.drafts[2].agentId, "codex");
  for (const draft of normalized.drafts) {
    assert.ok(ACP_AGENTS[draft.agentId]?.shortLabel);
  }
});
