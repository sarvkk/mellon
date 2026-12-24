import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { parseJsonText } from "@/lib/wire-server";
import { projectBrowseRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function expandHome(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/")) return path.join(os.homedir(), trimmed.slice(2));
  return trimmed;
}

const MARKER_FILES = ["AGENTS.md", "CLAUDE.md", "SKILLS.md", ".agents/skills", ".git"];

export async function POST(req: NextRequest) {
  try {
    const rawText = await req.text().catch(() => "");
    const parsed = parseJsonText(rawText.trim() ? rawText : "{}", projectBrowseRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const showHidden = Boolean(body.showHidden);
    const resolved = path.resolve(expandHome(typeof body.path === "string" ? body.path : "~"));

    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      return NextResponse.json(
        { error: `Directory not found: ${resolved}` },
        { status: 400 },
      );
    }

    const parent = path.dirname(resolved);
    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    const directories = entries
      .filter((entry) => {
        if (!entry.isDirectory()) return false;
        if (!showHidden && entry.name.startsWith(".")) return false;
        return true;
      })
      .map((entry) => {
        const fullPath = path.join(resolved, entry.name);
        let hasAgentsOrGit = false;
        let hasSkills = false;
        try {
          hasAgentsOrGit = MARKER_FILES.some((m) => fs.existsSync(path.join(fullPath, m)));
          hasSkills =
            fs.existsSync(path.join(fullPath, ".agents", "skills")) ||
            fs.existsSync(path.join(fullPath, "SKILLS.md")) ||
            fs.existsSync(path.join(fullPath, "skills.md"));
        } catch {
          // ignore unreadable metadata
        }
        return {
          name: entry.name,
          path: fullPath,
          hasAgentsOrGit,
          hasSkills,
        };
      })
      .sort((a, b) => {
        // Float project-like folders (with AGENTS.md/.git) first, then alphabetical.
        if (a.hasAgentsOrGit !== b.hasAgentsOrGit) return a.hasAgentsOrGit ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

    return NextResponse.json({
      currentPath: resolved,
      homePath: os.homedir(),
      parentPath: parent !== resolved ? parent : null,
      directories,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to browse directory" },
      { status: 400 },
    );
  }
}
