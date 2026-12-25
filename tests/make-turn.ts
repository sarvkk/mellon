import type { HarnessTurn } from "@/lib/acp/protocol";

export function makeTurn(overrides: Partial<HarnessTurn> = {}): HarnessTurn {
  return {
    id: "turn-1",
    role: "assistant",
    agentId: "claude",
    sessionMode: "default",
    learningMode: "explain",
    prompt: "Explain closures",
    createdAt: new Date().toISOString(),
    elapsedSeconds: 0,
    isStreaming: true,
    thinkingSteps: [],
    toolCalls: [],
    answerMarkdown: "",
    sources: [],
    followUps: [],
    contextChunks: [],
    rawWireEvents: [],
    ...overrides,
  };
}
