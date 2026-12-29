import type { HarnessTurn } from "./acp/protocol";
import { studyHistory } from "./agent-handoff";
import { visibleAnswerMarkdown } from "./answer-markdown";
import {
  extractConceptsFromAnswer,
  ensureNodeFsrs,
  slugifyConceptId,
  type KnowledgeGraphData,
} from "./knowledge-graph";
import { assessConcept } from "./tutor-assessment";

// Repair existing evidence in place by identity. Never create nodes, restore deleted
// work, or award historical mastery based on a model's retrospective assertion.
export function recoverAssessments(
  graph: KnowledgeGraphData,
  tracks: Record<string, HarnessTurn[]>,
) {
  const pending = new Map<
    string,
    { turn: HarnessTurn; previousAnswer?: string }
  >();
  for (const [trackId, turns] of Object.entries(tracks)) {
    let previous: HarnessTurn | undefined;
    for (const turn of studyHistory(turns)) {
      if (turn.answerMarkdown.includes('"outcome"'))
        pending.set(JSON.stringify([trackId, turn.id]), {
          turn,
          previousAnswer:
            previous && visibleAnswerMarkdown(previous.answerMarkdown),
        });
      previous = turn;
    }
  }
  let changed = false;
  const nodes = graph.nodes.map((node) => {
    let repaired = false;
    let mastery = node.mastery;
    const evidence = node.evidence.map((ev, index) => {
      if (ev.outcome) return ev;
      const match = pending.get(JSON.stringify([ev.trackId, ev.turnId]));
      if (!match) return ev;
      const { turn, previousAnswer } = match;
      const claim = extractConceptsFromAnswer(
        turn.answerMarkdown,
      ).extracted?.concepts.find(
        (c) =>
          (c.inherited || !previousAnswer) &&
          slugifyConceptId(c.label) === slugifyConceptId(node.label),
      );
      if (!claim || !claim.evidence || claim.evidence === ev.note) return ev;
      const grade = assessConcept(claim, {
        mode: ev.mode,
        attempt: turn.prompt,
        previousAnswer,
      });
      if (!grade.note) return ev;
      repaired = changed = true;
      if (
        !node.manualOverride &&
        !node.evidence.slice(index + 1).some((e) => e.outcome)
      ) {
        if (grade.outcome === "gap") mastery = "gap";
        else if (
          mastery === "introduced" ||
          (mastery === "gap" && grade.outcome)
        )
          mastery = "practiced";
      }
      return { ...ev, note: grade.note, outcome: grade.outcome };
    });
    if (!repaired) return node;
    const next = { ...node, evidence, mastery };
    if (evidence.some((ev, i) => ev.outcome && !node.evidence[i].outcome))
      next.fsrs = ensureNodeFsrs({ ...next, fsrs: undefined });
    return next;
  });
  return changed ? { ...graph, nodes } : graph;
}
