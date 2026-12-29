import assert from "node:assert/strict";
import test from "node:test";
import { makeTurn } from "./make-turn";
import { learningState, studyHistory } from "@/lib/agent-handoff";
import { visibleAnswerMarkdown } from "@/lib/answer-markdown";
import { trimTurnForPersistence } from "@/lib/client-runtime/reconcile";
import { streamRequestSchema } from "@/lib/wire";
import { prepareTutorTurn } from "@/lib/acp/tutor-context";
import { roadmapContext } from "@/lib/roadmap";

const plan = {
  goal: "Compare inference engines",
  done: ["Tokens"],
  current: "KV cache",
  next: ["Batching"],
  optional: ["Online softmax"],
};
const reply = (roadmap: unknown) =>
  makeTurn({
    isStreaming: false,
    prompt: "Learn engines",
    answerMarkdown: `Study this.\n<mellon-concepts>${JSON.stringify({ roadmap })}</mellon-concepts>`,
  });

test("a saved roadmap follows successful turns through reload, fork and provider switch", () => {
  const first = reply(plan);
  const saved = JSON.parse(
    JSON.stringify([first, reply("advance")].map(trimTurnForPersistence)),
  );
  const { roadmap } = learningState(studyHistory(saved));
  assert.deepEqual(roadmap, {
    ...plan,
    done: ["Tokens", "KV cache"],
    current: "Batching",
    next: [],
  });
  assert.deepEqual(learningState(saved.slice(0, 1)).roadmap, plan);
  assert.equal(visibleAnswerMarkdown(first.answerMarkdown), "Study this.");
  const request = streamRequestSchema.parse({ roadmap });
  const context = { roadmap: roadmapContext(request.roadmap) };
  const fresh = prepareTutorTurn("next", "policy", context);
  assert.match(fresh.text, /Batching/);
  assert.equal(
    prepareTutorTurn("next", "policy", context, fresh.snapshot).text,
    "next",
  );
  assert.match(
    prepareTutorTurn(
      "next",
      "policy",
      { ...context, switched: true },
      fresh.snapshot,
    ).text,
    /Batching/,
  );
  assert.equal(
    learningState([...saved, reply("advance")]).roadmap?.current,
    null,
  );
});

test("failed, partial, repeated and malformed steps cannot replace progress", () => {
  const invalid = reply({ ...plan, next: ["KV cache"] });
  const history = studyHistory([
    reply(plan),
    { ...reply("advance"), incomplete: true },
    { ...reply("advance"), isStreaming: true },
    invalid,
    reply({ goal: "broken" }),
  ]);
  assert.deepEqual(learningState(history).roadmap, plan);
  assert.equal(learningState([]).roadmap, undefined);
  assert.equal(
    streamRequestSchema.safeParse({ roadmap: { ...plan, current: null } })
      .success,
    false,
  );
});
