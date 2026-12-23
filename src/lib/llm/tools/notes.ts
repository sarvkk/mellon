import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeFileAtomicSync } from "@/lib/fs-atomic";
import type { HttpToolContext, HttpToolResult } from "./types";

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || `note-${Date.now()}`
  );
}

function notesDirFor(cwd?: string): string {
  return cwd
    ? path.join(path.resolve(cwd), ".mellon", "notes")
    : path.join(os.homedir(), ".mellon", "notes");
}

export async function handleNotesTool(
  ctx: HttpToolContext,
): Promise<HttpToolResult | null> {
  const { name, args, cwd } = ctx;

  if (name === "save_note") {
    const title = typeof args.title === "string" ? args.title.trim() : "";
    const content = typeof args.content === "string" ? args.content : "";
    if (!title || !content) {
      return { kind: "file", title: "Save study note", detail: title || "Missing fields", output: "Both title and content are required.", isError: true };
    }
    const baseDir = notesDirFor(cwd);
    try {
      fs.mkdirSync(baseDir, { recursive: true });
      const fileName = `${slugify(title)}.md`;
      const fullPath = path.join(baseDir, fileName);
      const doc = `---\ntitle: ${title}\nupdated: ${new Date().toISOString()}\n---\n\n# ${title}\n\n${content.trim()}\n`;
      writeFileAtomicSync(fullPath, doc, { backup: true });
      return {
        kind: "file",
        title: `Saved note: ${fileName}`,
        detail: fullPath,
        output: `Saved note to ${fullPath} (${doc.length} chars).`,
      };
    } catch (err) {
      return { kind: "file", title: "Save study note", detail: title, output: err instanceof Error ? err.message : "Failed to save note", isError: true };
    }
  }

  if (name === "list_notes") {
    const baseDir = notesDirFor(cwd);
    try {
      if (!fs.existsSync(baseDir)) {
        return { kind: "file", title: "List notes", detail: baseDir, output: "No notes saved yet." };
      }
      const files = fs
        .readdirSync(baseDir)
        .filter((f) => f.endsWith(".md"))
        .sort();
      return {
        kind: "file",
        title: "Listed study notes",
        detail: `${files.length} note${files.length === 1 ? "" : "s"}`,
        output: files.join("\n") || "No notes saved yet.",
      };
    } catch (err) {
      return { kind: "file", title: "List notes", detail: baseDir, output: err instanceof Error ? err.message : "Failed to list notes", isError: true };
    }
  }


  return null;
}
