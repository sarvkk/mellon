import type { LearningMode } from "@/lib/acp/protocol";
import type { ProjectSummary } from "@/lib/projects";

export interface StudyStarter {
  title: string;
  prompt: string;
  mode: LearningMode;
  /** Why this starter is suggested (shown as quiet context in the empty state). */
  basis: "project" | "profile" | "default";
}

export function buildProjectStarters(
  project: ProjectSummary | null | undefined,
): StudyStarter[] {
  if (!project) return [];
  const files = project.files ?? [];
  const hasReadme = files.some(
    (f) => f.kind === "readme" || /(^|\/)readme(\.|\/|$)/i.test(f.relativePath),
  );
  const hasInstructions = files.some(
    (f) => f.kind === "instructions" || f.kind === "skill" || /AGENTS\.md|CLAUDE\.md/i.test(f.relativePath),
  );
  const skillHint =
    project.skillNames.length > 0
      ? ` Follow the project skills (${project.skillNames.slice(0, 2).join(", ")}) when relevant.`
      : hasInstructions
        ? " Respect the project's AGENTS.md / CLAUDE.md instructions."
        : "";

  return [
    {
      title: `Map ${project.name}'s architecture`,
      prompt: `/plan Map the architecture of ${project.name}. Start with the directory layout, entry points, and main data flow, then build a 4-step study roadmap with checkpoints.${skillHint}`,
      mode: "plan",
      basis: "project",
    },
    {
      title: "Quiz me on recent changes",
      prompt: `/quiz Quiz me on the most important recent changes in ${project.name}. Inspect git history and key files first, then ask prediction, near-transfer, and far-transfer questions.`,
      mode: "quiz",
      basis: "project",
    },
    {
      title: hasReadme
        ? "Feynman-check a concept from README"
        : `Feynman-check a core concept in ${project.name}`,
      prompt: hasReadme
        ? `/feynman Pick the core concept from README.md in ${project.name}, ask me to explain it in plain words, then probe jargon masking and causal gaps.`
        : `/feynman Pick the core concept in ${project.name}, ask me to explain it in plain words, then probe jargon masking and causal gaps.`,
      mode: "feynman",
      basis: "project",
    },
    {
      title: "Walk through the main entry point",
      prompt: `/code Walk me through the main entry point of ${project.name} with a minimal runnable snippet and one subtle invariant I should predict before you reveal the answer.`,
      mode: "code",
      basis: "project",
    },
  ];
}
