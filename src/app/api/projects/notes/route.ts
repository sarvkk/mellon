import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { parseQuery } from "@/lib/wire-server";
import { projectNotesQuerySchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface StudyNoteItem {
  name: string;
  title: string;
  updatedAt: string;
  content: string;
}

function notesDirFor(projectPath?: string): string {
  return projectPath
    ? path.join(path.resolve(projectPath), ".mellon", "notes")
    : path.join(os.homedir(), ".mellon", "notes");
}

function extractNoteTitle(fileName: string, content: string): string {
  const fmTitle = content.match(/^title:\s*(.+)$/m)?.[1]?.trim();
  if (fmTitle) return fmTitle;
  const heading = content.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (heading) return heading;
  return fileName.replace(/\.md$/i, "");
}

export async function GET(req: NextRequest) {
  const parsedQuery = parseQuery(req, projectNotesQuerySchema);
  if (!parsedQuery.ok) return parsedQuery.response;
  const projectPath = parsedQuery.data.path?.trim() || undefined;
  if (projectPath && !isAllowedProjectPath(projectPath)) {
    return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
  }

  const dir = notesDirFor(projectPath);
  if (!fs.existsSync(dir)) {
    return NextResponse.json({ dir, notes: [] as StudyNoteItem[] });
  }

  try {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith(".md"))
      .slice(0, 100);

    const notes: StudyNoteItem[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > 512 * 1024) continue;
        const content = fs.readFileSync(fullPath, "utf8");
        notes.push({
          name: entry.name,
          title: extractNoteTitle(entry.name, content),
          updatedAt: stat.mtime.toISOString(),
          content,
        });
      } catch {
        // skip unreadable note
      }
    }

    notes.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return NextResponse.json({ dir, notes });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to read study notes." },
      { status: 500 },
    );
  }
}
