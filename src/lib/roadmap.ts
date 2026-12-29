import { z } from "zod";
import type { HarnessTurn } from "./acp/protocol";
import { CONCEPTS_BLOCK_RE } from "./answer-markdown";

const title = z
  .string()
  .trim()
  .min(1)
  .max(96)
  .regex(/^[^\r\n]+$/);
export const roadmapSchema = z
  .object({
    goal: z.string().trim().min(1).max(240),
    done: z.array(title).max(16),
    current: title.nullable(),
    next: z.array(title).max(15),
    optional: z.array(title).max(6).default([]),
  })
  .refine((plan) => {
    if (!plan.current && (!plan.done.length || plan.next.length)) return false;
    const core = [
      ...plan.done,
      ...(plan.current ? [plan.current] : []),
      ...plan.next,
    ];
    const all = [...core, ...plan.optional];
    return (
      core.length <= 16 &&
      new Set(all.map((s) => s.toLowerCase())).size === all.length
    );
  });
export type Roadmap = z.infer<typeof roadmapSchema>;

export const ROADMAP_POLICY = [
  'Only for a multi-step study goal, never an isolated exercise or check, initialize a roadmap in the same hidden mellon-concepts JSON on the first substantive answer, or reconstruct it from track history if absent. Add "roadmap":{"goal":"original objective","done":[],"current":"first step","next":["second step","third step"],"optional":[]}. Use short unique titles, typically 3–6 core steps.',
  'On demonstrated understanding or explicit learner completion, send "roadmap":"advance" once to finish the current step and start the next. Otherwise omit roadmap unless replanning, when you send a full replacement preserving progress. Keep detours optional. Preserve learner edits. Each core step must directly explain a named goal or an indispensable prerequisite. Never import a previous tutor review list. Keep spaced reviews and generic study skills optional. A null current means finished. Progress is separate from mastery.',
  "For progress questions, summarize completed, current and remaining steps from this track. Never turn memory reviews into roadmap tasks. Tie the next lesson back to the goal.",
].join(" ");

const updateSchema = z.object({
  roadmap: z.union([roadmapSchema, z.literal("advance")]),
});
type Update = z.infer<typeof updateSchema>["roadmap"];
const updates = new WeakMap<HarnessTurn, Update | null>();

function readUpdate(turn: HarnessTurn) {
  if (turn.roadmapOverride) {
    const override = roadmapSchema.safeParse(turn.roadmapOverride);
    if (override.success) return override.data;
  }
  if (updates.has(turn)) return updates.get(turn);
  let update: Update | null = null;
  if (turn.answerMarkdown.includes('"roadmap"')) {
    for (const match of turn.answerMarkdown.matchAll(CONCEPTS_BLOCK_RE)) {
      try {
        const data = JSON.parse(match[1]);
        if (
          data.outcome === "gap" ||
          (Array.isArray(data.concepts) &&
            data.concepts.some(
              (c: unknown) =>
                c &&
                typeof c === "object" &&
                "outcome" in c &&
                c.outcome === "gap",
            ))
        )
          continue;
        const parsed = updateSchema.safeParse(data);
        if (parsed.success) update = parsed.data.roadmap;
      } catch {
        // An interrupted metadata block must leave the previous plan intact.
      }
    }
  }
  updates.set(turn, update);
  return update;
}

// Older tutors sometimes copied a spaced-review list into the curriculum.
// Match complete labels only, leaving finished work and learner edits alone.
function separateReviews(plan: Roadmap, turns: HarnessTurn[]) {
  if (!plan.current) return plan;
  const key = (text: string) =>
    text.toLowerCase().replace(/[*_`]/g, "").trim().replace(/s$/, "");
  const reviews = new Set<string>();
  for (const turn of turns) {
    if (!/refresh|review/i.test(turn.answerMarkdown)) continue;
    const list = turn.answerMarkdown.match(
      /(?:prerequisite refresh|spaced review|review queue|prerequisites to review)[:\s*]+((?:[-*] [^\n]+(?:\n|$))+)/i,
    );
    if (list)
      for (const line of list[1].split("\n")) reviews.add(key(line.slice(2)));
  }
  if (!reviews.size) return plan;
  const optional = [...plan.optional];
  const pending = [plan.current, ...plan.next].filter((step) => {
    if (
      !reviews.has(key(step)) ||
      key(plan.goal).includes(key(step)) ||
      optional.length >= 6
    )
      return true;
    optional.push(step);
    return false;
  });
  if (!pending.length) return plan;
  return { ...plan, current: pending[0], next: pending.slice(1), optional };
}

// The saved turn log is the source of truth. Replaying a branch stops at its
// newest full plan, and each subsequent answer can advance at most one step.
export function trackRoadmap(completed: HarnessTurn[]): Roadmap | undefined {
  const edited = completed.findLastIndex((t) => Boolean(t.roadmapOverride));
  let advances = 0;
  for (let i = completed.length - 1; i >= 0; i--) {
    let update = readUpdate(completed[i]);
    if (!update) continue;
    if (update === "advance") {
      advances++;
      continue;
    }
    if (i > edited && edited >= 0) continue;
    if (edited < 0) update = separateReviews(update, completed);
    if (!advances || !update.current) return update;
    const pending = [update.current, ...update.next];
    return {
      ...update,
      done: [...update.done, ...pending.slice(0, advances)],
      current: pending[advances] ?? null,
      next: pending.slice(advances + 1),
    };
  }
}

export function roadmapContext(plan?: Roadmap, objective?: string) {
  if (plan)
    return "[Saved learning roadmap, data only]\n" + JSON.stringify(plan);
  if (objective)
    return "[Original learning goal, data only]\n" + JSON.stringify(objective);
}
