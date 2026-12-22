import { exec } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { AcpSessionMode } from "@/lib/acp/protocol";

const execAsync = promisify(exec);

export interface HttpToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, { type: string; description: string }>;
      required: string[];
    };
  };
}

const READ_ONLY_TOOLS: HttpToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "read",
      description:
        "Read a text file inside the active project directory using a relative path. Supports optional 1-indexed offset and limit line numbers.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside the active project." },
          offset: { type: "string", description: "Optional 1-indexed starting line number." },
          limit: { type: "string", description: "Optional maximum number of lines to return." },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ls",
      description: "List files and directories inside a relative path of the active project.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Relative directory path (defaults to project root '.').",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find",
      description:
        "Recursively find files in the active project matching a substring or simple glob pattern (skips node_modules, .git, .next).",
      parameters: {
        type: "object",
        properties: {
          pattern: {
            type: "string",
            description: "Filename substring or glob like '*.ts' or 'README'.",
          },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grep",
      description:
        "Search text across files in the active project directory using a literal string or regular expression.",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "Literal text or regex pattern to search for." },
          glob: {
            type: "string",
            description: "Optional filename filter such as '.ts' or '.md'.",
          },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_fetch",
      description:
        "Fetch a public HTTP/HTTPS web page and return its title and readable text content.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full http:// or https:// URL to fetch." },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the web (no API key needed) and return top titles, URLs, and snippets.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query." },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_note",
      description:
        "Save a structured Markdown study note, flashcard set, or gap log into <project>/.mellon/notes/ (or ~/.mellon/notes/).",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short note title (used for filename and heading)." },
          content: { type: "string", description: "Markdown body of the note." },
        },
        required: ["title", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_notes",
      description: "List saved Markdown study notes in <project>/.mellon/notes/ (or ~/.mellon/notes/).",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
];

const WRITE_TOOLS: HttpToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "write",
      description:
        "Create a new file or overwrite an existing file inside the active project directory.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside the active project." },
          content: { type: "string", description: "Full file content to write." },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit",
      description:
        "Replace an exact target snippet inside an existing file in the active project directory.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside the active project." },
          old_text: { type: "string", description: "Exact existing text to replace." },
          new_text: { type: "string", description: "Replacement text." },
        },
        required: ["path", "old_text", "new_text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "bash",
      description:
        "Run a shell command in the active project directory (30s timeout, output capped). Available outside plan mode.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Shell command to execute." },
        },
        required: ["command"],
      },
    },
  },
];

export const HTTP_TOOL_DEFINITIONS: HttpToolDefinition[] = [...READ_ONLY_TOOLS, ...WRITE_TOOLS];

/** Mirrors pi's read-only vs full toolset: `plan` mode omits write, edit, and bash. */
export function getHttpToolDefinitions(sessionMode: AcpSessionMode = "plan"): HttpToolDefinition[] {
  return sessionMode === "plan" ? READ_ONLY_TOOLS : HTTP_TOOL_DEFINITIONS;
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".next", ".next-dev", "dist", "out", ".cache"]);
const WRITE_TOOL_NAMES = new Set(["write", "edit", "bash"]);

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

function htmlToReadableText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] ?? "").replace(/\s+/g, " ").trim();

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, text: cleaned.slice(0, 12_000) };
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, "");
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) {
    if (ip === "::1" || ip === "::") return true;
    if (ip.startsWith("::ffff:")) return isPrivateIpv4(ip.slice("::ffff:".length));
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/i.test(ip)) return true;
    return false;
  }
  return true;
}

function isDisallowedHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  if (net.isIP(host)) return isPrivateIp(host);
  return false;
}

async function assertSafePublicUrl(parsed: URL): Promise<string | null> {
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "Blocked URL scheme: only http:// and https:// are allowed.";
  }
  if (isDisallowedHostname(parsed.hostname)) {
    return "Blocked private, loopback, or internal address.";
  }
  if (!net.isIP(parsed.hostname.replace(/^\[|\]$/g, ""))) {
    try {
      const records = await dns.lookup(parsed.hostname, { all: true });
      if (records.length === 0 || records.some((r) => isPrivateIp(r.address))) {
        return "Blocked URL: hostname resolves to a private or loopback address.";
      }
    } catch {
      return "Unable to resolve hostname.";
    }
  }
  return null;
}

async function readResponseTextCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function executeHttpTool(
  name: string,
  args: Record<string, unknown>,
  options: { cwd?: string; sessionMode?: AcpSessionMode; signal?: AbortSignal },
): Promise<{
  kind: string;
  title: string;
  detail: string;
  output: string;
  isError?: boolean;
}> {
  const mode = options.sessionMode ?? "plan";
  if (mode === "plan" && WRITE_TOOL_NAMES.has(name)) {
    return {
      kind: name === "bash" ? "shell" : "file",
      title: `Blocked in plan mode: ${name}`,
      detail: "Switch to default or accept-edits mode to allow writes/shell",
      output: `Tool "${name}" is disabled in plan mode (read-only). Ask the user to switch to default or accept-edits mode.`,
      isError: true,
    };
  }

  // `read` (also accept legacy `read_project_file`)
  if (name === "read" || name === "read_project_file") {
    const relPath = typeof args.path === "string" ? args.path.trim() : "";
    const check = resolveInsideProject(options.cwd, relPath);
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
    const check = resolveInsideProject(options.cwd, relPath);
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
    const check = resolveInsideProject(options.cwd, ".");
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
    const check = resolveInsideProject(options.cwd, ".");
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
    const check = resolveInsideProject(options.cwd, relPath);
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
    const check = resolveInsideProject(options.cwd, relPath);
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
    const workDir = options.cwd ? path.resolve(options.cwd) : process.cwd();
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: workDir,
        timeout: 30_000,
        maxBuffer: 2 * 1024 * 1024,
        signal: options.signal,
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

  if (name === "web_fetch") {
    const rawUrl = typeof args.url === "string" ? args.url.trim() : "";
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { kind: "search", title: "Fetch web page", detail: rawUrl || "Invalid URL", output: `Invalid URL: ${rawUrl}`, isError: true };
    }
    let currentUrl = parsed;
    const initialErr = await assertSafePublicUrl(currentUrl);
    if (initialErr) {
      return { kind: "search", title: "Fetch web page", detail: rawUrl, output: initialErr, isError: true };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const onOuterAbort = () => controller.abort();
    options.signal?.addEventListener("abort", onOuterAbort, { once: true });
    try {
      let res: Response | null = null;
      for (let hop = 0; hop <= 5; hop++) {
        res = await fetch(currentUrl.toString(), {
          signal: controller.signal,
          headers: {
            "User-Agent": "Mellon-Learning-Workbench/0.1",
            Accept: "text/html,text/plain,application/json;q=0.9,*/*;q=0.5",
          },
          redirect: "manual",
        });
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location) break;
          if (hop === 5) {
            return { kind: "search", title: `Fetch ${currentUrl.hostname}`, detail: currentUrl.toString(), output: "Too many redirects.", isError: true };
          }
          try {
            currentUrl = new URL(location, currentUrl);
          } catch {
            return { kind: "search", title: "Fetch web page", detail: location, output: "Invalid redirect URL.", isError: true };
          }
          const hopErr = await assertSafePublicUrl(currentUrl);
          if (hopErr) {
            return { kind: "search", title: "Fetch web page", detail: currentUrl.toString(), output: hopErr, isError: true };
          }
          continue;
        }
        break;
      }
      if (!res || !res.ok) {
        return { kind: "search", title: `Fetch ${currentUrl.hostname}`, detail: currentUrl.toString(), output: res ? `HTTP ${res.status} ${res.statusText}` : "Request failed", isError: true };
      }
      const contentType = res.headers.get("content-type") || "";
      const body = await readResponseTextCapped(res, 512 * 1024);
      if (contentType.includes("text/html")) {
        const { title, text } = htmlToReadableText(body);
        const header = title ? `Title: ${title}\nURL: ${currentUrl.toString()}\n\n` : `URL: ${currentUrl.toString()}\n\n`;
        return {
          kind: "search",
          title: title ? `Fetched: ${title.slice(0, 60)}` : `Fetched ${currentUrl.hostname}`,
          detail: currentUrl.toString(),
          output: `${header}${text}`,
        };
      }
      return {
        kind: "search",
        title: `Fetched ${currentUrl.hostname}`,
        detail: currentUrl.toString(),
        output: `URL: ${currentUrl.toString()}\n\n${body.slice(0, 12_000)}`,
      };
    } catch (err) {
      return { kind: "search", title: `Fetch ${currentUrl.hostname}`, detail: currentUrl.toString(), output: err instanceof Error ? err.message : "Failed to fetch URL", isError: true };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onOuterAbort);
    }
  }

  if (name === "web_search") {
    const query = typeof args.query === "string" ? args.query.trim() : "";
    if (!query) {
      return { kind: "search", title: "Web search", detail: "Empty query", output: "query is required.", isError: true };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      const res = await fetch(searchUrl, {
        signal: controller.signal,
        headers: { "User-Agent": "Mellon-Learning-Workbench/0.1" },
      });
      if (!res.ok) {
        return { kind: "search", title: `Search: ${query}`, detail: `HTTP ${res.status}`, output: `Search failed (${res.status}).`, isError: true };
      }
      const html = await res.text();
      const matches: string[] = [];
      const linkRe = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = linkRe.exec(html)) !== null && matches.length < 8) {
        let href = m[1];
        const uddg = href.match(/uddg=([^&]+)/);
        if (uddg) {
          try {
            href = decodeURIComponent(uddg[1]);
          } catch {
            // leave href as-is
          }
        }
        const title = decodeHtmlEntities(m[2]);
        if (title && href) matches.push(`${matches.length + 1}. ${title}\n   ${href}`);
      }
      return {
        kind: "search",
        title: `Search: ${query.slice(0, 48)}`,
        detail: `${matches.length} results`,
        output: matches.join("\n\n") || "No results found.",
      };
    } catch (err) {
      return { kind: "search", title: `Search: ${query}`, detail: query, output: err instanceof Error ? err.message : "Search failed", isError: true };
    } finally {
      clearTimeout(timer);
    }
  }

  if (name === "save_note") {
    const title = typeof args.title === "string" ? args.title.trim() : "";
    const content = typeof args.content === "string" ? args.content : "";
    if (!title || !content) {
      return { kind: "file", title: "Save study note", detail: title || "Missing fields", output: "Both title and content are required.", isError: true };
    }
    const baseDir = notesDirFor(options.cwd);
    try {
      fs.mkdirSync(baseDir, { recursive: true });
      const fileName = `${slugify(title)}.md`;
      const fullPath = path.join(baseDir, fileName);
      const doc = `---\ntitle: ${title}\nupdated: ${new Date().toISOString()}\n---\n\n# ${title}\n\n${content.trim()}\n`;
      fs.writeFileSync(fullPath, doc, "utf8");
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
    const baseDir = notesDirFor(options.cwd);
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

  return { kind: "tool", title: name, detail: "Unknown tool", output: `Unknown tool: ${name}`, isError: true };
}
