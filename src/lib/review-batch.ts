import { REVIEW_BATCH_SIZE, type TriagePlan } from "./knowledge-graph";

export interface ReviewProgress {
  remaining: string[];
  size: number;
  attempt: string;
  mode?: "code" | "prose";
  confidence: 1 | 2 | 3 | 4;
  revealed: boolean;
  usedHint?: boolean;
}

function parseReviewProgress(value: unknown): ReviewProgress | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const o = value as Record<string, unknown>;
  if (!Array.isArray(o.remaining) || o.remaining.length > REVIEW_BATCH_SIZE || !o.remaining.every((id) => typeof id === "string")) return undefined;
  if (typeof o.size !== "number" || !Number.isSafeInteger(o.size) || o.size < 1 || o.size > REVIEW_BATCH_SIZE) return undefined;
  if (typeof o.attempt !== "string") return undefined;
  if (o.mode !== undefined && o.mode !== "code" && o.mode !== "prose") return undefined;
  if (o.confidence !== 1 && o.confidence !== 2 && o.confidence !== 3 && o.confidence !== 4) return undefined;
  if (typeof o.revealed !== "boolean") return undefined;
  if (o.usedHint !== undefined && typeof o.usedHint !== "boolean") return undefined;
  return {
    remaining: o.remaining,
    size: o.size,
    attempt: o.attempt,
    ...(Object.hasOwn(o, "mode") ? { mode: o.mode } : {}),
    confidence: o.confidence,
    revealed: o.revealed,
    ...(o.usedHint ? { usedHint: true } : {}),
  };
}

export const blankAttempt = {
  attempt: "",
  mode: undefined,
  confidence: 3 as const,
  revealed: false,
};

export function resumeBatch(plan: TriagePlan, saved: unknown): ReviewProgress {
  const previous = parseReviewProgress(saved);
  const ids = plan.targets.map(t => t.conceptId);
  const remaining = previous?.remaining.filter(id => ids.includes(id));
  if (previous && remaining?.length) {
    // A grade in another window can retire a target while the drill is closed.
    if (remaining[0] === previous.remaining[0]) {
      return { ...previous, remaining };
    }
    return { remaining, size: previous.size, ...blankAttempt };
  }
  return { remaining: ids, size: ids.length, ...blankAttempt };
}

export function afterGrade(plan: TriagePlan, batch: ReviewProgress): ReviewProgress {
  const remaining = batch.remaining.slice(1).filter(id => plan.targets.some(t => t.conceptId === id));
  return { remaining, size: batch.size, ...blankAttempt };
}
