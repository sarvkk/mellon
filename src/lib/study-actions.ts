import type { LearningMode } from "./acp/protocol";

export const STUDY_ACTIONS = [
  { mode: "explain", verb: "understand", object: "a concept", hint: "Work through one question at a time" },
  { mode: "plan", verb: "plan", object: "my studies", hint: "Decide what to learn first and how to check it" },
  { mode: "code", verb: "build", object: "an example", hint: "Write a small program or find a bug" },
  { mode: "feynman", verb: "explain", object: "in my own words", hint: "Teach it back and find gaps in my reasoning" },
  { mode: "quiz", verb: "test", object: "what I remember", hint: "Recall an idea and try it in a new situation" },
  { mode: "crucible", verb: "design", object: "a solution", hint: "Invent a design and test where it breaks" },
] as const satisfies readonly { mode: LearningMode; verb: string; object: string; hint: string }[];
