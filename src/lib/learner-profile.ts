import type { LearningMode } from "@/lib/acp/protocol";

export type LearnerLevel = "beginner" | "practitioner" | "research";
export type FrictionLevel = "gentle" | "balanced" | "strict";
export type ResponseStyle = "concise" | "thorough";

export interface LearnerProfile {
  name: string;
  focusTopics: string[];
  level: LearnerLevel;
  analogyDomain: string;
  frictionLevel: FrictionLevel;
  defaultMode: LearningMode;
  responseStyle: ResponseStyle;
  customInstructions: string;
  /** When non-empty, overrides the auto-compiled prompt. */
  customSystemPrompt?: string;
  onboardingCompleted: boolean;
  updatedAt: string;
}

export const LEARNER_PROFILE_STORAGE_KEY = "mellon-learner-profile:v1";

export const FOCUS_TOPIC_PRESETS = [
  "Systems & Distributed",
  "AI / ML & Math",
  "TypeScript & Web",
  "Algorithms & CS",
  "Research Papers",
  "Databases & Storage",
  "Compilers & Languages",
  "Interview Prep",
] as const;

export const DEFAULT_LEARNER_PROFILE: LearnerProfile = {
  name: "",
  focusTopics: [],
  level: "practitioner",
  analogyDomain: "code and real-world systems",
  frictionLevel: "balanced",
  defaultMode: "explain",
  responseStyle: "concise",
  customInstructions: "",
  customSystemPrompt: "",
  onboardingCompleted: false,
  updatedAt: "",
};

export function compileLearnerSystemPrompt(profile: LearnerProfile): string {
  if (profile.customSystemPrompt && profile.customSystemPrompt.trim().length > 0) {
    return profile.customSystemPrompt.trim();
  }

  const lines: string[] = [];
  if (profile.name.trim()) {
    lines.push(`Learner: ${profile.name.trim()}.`);
  }

  const levelDesc: Record<LearnerLevel, string> = {
    beginner:
      "Learner background: Beginner — define jargon before using it, build intuition from concrete examples, and avoid skipping foundational steps.",
    practitioner:
      "Learner background: Practitioner — assume working coding fluency; focus on underlying invariants, failure modes, and practical tradeoffs.",
    research:
      "Learner background: Deep / Research — engage at spec, paper, and systems depth; probe formal assumptions, edge cases, and design tradeoffs.",
  };
  lines.push(levelDesc[profile.level] ?? levelDesc.practitioner);

  if (profile.focusTopics.length > 0) {
    lines.push(`Current learning priorities: ${profile.focusTopics.join(", ")}.`);
  }

  if (profile.analogyDomain.trim()) {
    lines.push(`Preferred analogies and examples: ${profile.analogyDomain.trim()}.`);
  }

  const frictionDesc: Record<FrictionLevel, string> = {
    gentle:
      "Productive friction: Gentle — ask one brief check-in question, and offer clear hints promptly if the learner hesitates.",
    balanced:
      "Productive friction: Balanced — ask 1–2 falsifiable questions or predictions before revealing full solutions, escalating through hints when stuck.",
    strict:
      "Productive friction: Strict — never hand over the full solution upfront; require the learner to predict, explain, or attempt a step first unless they explicitly ask for a reveal.",
  };
  lines.push(frictionDesc[profile.frictionLevel] ?? frictionDesc.balanced);

  lines.push(
    profile.responseStyle === "thorough"
      ? "Response style: Thorough — include worked examples, edge cases, and crisp structure while staying focused."
      : "Response style: Concise — keep each turn tight, direct, and high-signal without filler.",
  );

  if (profile.customInstructions.trim()) {
    lines.push(`Additional learner instructions: ${profile.customInstructions.trim()}`);
  }

  return lines.join("\n");
}

export function loadLearnerProfile(): LearnerProfile {
  if (typeof window === "undefined") return DEFAULT_LEARNER_PROFILE;
  try {
    const raw = window.localStorage.getItem(LEARNER_PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_LEARNER_PROFILE;
    const parsed = JSON.parse(raw) as Partial<LearnerProfile>;
    return {
      ...DEFAULT_LEARNER_PROFILE,
      ...parsed,
      focusTopics: Array.isArray(parsed.focusTopics)
        ? parsed.focusTopics.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        : [],
    };
  } catch {
    return DEFAULT_LEARNER_PROFILE;
  }
}

export function saveLearnerProfile(profile: LearnerProfile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LEARNER_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}
