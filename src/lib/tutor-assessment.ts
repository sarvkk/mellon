import type { LearningMode } from "./acp/protocol";
import type {
  ConceptNode,
  ConceptEvidence,
  ExtractedConceptsPayload,
  MasteryLevel,
} from "./knowledge-graph";
type ReviewOutcome = NonNullable<ConceptEvidence["outcome"]>;

export const MASTERY_RANK: Record<MasteryLevel, number> = {
  gap: 0,
  introduced: 1,
  practiced: 2,
  mastered: 3,
};

/**
 * Productive-friction mastery cap: reading an explanation (/explain, /plan)
 * caps automatic mastery at "introduced"; /feynman, /code, or /crucible can
 * reach "practiced"; "mastered" requires quiz evidence of transfer. Any mode
 * may flag a "gap".
 */
function capMasteryForMode(
  requested: MasteryLevel | undefined,
  mode: LearningMode,
  outcome?: ReviewOutcome,
): MasteryLevel {
  if (requested === "gap" || outcome === "gap") return "gap";
  const maxForMode: MasteryLevel =
    outcome === "transferred"
      ? "mastered"
      : outcome === "recalled" ||
          mode === "feynman" ||
          mode === "code" ||
          mode === "crucible"
        ? "practiced"
        : "introduced";

  const candidate = requested ?? maxForMode;
  return MASTERY_RANK[candidate] <= MASTERY_RANK[maxForMode]
    ? candidate
    : maxForMode;
}

export interface AssessmentContext {
  attempt?: string;
  previousAnswer?: string;
  mode: LearningMode;
}

// A fresh track can begin with an answer to an exercise from elsewhere.
// Require an explicit claim, not just a model-supplied grade on a request.
function firstTurnClaim(prompt: string) {
  const text = prompt
    .replace(/^\s*\/(?:quiz|explain|feynman|code)\s+/i, "")
    .trim();
  const match = text.match(
    /(?:^|[.!?]\s+|\n)(?:my (?:answer|prediction|solution|attempt)(?: is|:) |i (?:think|predict|believe) (?:that )?)([^\n]+)/i,
  );
  const quotedQuestion = text.match(/^you asked\b[^.!?\n]*[.?]\s+([^\n]+)/i);
  const claim = (match?.[1] ?? quotedQuestion?.[1])?.trim();
  if (
    !claim ||
    claim.includes("?") ||
    !/[\p{L}\p{N}]/u.test(claim) ||
    /^(?:i (?:need|want|don.t know)|please|can you|explain|help|wrong|incorrect|missing|unclear|idk)\b/i.test(
      claim,
    )
  )
    return;
  return claim;
}

export function assessConcept(
  c: ExtractedConceptsPayload["concepts"][number],
  meta: AssessmentContext,
  node?: ConceptNode,
): { mastery: MasteryLevel; outcome?: ReviewOutcome; note?: string } {
  // Explicit graph imports and non-chat activities retain their existing mode caps.
  if (meta.attempt === undefined) {
    const outcome = meta.mode === "quiz" && c.evidence ? c.outcome : undefined;
    return {
      mastery: capMasteryForMode(c.mastery, meta.mode, outcome),
      outcome,
      note: c.evidence,
    };
  }
  const normalize = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const attempt = normalize(
    meta.previousAnswer ? meta.attempt : (firstTurnClaim(meta.attempt) ?? ""),
  );
  if (
    !attempt ||
    !c.evidence ||
    meta.attempt.startsWith("[Mellon track handoff:")
  ) {
    return { mastery: "introduced" };
  }
  if (
    /^(?:ok|okay|continue|go ahead|next|let s go|what s left now|thanks)$/.test(
      attempt,
    )
  )
    return { mastery: "introduced" };
  if (c.outcome === "gap")
    return { mastery: "gap", outcome: "gap", note: c.evidence };
  if (!c.outcome && !c.assisted) return { mastery: "introduced" };
  const previous = " " + normalize(meta.previousAnswer ?? "") + " ";
  const echoed = previous.includes(" " + attempt + " ");
  if (/^(?:idk|i don t know|no idea)$/.test(attempt))
    return { mastery: "introduced" };
  if (c.assisted || echoed || /^(?:yes|no|[1-6])$/.test(attempt)) {
    return { mastery: "practiced", note: c.evidence };
  }
  const lastReview = node?.evidence.findLast((e) => e.outcome);
  // A transfer claim needs a new application grounded in the actual reply.
  const application = normalize(c.application ?? "");
  const transfer =
    Boolean(meta.previousAnswer) &&
    c.outcome === "transferred" &&
    lastReview &&
    lastReview.outcome !== "gap" &&
    lastReview.note !== c.evidence &&
    application.length > 0 &&
    (" " + attempt + " ").includes(" " + application + " ") &&
    !previous.includes(" " + application + " ");
  return transfer
    ? { mastery: "mastered", outcome: "transferred", note: c.evidence }
    : { mastery: "practiced", outcome: "recalled", note: c.evidence };
}
