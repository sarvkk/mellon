import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LearningMode } from "@/lib/acp/protocol";
import type { ProjectFileEntry } from "@/lib/projects";

function expandHome(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/")) return path.join(os.homedir(), trimmed.slice(2));
  return trimmed;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export interface InspectedProject {
  name: string;
  path: string;
  files: ProjectFileEntry[];
  skillNames: string[];
}

interface ProjectFileStat {
  relativePath: string;
  mtimeMs: number;
  sizeBytes: number;
}

interface ProjectContextCacheEntry {
  fingerprint: string;
  prompt: string;
}

const MAX_PROJECT_CONTEXT_CACHE_ENTRIES = 64;
const projectContextCache = new Map<string, ProjectContextCacheEntry>();

const ROOT_CANDIDATES: Array<{ name: string; kind: ProjectFileEntry["kind"] }> = [
  { name: "AGENTS.md", kind: "instructions" },
  { name: "CLAUDE.md", kind: "instructions" },
  { name: "SKILLS.md", kind: "skill" },
  { name: "skills.md", kind: "skill" },
  { name: "GEMINI.md", kind: "instructions" },
  { name: "README.md", kind: "readme" },
];

const SKILL_DIRS = [
  ".agents/skills",
  ".claude/skills",
  ".codex/skills",
  "skills",
];

const UI_AND_COPY_SKILLS = new Set([
  "react-ui-stack",
  "design-taste-frontend",
  "taste-copywriting",
]);

const MODE_PRIMARY_SKILL: Partial<Record<LearningMode, string>> = {
  explain: "socratic-tutor",
  quiz: "active-recall-drill",
  feynman: "feynman-teachback",
  plan: "first-principles-study",
  crucible: "crucible",
};

function skillKeyForFile(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, "/");
  const parts = normalized.split("/");
  const filename = parts[parts.length - 1] ?? normalized;
  if (filename.toUpperCase() === "SKILL.MD" && parts.length >= 2) {
    return parts[parts.length - 2].toLowerCase();
  }
  return filename.replace(/\.md$/i, "").toLowerCase();
}

function skillPriorityTier(file: ProjectFileEntry, learningMode?: LearningMode): number {
  if (learningMode === "code") return 0;
  const key = skillKeyForFile(file.relativePath);
  if (learningMode && MODE_PRIMARY_SKILL[learningMode] === key) return 0;
  if (UI_AND_COPY_SKILLS.has(key)) return 2;
  return 1;
}

function inspectProjectDirectoryWithStats(rawPath: string): {
  inspected: InspectedProject;
  stats: ProjectFileStat[];
} {
  const expanded = expandHome(rawPath);
  if (!expanded) {
    throw new Error("Enter a directory path.");
  }
  const resolved = path.resolve(expanded);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Directory not found: ${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${resolved}`);
  }

  const files: ProjectFileEntry[] = [];
  const stats: ProjectFileStat[] = [];
  const skillNames: string[] = [];
  const seen = new Set<string>();

  for (const candidate of ROOT_CANDIDATES) {
    const full = path.join(resolved, candidate.name);
    if (fs.existsSync(full)) {
      try {
        const s = fs.statSync(full);
        if (s.isFile()) {
          seen.add(candidate.name);
          files.push({ relativePath: candidate.name, kind: candidate.kind, sizeBytes: s.size });
          stats.push({ relativePath: candidate.name, mtimeMs: s.mtimeMs, sizeBytes: s.size });
        }
      } catch {
        // ignore unreadable file
      }
    }
  }

  for (const relDir of SKILL_DIRS) {
    const absDir = path.join(resolved, relDir);
    if (!fs.existsSync(absDir)) continue;
    try {
      const entries = fs
        .readdirSync(absDir, { withFileTypes: true })
        .sort((a, b) => compareAscii(a.name, b.name));
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const skillFile = path.join(absDir, entry.name, "SKILL.md");
          if (fs.existsSync(skillFile)) {
            const rel = path.join(relDir, entry.name, "SKILL.md").replace(/\\/g, "/");
            if (seen.has(rel)) continue;
            seen.add(rel);
            const s = fs.statSync(skillFile);
            files.push({ relativePath: rel, kind: "skill", sizeBytes: s.size });
            stats.push({ relativePath: rel, mtimeMs: s.mtimeMs, sizeBytes: s.size });
            if (!skillNames.includes(entry.name)) skillNames.push(entry.name);
          }
        } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
          const rel = path.join(relDir, entry.name).replace(/\\/g, "/");
          if (seen.has(rel)) continue;
          seen.add(rel);
          const s = fs.statSync(path.join(absDir, entry.name));
          files.push({ relativePath: rel, kind: "skill", sizeBytes: s.size });
          stats.push({ relativePath: rel, mtimeMs: s.mtimeMs, sizeBytes: s.size });
          const base = entry.name.replace(/\.md$/i, "");
          if (!skillNames.includes(base)) skillNames.push(base);
        }
      }
    } catch {
      // ignore unreadable directory
    }
  }

  return {
    inspected: {
      name: path.basename(resolved) || resolved,
      path: resolved,
      files,
      skillNames,
    },
    stats,
  };
}

/** Resolves and inspects a local directory for AGENTS.md, CLAUDE.md, SKILLS.md, README.md, and SKILL.md files. */
export function inspectProjectDirectory(rawPath: string): InspectedProject {
  return inspectProjectDirectoryWithStats(rawPath).inspected;
}

/** Reads project instruction and skill files into a compact text block suitable for HTTP provider system prompts. */
export function buildProjectContextPrompt(
  rawPath: string,
  learningMode?: LearningMode,
  maxTotalChars = 24_000,
): string {
  try {
    const { inspected, stats } = inspectProjectDirectoryWithStats(rawPath);
    const cacheKey = `${inspected.path}\0${learningMode ?? ""}\0${maxTotalChars}`;
    if (inspected.files.length === 0) {
      projectContextCache.delete(cacheKey);
      return "";
    }

    const fingerprint = stats
      .map((s) => `${s.relativePath}:${s.mtimeMs}:${s.sizeBytes}`)
      .join("\n");
    const cached = projectContextCache.get(cacheKey);
    if (cached && cached.fingerprint === fingerprint) {
      projectContextCache.delete(cacheKey);
      projectContextCache.set(cacheKey, cached);
      return cached.prompt;
    }

    const skills = inspected.files
      .filter((f) => f.kind === "skill")
      .sort((a, b) => skillPriorityTier(a, learningMode) - skillPriorityTier(b, learningMode));
    const ordered = [
      ...inspected.files.filter((f) => f.kind === "instructions"),
      ...skills,
      ...inspected.files.filter((f) => f.kind === "readme"),
    ];

    const parts: string[] = [];
    let total = 0;

    for (const file of ordered) {
      if (total >= maxTotalChars) break;
      const full = path.join(inspected.path, file.relativePath);
      try {
        const content = fs.readFileSync(full, "utf8").trim();
        if (!content) continue;
        const perFileCap = file.kind === "readme" ? 4_000 : 8_000;
        const remaining = maxTotalChars - total;
        const snippet = content.slice(0, Math.min(perFileCap, remaining));
        const section = `### Project file: ${file.relativePath}\n${snippet}`;
        parts.push(section);
        total += section.length;
      } catch {
        // skip unreadable file
      }
    }

    const prompt =
      parts.length === 0
        ? ""
        : `\n\nActive project: ${inspected.name} (${inspected.path})\nFollow the project instructions and relevant skills below:\n\n${parts.join("\n\n")}`;

    if (projectContextCache.size >= MAX_PROJECT_CONTEXT_CACHE_ENTRIES) {
      const oldestKey = projectContextCache.keys().next().value;
      if (oldestKey !== undefined) projectContextCache.delete(oldestKey);
    }
    projectContextCache.set(cacheKey, { fingerprint, prompt });
    return prompt;
  } catch {
    return "";
  }
}
