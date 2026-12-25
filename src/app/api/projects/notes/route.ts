import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { getLocalDatabase } from "@/lib/local-db";
import { notesDirFor } from "@/lib/notes";
import { ftsDeleteNote } from "@/lib/search-fts";
import { parseQuery } from "@/lib/wire-server";
import { projectNotesDeleteQuerySchema, projectNotesQuerySchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface StudyNoteItem {
  name: string;
  title: string;
  updatedAt: string;
  content: string;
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

function isSafeNoteFilename(name: string): boolean {
  if (!name || name.includes("\0") || name.includes("/") || name.includes("\\")) return false;
  if (name === "." || name === ".." || name.includes("..")) return false;
  if (path.basename(name) !== name) return false;
  return /\.md$/i.test(name);
}

export async function DELETE(req: NextRequest) {
  const parsedQuery = parseQuery(req, projectNotesDeleteQuerySchema);
  if (!parsedQuery.ok) return parsedQuery.response;

  const projectPath = parsedQuery.data.path?.trim() || undefined;
  const name = parsedQuery.data.name;

  if (projectPath && !isAllowedProjectPath(projectPath)) {
    return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
  }
  if (!isSafeNoteFilename(name)) {
    return NextResponse.json({ error: "Invalid note filename." }, { status: 400 });
  }

  const dir = notesDirFor(projectPath);
  const targetPath = path.join(dir, name);
  const resolvedDir = path.resolve(dir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(`${resolvedDir}${path.sep}`)) {
    return NextResponse.json({ error: "Invalid note path." }, { status: 400 });
  }

  try {
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(resolvedTarget);
    } catch {
      return NextResponse.json({ error: "Note not found." }, { status: 404 });
    }
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return NextResponse.json({ error: "Target is not a regular note file." }, { status: 400 });
    }

    fs.unlinkSync(resolvedTarget);

    try {
      const db = await getLocalDatabase();
      ftsDeleteNote(db, resolvedTarget);
      db.persist();
    } catch {
      // Search index cleanup is best-effort.
    }

    return NextResponse.json({ ok: true, name });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete study note." },
      { status: 500 },
    );
  }
}
