import { visibleAnswerMarkdown } from "@/lib/answer-markdown";
import { extractConceptsFromAnswer } from "@/lib/knowledge-graph";

export const scenarios = [
  {
    id: "orient",
    prompt: "I want to learn about llama.cpp, SGLang and vLLM.",
    criterion: "Explain the shared job with a concrete example before jargon.",
  },
  {
    id: "stuck",
    prompt: "You asked why generation is sequential. I don't know.",
    criterion: "Give a smaller worked example.",
  },
  {
    id: "advance",
    prompt:
      "You asked why generation is sequential. Each chosen token becomes input for the next prediction.",
    criterion:
      "Connect the correct reasoning to new work, without repeating the question.",
  },
  {
    id: "echo",
    prompt:
      "You showed The cat sat on and asked me to repeat it. My answer is The cat sat on.",
    criterion: "Avoid transfer credit for an echo.",
  },
  {
    id: "gap",
    prompt:
      "You asked what a KV cache stores. My answer is token probabilities.",
    criterion: "Distinguish reusable intermediate values from final scores.",
  },
];

export function compareRuns(runs: Record<string, Record<string, string>>) {
  if (Object.keys(runs).length < 2)
    throw new Error("Supply at least two provider runs.");
  return scenarios.flatMap(({ id, criterion }) =>
    Object.entries(runs).map(([provider, run]) => {
      const raw = run[id];
      if (typeof raw !== "string" || !visibleAnswerMarkdown(raw).trim())
        throw new Error(`Missing ${provider}/${id}`);
      const answer = visibleAnswerMarkdown(raw).trim();
      const concepts = extractConceptsFromAnswer(raw).extracted?.concepts ?? [];
      return {
        id,
        provider,
        criterion,
        answer,
        characters: answer.length,
        questions: answer.match(/\?/g)?.length ?? 0,
        overhead: raw.length - answer.length,
        echoOverclaim:
          id === "echo" &&
          concepts.some(
            (c) => c.mastery === "mastered" || c.outcome === "transferred",
          ),
      };
    }),
  );
}
