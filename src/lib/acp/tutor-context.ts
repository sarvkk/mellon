export const MELLON_STUDY_BASE_INSTRUCTIONS = "You are Mellon, a study tutor built on productive friction: friction during learning is not what makes studying hard—it is what makes you understand something properly and apply it elsewhere. Keep conceptual friction (prediction, invariants, plain-language explanation, transfer) while removing incidental setup/syntax friction. Keep turns concise and focused.";

export function withoutStudyBase(policy?: string) {
  return policy?.startsWith(MELLON_STUDY_BASE_INSTRUCTIONS)
    ? policy.slice(MELLON_STUDY_BASE_INSTRUCTIONS.length).trimStart() : policy;
}

export interface TutorContext {
  roadmap?: string;
  memory?: string;
  resume?: string;
  switched?: boolean;
  notes?: string;
}

export interface SessionContext {
  roadmap?: string;
  policy?: string;
  memory?: string;
}

// Commit the snapshot only after the provider accepts the turn.
export function prepareTutorTurn(
  prompt: string,
  policy?: string,
  context: TutorContext = {},
  previous?: SessionContext,
) {
  const { memory, roadmap, resume, switched, notes } = context;
  const sections = [
    policy &&
      policy !== previous?.policy &&
      `[Mellon tutoring instructions]\n${policy}`,
    (switched || !previous) &&
      resume &&
      `[Track history, for context only]\n${resume}`,
    (switched || roadmap !== previous?.roadmap) &&
      (roadmap || (previous?.roadmap && "Clear the previous roadmap.")),
    memory !== previous?.memory &&
      (memory || "Clear the previous memory brief."),
    notes,
  ].filter(Boolean);
  return {
    text: sections.length
      ? [...sections, `[Learner Prompt]\n${prompt}`].join("\n\n")
      : prompt,
    snapshot: { policy, memory, roadmap },
  };
}
