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
  return `Study notes: when asked to save study notes, a summary, flashcards, or a gap log, write Markdown into ${notesDirFor(cwd)} (or use the save_note tool when it is available). The Study notes drawer only reads from that directory, so do not save notes elsewhere.`;
}
