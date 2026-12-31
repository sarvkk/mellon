import test from "node:test";
import assert from "node:assert/strict";
import { buildHandoffPrompt, latestFailedTurnPrompt } from "@/lib/agent-handoff";
import type { HarnessTurn } from "@/lib/acp/protocol";

function makeTurn(overrides: Partial<HarnessTurn>): HarnessTurn {
  return {
    id: "turn-1",
    role: "assistant",
    agentId: "codex",
    sessionMode: "default",
    learningMode: "explain",
    prompt: "How does WAL recovery work?",
    createdAt: "2026-12-31T00:00:00.000Z",
    elapsedSeconds: 1.2,
    isStreaming: false,
    thinkingSteps: [],
    toolCalls: [],
    answerMarkdown: "Write-ahead logging records changes before flushing pages.",
    sources: [],
    followUps: [],
    contextChunks: [],
    rawWireEvents: [],
    ...overrides,
  };
}

test("latestFailedTurnPrompt captures trailing failed or rate-limited turn prompts", () => {
  const okTurn = makeTurn({ id: "t1" });
  assert.equal(latestFailedTurnPrompt([okTurn]), null);

  const failedTurn = makeTurn({
    id: "t2",
    prompt: "Now quiz me on checkpoint truncation.",
    incomplete: true,
    error: "429 rate limit exceeded",
    answerMarkdown: "Error: 429 rate limit exceeded",
  });
  assert.equal(
    latestFailedTurnPrompt([okTurn, failedTurn]),
    "Now quiz me on checkpoint truncation.",
  );
});

test("buildHandoffPrompt includes failed prompt by default and respects section toggles", () => {
  const okTurn = makeTurn({ id: "t1" });
  const failedTurn = makeTurn({
    id: "t2",
    prompt: "Explain ARIES redo vs undo.",
    incomplete: true,
    error: "Quota exhausted",
    answerMarkdown: "Error: Quota exhausted",
  });

  const full = buildHandoffPrompt({
    fromAgentId: "codex",
    toAgentId: "claude",
    learningMode: "explain",
    turns: [okTurn, failedTurn],
    includeFailedPrompt: true,
    concepts: [
      {
        id: "wal",
        label: "Write-Ahead Logging",
        summary: "Log changes before flushing pages",
        mastery: "practiced",
        trackIds: ["track-1"],
        projectIds: ["proj-1"],
        updatedAt: "2026-12-31T00:00:00.000Z",
        evidence: [],
      },
    ],
  });
  assert.match(full, /Goal: How does WAL recovery work\?/);
  assert.match(full, /Write-Ahead Logging \(practiced\)/);
  assert.match(full, /Pending learner prompt.*Explain ARIES redo vs undo\./);
  assert.match(full, /Answer the pending learner prompt above/);

  const minimal = buildHandoffPrompt({
    fromAgentId: "codex",
    toAgentId: "claude",
    learningMode: "explain",
    turns: [okTurn, failedTurn],
    includeHistory: false,
    includeConcepts: false,
    includeFailedPrompt: false,
  });
  assert.doesNotMatch(minimal, /Goal:/);
  assert.doesNotMatch(minimal, /Write-Ahead Logging/);
  assert.doesNotMatch(minimal, /Explain ARIES redo vs undo/);
});
