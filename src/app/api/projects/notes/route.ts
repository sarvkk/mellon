import { extractNoteTitle, type StudyNoteItem } from "@/lib/projects";
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { getLocalDatabase } from "@/lib/local-db";
import { notesDirFor } from "@/lib/notes";
import { studyCwd } from "@/lib/acp/study-lane";
import { ftsDeleteNote } from "@/lib/search-fts";
import { parseQuery, serverError } from "@/lib/wire-server";
import { projectNotesDeleteQuerySchema, projectNotesQuerySchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * When no project is selected, agents running in the isolated study-cwd lane
 * sometimes write relative `.mellon/notes/*.md` files inside `~/.mellon/study-cwd`.
 * Adopt those files into the personal `~/.mellon/notes` library so Study Notes
 * always displays them.
 */
function adoptStudyLaneNotes(personalDir: string): void {
  const strayDir = path.join(studyCwd(), ".mellon", "notes");
  if (!fs.existsSync(strayDir)) return;
  try {
    const entries = fs
      .readdirSync(strayDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith(".md"))
      .slice(0, 50);
    if (entries.length === 0) return;
    fs.mkdirSync(personalDir, { recursive: true, mode: 0o700 });
    for (const entry of entries) {
      const src = path.join(strayDir, entry.name);
      try {
        const srcStat = fs.lstatSync(src);
        if (!srcStat.isFile() || srcStat.isSymbolicLink() || srcStat.size > 512 * 1024) continue;
        const content = fs.readFileSync(src);
        const ext = path.extname(entry.name);
        const stem = entry.name.slice(0, entry.name.length - ext.length);
        let written = false;
        for (let attempt = 0; attempt < 20; attempt++) {
          const candidateName = attempt === 0 ? entry.name : `${stem}-study-${attempt + 1}${ext}`;
          const dst = path.join(personalDir, candidateName);
          try {
            // wx = O_CREAT | O_EXCL: never overwrites existing files and never follows symlinks.
            fs.writeFileSync(dst, content, { flag: "wx", mode: 0o600 });
            written = true;
            break;
          } catch (err) {
            if ((err as NodeJS.ErrnoException)?.code === "EEXIST") continue;
            throw err;
          }
        }
        if (written) {
          fs.unlinkSync(src);
        }
      } catch {
        // ignore individual file errors
      }
    }
  } catch {
    // ignore scan errors
  }
}

export async function GET(req: NextRequest) {
  const parsedQuery = parseQuery(req, projectNotesQuerySchema);
  if (!parsedQuery.ok) return parsedQuery.response;
  const projectPath = parsedQuery.data.path?.trim() || undefined;
  if (projectPath && !isAllowedProjectPath(projectPath)) {
    return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
  }

  const dir = notesDirFor(projectPath);
  if (!projectPath) {
    adoptStudyLaneNotes(dir);
  }
  if (!fs.existsSync(dir)) {
    return NextResponse.json({ dir, notes: [] });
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
    return serverError(err, "Failed to read study notes.");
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
    } catch {
      // Search index cleanup is best-effort.
    }

    return NextResponse.json({ ok: true, name });
  } catch (err) {
    return serverError(err, "Failed to delete study note.");
  }
}
