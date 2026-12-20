export interface ProjectFileEntry {
  /** Path relative to the project root, e.g. "AGENTS.md" or ".agents/skills/socratic-tutor/SKILL.md" */
  relativePath: string;
  kind: "instructions" | "skill" | "readme";
  sizeBytes: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  path: string;
  files: ProjectFileEntry[];
  skillNames: string[];
  addedAt: string;
}

export const PROJECTS_STORAGE_KEY = "mellon-projects:v1";
export const ACTIVE_PROJECT_STORAGE_KEY = "mellon-active-project:v1";
