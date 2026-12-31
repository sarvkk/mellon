import path from "node:path";
import { getMellonHome } from "@/lib/backup";

/** Where study notes live: `<project>/.mellon/notes` or `~/.mellon/notes`. */
export function notesDirFor(cwd?: string): string {
  return cwd
    ? path.join(path.resolve(cwd), ".mellon", "notes")
    : path.join(getMellonHome(), "notes");
}

/**
 * Prompt fragment telling agents where the Study notes drawer reads from.
 * ACP runtimes have their own file tools and only see Mellon's `save_note`
 * tool when MCP passthrough is configured, so state the directory explicitly.
 */
export function buildNotesSystemInstruction(cwd?: string): string {
  const dir = notesDirFor(cwd);
  return `Study notes: when asked to save study notes, a summary, flashcards, or a gap log, write Markdown directly into the absolute path ${dir} (or use the save_note tool when available). The Study notes drawer reads exclusively from ${dir}, so do not save notes to a relative path elsewhere. When referencing the saved note in your reply, link only its filename (e.g. [note-name.md](note-name.md)) so Mellon opens it in Study Notes.`;
}
