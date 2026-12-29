import { z } from "zod";
import { REVIEW_BATCH_SIZE, type TriagePlan } from "./knowledge-graph";

const progressSchema = z.object({
  remaining: z.array(z.string()).max(REVIEW_BATCH_SIZE),
  size: z.number().int().min(1).max(REVIEW_BATCH_SIZE),
  attempt: z.string(),
  mode: z.enum(["code", "prose"]).optional(),
  confidence: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  revealed: z.boolean(),
});

export type ReviewProgress = z.infer<typeof progressSchema>;
export const blankAttempt = { attempt: "", mode: undefined, confidence: 3 as const, revealed: false };

export function resumeBatch(plan: TriagePlan, saved: unknown): ReviewProgress {
  const previous = progressSchema.safeParse(saved).data;
  const ids = plan.targets.map(t => t.conceptId);
  const remaining = previous?.remaining.filter(id => ids.includes(id));
  if (previous && remaining?.length) {
    // A grade in another window can retire a target while the drill is closed.
    return { ...previous, remaining, ...(remaining[0] === previous.remaining[0] ? {} : blankAttempt) };
  }
  return { remaining: ids, size: ids.length, ...blankAttempt };
}

export function afterGrade(plan: TriagePlan, batch: ReviewProgress): ReviewProgress {
  const remaining = batch.remaining.slice(1).filter(id => plan.targets.some(t => t.conceptId === id));
  return { ...batch, remaining, ...blankAttempt };
}
