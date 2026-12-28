import { z } from "zod";
import type { ConceptEvidence, KnowledgeGraphData } from "./knowledge-graph";

export const DAY = 86_400_000;
export const counterKey = "mellon-learning-counts:v1";
const count = z.number().int().nonnegative().safe().default(0);
const totals = z.object({
  attempts: count, returns: count, reviews: count, recoveries: count, delayed: count,
});
const days = z.array(totals.extend({ day: z.number().int() })).max(7);
type Counts = z.infer<typeof totals>;
type Daily = z.infer<typeof days>;

export function readCounts(now = Date.now()): Daily {
  try {
    const today = Math.floor(now / DAY);
    return days.parse(JSON.parse(localStorage.getItem(counterKey) ?? "[]"))
      .filter(row => row.day > today - 7 && row.day <= today);
  } catch { return []; }
}

// Never persist identifiers, source material or a log of individual events.
export function recordLearning(events: (keyof Counts)[], now = Date.now()) {
  if (!events.length) return;
  try {
    const rows = readCounts(now);
    const day = Math.floor(now / DAY);
    const row = rows.find(r => r.day === day) ?? { day, ...totals.parse({}) };
    for (const key of events) row[key]++;
    localStorage.setItem(counterKey, JSON.stringify([...rows.filter(r => r.day !== day), row]));
  } catch { /* Storage may be disabled. Learning should still work. */ }
}

export function sumCounts(rows: Daily) {
  return rows.reduce((sum, row) => ({
    attempts: sum.attempts + row.attempts, returns: sum.returns + row.returns,
    reviews: sum.reviews + row.reviews, recoveries: sum.recoveries + row.recoveries,
    delayed: sum.delayed + row.delayed,
  }), totals.parse({}));
}

function demonstrated(e: ConceptEvidence) {
  return Boolean(e.outcome) && !e.turnId.startsWith("review-");
}

export function feedbackEvents(graph: KnowledgeGraphData, turnId: string, before?: KnowledgeGraphData) {
  const events: (keyof Counts)[] = [];
  const seen = new Map(before?.nodes.map(node => [node.id, node.evidence]));
  for (const node of graph.nodes) {
    const history = node.evidence.filter(demonstrated);
    const current = history.at(-1);
    if (!current || current.turnId !== turnId) continue;
    if (seen.get(node.id)?.some(e => e.turnId === turnId && e.trackId === current.trackId)) continue;
    const previous = history.at(-2);
    if (!previous) events.push("attempts");
    if (current.outcome === "gap") continue;
    if (previous?.outcome === "gap") events.push("recoveries");
    if (current.outcome === "transferred" && history.some(e =>
      e.outcome !== "gap" && Date.parse(current.timestamp) - Date.parse(e.timestamp) >= 7 * DAY
    )) events.push("delayed");
  }
  return events;
}

export function weeklyEvidence(graph: KnowledgeGraphData, now = Date.now()) {
  const start = (Math.floor(now / DAY) - 6) * DAY;
  const results = graph.nodes.map(node => {
    const attempts = node.evidence.filter(e => demonstrated(e) && Date.parse(e.timestamp) >= start && Date.parse(e.timestamp) <= now);
    const gaps = attempts.filter(e => e.outcome === "gap");
    return { node, gaps, transfer: attempts.findLast(e => e.outcome === "transferred") };
  });
  return {
    transfers: results.filter(r => r.transfer),
    recurring: results.filter(r => r.gaps.length >= 2 && r.node.evidence.filter(demonstrated).at(-1)?.outcome === "gap"),
    known: graph.nodes.filter(n => n.evidence.some(e => demonstrated(e) && e.outcome !== "gap")),
  };
}

export function applicationPrompt(label: string) {
  return `/quiz Give me a new application of the concept ${JSON.stringify(label)} in a setting unlike my earlier examples. Choose a concrete situation from transport, ecology or cooking. Change a constraint so rote recall will fail. Ask for one prediction and its justification, without naming the principle or giving hints. Wait for my answer. Only record transferred evidence if I correctly adapt the principle and explain why it applies.`;
}

export function promotions(before: KnowledgeGraphData, after: KnowledgeGraphData, turnId: string) {
  const prior = new Map(before.nodes.map(node => [node.id, node.mastery]));
  return after.nodes.flatMap(node => {
    const latest = node.evidence.at(-1);
    const from = prior.get(node.id);
    if (!from || node.manualOverride || latest?.turnId !== turnId || latest.mode !== "quiz" ||
        !latest.note?.trim() || !["recalled", "transferred"].includes(latest.outcome ?? "") ||
        node.mastery === from || (node.mastery !== "practiced" && node.mastery !== "mastered")) return [];
    const due = node.fsrs && new Date(node.fsrs.dueAt);
    return [{
      id: node.id, label: node.label, from, to: node.mastery,
      review: due && Number.isFinite(due.getTime()) ? due.toLocaleString() : undefined,
    }];
  });
}
