import type { LearningMode } from "./acp/protocol";
import { visibleAnswerMarkdown } from "./answer-markdown";
import { extractConceptsFromAnswer } from "./knowledge-graph";

const RUBBER_STAMP_RE =
  /\bpassed every invariant\b.*\bfirst try\b|\bsurvived on the first try\b|\bdesign looks safe\b|\bblocks? reward exploitation\b/i;

const CONCRETE_CHALLENGE_RE =
  /\b(?:kill trace|broken invariant|failure trace|counterexample|stress[- ]test(?:ed)?|adversarial (?:test|trace|attack|probe))\b/i;

const CONCRETE_OUTCOME_RE =
  /\b(?:survived|failed|broke|breaks|violat(?:ed|es)|mitigat(?:ed|es)|patch(?:ed)?|tighten(?:ed)?|fixed|defend(?:ed)?)\b/i;

export function passedReaderCheckpoint(
  answer: string,
  anchor: string,
  options?: { mode?: LearningMode },
): boolean {
  const concepts = extractConceptsFromAnswer(answer).extracted?.concepts ?? [];
  if (concepts.some((c) => c.outcome === "gap" || c.mastery === "gap")) return false;
  const prefix = "[" + anchor + "]";
  const hasAnchorEvidence = concepts.some(
    (c) =>
      (c.outcome === "recalled" || c.outcome === "transferred") &&
      c.evidence?.startsWith(prefix) &&
      c.evidence.slice(prefix.length).trim().length > 0,
  );
  if (!hasAnchorEvidence) return false;

  if (options?.mode === "crucible") {
    const visible = visibleAnswerMarkdown(answer);
    // Reject rubber-stamped v0 survival declarations that never ran a concrete challenge + outcome.
    if (RUBBER_STAMP_RE.test(visible)) return false;
    if (!CONCRETE_CHALLENGE_RE.test(visible) || !CONCRETE_OUTCOME_RE.test(visible)) return false;
  }

  return true;
}
