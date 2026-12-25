import { exec } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { HttpToolContext, HttpToolResult } from "./types";

const execAsync = promisify(exec);

const SKIP_DIRS = new Set(["node_modules", ".git", ".next", ".next-dev", "dist", "out", ".cache"]);

function deepestExistingRealpath(target: string): string | null {
  let cursor = target;
  while (true) {
    if (fs.existsSync(cursor)) {
      try {
        return fs.realpathSync(cursor);
      } catch {
        return null;
      }
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) return null;
    cursor = parent;
  }
}

function resolveInsideProject(
  cwd: string | undefined,
  relPath: string,
): { ok: true; root: string; resolved: string } | { ok: false; error: string } {
  if (!cwd) return { ok: false, error: "No active project directory is selected." };
  const root = path.resolve(cwd);
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    return { ok: false, error: "Active project directory does not exist." };
  }
  const resolved = path.resolve(realRoot, relPath || ".");
  if (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep)) {
    return { ok: false, error: "Access denied: path must stay inside the active project directory." };
  }
  // Re-check the deepest existing ancestor after symlink resolution so symlinks
  // inside the project cannot escape to arbitrary host paths.
  const realAncestor = deepestExistingRealpath(resolved);
  if (!realAncestor || (realAncestor !== realRoot && !realAncestor.startsWith(realRoot + path.sep))) {
    return { ok: false, error: "Access denied: symlink target escapes the active project directory." };
  }
  return { ok: true, root: realRoot, resolved };
}

function walkProjectFiles(root: string, limit = 500): string[] {
  const results: string[] = [];
  const stack: string[] = [root];
  while (stack.length > 0 && results.length < limit) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (results.length >= limit) break;
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        results.push(full);
      }
    }
  }
  return results;
}

export async function handleFilesystemTool(
  ctx: HttpToolContext,
): Promise<HttpToolResult | null> {
  const { name, args, cwd, signal } = ctx;

  // `read` (also accept legacy `read_project_file`)
  if (name === "read" || name === "read_project_file") {
    const relPath = typeof args.path === "string" ? args.path.trim() : "";
    const check = resolveInsideProject(cwd, relPath);
    if (!check.ok) {
      return { kind: "file", title: "Read file", detail: relPath, output: check.error, isError: true };
    }
    try {
      const raw = fs.readFileSync(check.resolved, "utf8");
      const lines = raw.split(/\r?\n/);
      const offset = Math.max(1, Number(args.offset) || 1);
      const limit = Math.min(400, Math.max(1, Number(args.limit) || 250));
      const slice = lines.slice(offset - 1, offset - 1 + limit);
      const formatted = slice.map((l, i) => `${offset + i}: ${l}`).join("\n");
      return {
        kind: "file",
        title: `Read ${path.basename(check.resolved)}`,
        detail: `${relPath} (L${offset}-${offset + slice.length - 1})`,
        output: formatted.slice(0, 16_000),
      };
    } catch (err) {
      return {
        kind: "file",
        title: `Read ${relPath}`,
        detail: relPath,
        output: err instanceof Error ? err.message : "Failed to read file",
        isError: true,
      };
    }
  }

  if (name === "ls") {
    const relPath = typeof args.path === "string" ? args.path.trim() : ".";
    const check = resolveInsideProject(cwd, relPath);
    if (!check.ok) {
      return { kind: "file", title: "List directory", detail: relPath, output: check.error, isError: true };
    }
    try {
      const entries = fs
        .readdirSync(check.resolved, { withFileTypes: true })
        .filter((e) => !SKIP_DIRS.has(e.name))
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
        .sort((a, b) => a.localeCompare(b));
      return {
        kind: "file",
        title: `Listed ${relPath || "."}`,
        detail: `${entries.length} entries`,
        output: entries.join("\n") || "(empty directory)",
      };
    } catch (err) {
      return {
        kind: "file",
        title: `List ${relPath}`,
        detail: relPath,
        output: err instanceof Error ? err.message : "Failed to list directory",
        isError: true,
      };
    }
  }

  if (name === "find") {
    const pattern = typeof args.pattern === "string" ? args.pattern.trim() : "";
    const check = resolveInsideProject(cwd, ".");
    if (!check.ok) {
      return { kind: "search", title: "Find files", detail: pattern, output: check.error, isError: true };
    }
    const regexStr = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".");
    const re = new RegExp(regexStr || ".*", "i");
    const files = walkProjectFiles(check.root, 800)
      .map((f) => path.relative(check.root, f).replace(/\\/g, "/"))
      .filter((rel) => re.test(rel))
      .slice(0, 100);
    return {
      kind: "search",
      title: `Find: ${pattern || "*"}`,
      detail: `${files.length} match${files.length === 1 ? "" : "es"}`,
      output: files.join("\n") || "No matching files found.",
    };
  }

  if (name === "grep") {
    const pattern = typeof args.pattern === "string" ? args.pattern : "";
    const globFilter = typeof args.glob === "string" ? args.glob.trim().toLowerCase() : "";
    const check = resolveInsideProject(cwd, ".");
    if (!check.ok) {
      return { kind: "search", title: "Search files", detail: pattern, output: check.error, isError: true };
    }
    if (!pattern) {
      return { kind: "search", title: "Search files", detail: "Empty pattern", output: "pattern is required.", isError: true };
    }
    let re: RegExp;
    try {
      re = new RegExp(pattern, "i");
    } catch {
      re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    }
    const hits: string[] = [];
    for (const full of walkProjectFiles(check.root, 500)) {
      if (hits.length >= 80) break;
      const rel = path.relative(check.root, full).replace(/\\/g, "/");
      if (globFilter && !rel.toLowerCase().includes(globFilter)) continue;
      try {
        const stat = fs.statSync(full);
        if (stat.size > 512 * 1024) continue;
        const text = fs.readFileSync(full, "utf8");
        if (text.includes("\0")) continue;
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length && hits.length < 80; i++) {
          if (re.test(lines[i])) {
            hits.push(`${rel}:${i + 1}: ${lines[i].slice(0, 200)}`);
          }
        }
      } catch {
        // skip unreadable file
      }
    }
    return {
      kind: "search",
      title: `Grep: ${pattern}`,
      detail: `${hits.length} match${hits.length === 1 ? "" : "es"}`,
      output: hits.join("\n") || "No matches found.",
    };
  }

  if (name === "write") {
    const relPath = typeof args.path === "string" ? args.path.trim() : "";
    const content = typeof args.content === "string" ? args.content : "";
    const check = resolveInsideProject(cwd, relPath);
    if (!check.ok) {
      return { kind: "file", title: "Write file", detail: relPath, output: check.error, isError: true };
    }
    try {
      fs.mkdirSync(path.dirname(check.resolved), { recursive: true });
      fs.writeFileSync(check.resolved, content, "utf8");
      return {
        kind: "file",
        title: `Wrote ${path.basename(check.resolved)}`,
        detail: `${relPath} (${content.length} chars)`,
        output: `Wrote ${content.length} characters to ${relPath}.`,
      };
    } catch (err) {
      return {
        kind: "file",
        title: `Write ${relPath}`,
        detail: relPath,
        output: err instanceof Error ? err.message : "Failed to write file",
        isError: true,
      };
    }
  }

  if (name === "edit") {
    const relPath = typeof args.path === "string" ? args.path.trim() : "";
    const oldText = typeof args.old_text === "string" ? args.old_text : "";
    const newText = typeof args.new_text === "string" ? args.new_text : "";
    const check = resolveInsideProject(cwd, relPath);
    if (!check.ok) {
      return { kind: "file", title: "Edit file", detail: relPath, output: check.error, isError: true };
    }
    try {
      const existing = fs.readFileSync(check.resolved, "utf8");
      if (!oldText || !existing.includes(oldText)) {
        return {
          kind: "file",
          title: `Edit ${path.basename(check.resolved)}`,
          detail: relPath,
          output: "old_text was not found verbatim in the file.",
          isError: true,
        };
      }
      const updated = existing.replace(oldText, () => newText);
      fs.writeFileSync(check.resolved, updated, "utf8");
      return {
        kind: "file",
        title: `Edited ${path.basename(check.resolved)}`,
        detail: relPath,
        output: `Updated ${relPath} successfully.`,
      };
    } catch (err) {
      return {
        kind: "file",
        title: `Edit ${relPath}`,
        detail: relPath,
        output: err instanceof Error ? err.message : "Failed to edit file",
        isError: true,
      };
    }
  }

  if (name === "bash") {
    const command = typeof args.command === "string" ? args.command.trim() : "";
    if (!command) {
      return { kind: "shell", title: "Shell", detail: "Empty command", output: "command is required.", isError: true };
    }
    if (!cwd) {
      return { kind: "shell", title: "Shell", detail: command, output: "No active project directory is set.", isError: true };
    }
    const workDir = path.resolve(cwd);
    if (!fs.existsSync(workDir) || !fs.statSync(workDir).isDirectory()) {
      return { kind: "shell", title: "Shell", detail: command, output: "Active project directory does not exist.", isError: true };
    }
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: workDir,
        timeout: 30_000,
        maxBuffer: 2 * 1024 * 1024,
        signal: signal,
      });
      const combined = [stdout, stderr].filter(Boolean).join("\n").trim();
      return {
        kind: "shell",
        title: `Shell: ${command.slice(0, 48)}`,
        detail: command,
        output: combined.slice(0, 12_000) || "(no output)",
      };
    } catch (err) {
      const e = err as { message?: string; stdout?: string; stderr?: string; code?: number };
      const combined = [e.stdout, e.stderr, e.message].filter(Boolean).join("\n").trim();
      return {
        kind: "shell",
        title: `Shell failed: ${command.slice(0, 40)}`,
        detail: command,
        output: combined.slice(0, 12_000) || "Command failed.",
        isError: true,
      };
    }
  }


  return null;
}
