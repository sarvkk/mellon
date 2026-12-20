import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProjectFileEntry } from "@/lib/projects";

function expandHome(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/")) return path.join(os.homedir(), trimmed.slice(2));
  return trimmed;
}

export interface InspectedProject {
  name: string;
  path: string;
  files: ProjectFileEntry[];
  skillNames: string[];
}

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

/** Resolves and inspects a local directory for AGENTS.md, CLAUDE.md, SKILLS.md, README.md, and SKILL.md files. */
export function inspectProjectDirectory(rawPath: string): InspectedProject {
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
      const entries = fs.readdirSync(absDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const skillFile = path.join(absDir, entry.name, "SKILL.md");
          if (fs.existsSync(skillFile)) {
            const rel = path.join(relDir, entry.name, "SKILL.md").replace(/\\/g, "/");
            if (seen.has(rel)) continue;
            seen.add(rel);
            const s = fs.statSync(skillFile);
            files.push({ relativePath: rel, kind: "skill", sizeBytes: s.size });
            if (!skillNames.includes(entry.name)) skillNames.push(entry.name);
          }
        } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
          const rel = path.join(relDir, entry.name).replace(/\\/g, "/");
          if (seen.has(rel)) continue;
          seen.add(rel);
          const s = fs.statSync(path.join(absDir, entry.name));
          files.push({ relativePath: rel, kind: "skill", sizeBytes: s.size });
          const base = entry.name.replace(/\.md$/i, "");
          if (!skillNames.includes(base)) skillNames.push(base);
        }
      }
    } catch {
      // ignore unreadable directory
    }
  }

  return {
    name: path.basename(resolved) || resolved,
    path: resolved,
    files,
    skillNames,
  };
}

/** Reads project instruction and skill files into a compact text block suitable for HTTP provider system prompts. */
export function buildProjectContextPrompt(rawPath: string, maxTotalChars = 24_000): string {
  try {
    const inspected = inspectProjectDirectory(rawPath);
    if (inspected.files.length === 0) return "";

    const ordered = [
      ...inspected.files.filter((f) => f.kind === "instructions"),
      ...inspected.files.filter((f) => f.kind === "skill"),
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

    if (parts.length === 0) return "";
    return `\n\nActive project: ${inspected.name} (${inspected.path})\nFollow the project instructions and relevant skills below:\n\n${parts.join("\n\n")}`;
  } catch {
    return "";
  }
}
