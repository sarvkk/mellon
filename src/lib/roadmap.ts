import type { HarnessTurn } from "./acp/protocol";
import { CONCEPTS_BLOCK_RE } from "./answer-markdown";

export interface Roadmap {
  goal: string;
  done: string[];
  current: string | null;
  next: string[];
  optional: string[];
}

function parseTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= 96 && /^[^\r\n]+$/.test(trimmed)
    ? trimmed
    : null;
}

function parseTitleList(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const out: string[] = [];
  for (const item of value) {
    const parsed = parseTitle(item);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

export function parseRoadmap(input: unknown): Roadmap | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  if (typeof o.goal !== "string") return null;
  const goal = o.goal.trim();
  if (goal.length < 1 || goal.length > 240) return null;
  const done = parseTitleList(o.done, 16);
  const current = o.current === null ? null : parseTitle(o.current);
  const next = parseTitleList(o.next, 15);
  const optional = o.optional === undefined ? [] : parseTitleList(o.optional, 6);
  if (!done || (o.current !== null && !current) || !next || !optional) return null;
  if (!current && (!done.length || next.length)) return null;
  const core = [...done, ...(current ? [current] : []), ...next];
  const all = [...core, ...optional];
  if (core.length > 16 || new Set(all.map((s) => s.toLowerCase())).size !== all.length) {
    return null;
  }
  return { goal, done, current, next, optional };
}

export const roadmapSchema = {
  safeParse(input: unknown): { success: true; data: Roadmap } | { success: false } {
    const data = parseRoadmap(input);
    return data ? { success: true, data } : { success: false };
  },
  parse(input: unknown): Roadmap {
    const data = parseRoadmap(input);
    if (!data) throw new Error("Invalid roadmap");
    return data;
  },
};

export const ROADMAP_POLICY = [
  'Only for a multi-step study goal, never an isolated exercise or check, initialize a roadmap in the same hidden mellon-concepts JSON on the first substantive answer, or reconstruct it from track history if absent. Add "roadmap":{"goal":"original objective","done":[],"current":"first step","next":["second step","third step"],"optional":[]}. Use short unique titles, typically 3–6 core steps.',
  'On demonstrated understanding or explicit learner completion, send "roadmap":"advance" once to finish the current step and start the next. Otherwise omit roadmap unless replanning, when you send a full replacement preserving progress. Keep detours optional. Preserve learner edits. Each core step must directly explain a named goal or an indispensable prerequisite. Never import a previous tutor review list. Keep spaced reviews and generic study skills optional. A null current means finished. Progress is separate from mastery.',
  "For progress questions, summarize completed, current and remaining steps from this track. Never turn memory reviews into roadmap tasks. Tie the next lesson back to the goal. When reporting evidence of understanding, cite only what the learner actually wrote in their own turns and explicitly distinguish explanations you (the tutor) supplied from concepts the learner demonstrated—never credit the learner for an explanation they asked you for or that you supplied.",
].join(" ");

type Update = Roadmap | "advance";
const updates = new WeakMap<HarnessTurn, Update | null>();

function readUpdate(turn: HarnessTurn) {
  if (turn.roadmapOverride) {
    const override = parseRoadmap(turn.roadmapOverride);
    if (override) return override;
  }
  if (updates.has(turn)) return updates.get(turn);
  let update: Update | null = null;
  if (turn.answerMarkdown.includes('"roadmap"')) {
    for (const match of turn.answerMarkdown.matchAll(CONCEPTS_BLOCK_RE)) {
      try {
        const data = JSON.parse(match[1]);
        if (!data || typeof data !== "object" || Array.isArray(data)) continue;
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
        const candidate =
          data.roadmap === "advance" ? "advance" : parseRoadmap(data.roadmap);
        if (candidate) update = candidate;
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
