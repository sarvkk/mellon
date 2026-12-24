import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAllowedProjectPath } from "@/lib/project-registry";
import {
  detectLanguageFromPath,
  htmlToReadableMarkdown,
  normalizeReadableUrl,
  splitDocumentIntoSections,
  type ReaderDocument,
} from "@/lib/mnemonic-reader";
import { parseJsonText } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILE_BYTES = 512 * 1024;
const MAX_URL_BYTES = 1_500_000;
const SKIP_DIRS = new Set([
  ".git", "node_modules", ".next", "dist", "build", "release", ".turbo", "coverage", ".venv", "__pycache__",
]);

const readerRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("list"),
    projectPath: z.string().min(1),
  }),
  z.object({
    kind: z.literal("file"),
    projectPath: z.string().min(1),
    relativePath: z.string().min(1).max(500),
  }),
  z.object({
    kind: z.literal("url"),
    url: z.string().trim().min(8).max(1200),
  }),
  z.object({
    kind: z.literal("paste"),
    title: z.string().max(120).optional(),
    content: z.string().min(1).max(300_000),
    language: z.string().max(32).optional(),
  }),
]);

function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "0.0.0.0" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }
  // Block RFC1918 & link-local IPv4 ranges.
  if (
    lower.startsWith("10.") ||
    lower.startsWith("192.168.") ||
    lower.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower) ||
    /^fc|^fd|^fe80:/i.test(lower)
  ) {
    return true;
  }
  return false;
}

function listProjectFiles(root: string, maxFiles = 200): string[] {
  const results: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 5 || results.length >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (entry.name.startsWith(".") && entry.name !== ".agents") continue;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        const rel = path.relative(root, path.join(dir, entry.name)).replace(/\\/g, "/");
        if (/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|zip|tar|gz|wasm|db|sqlite|lock)$/i.test(rel)) {
          continue;
        }
        results.push(rel);
      }
    }
  };
  walk(root, 0);
  return results.sort();
}

export async function POST(req: NextRequest) {
  const parsed = parseJsonText(await req.text(), readerRequestSchema);
  if (!parsed.ok) return parsed.response;
  const input = parsed.data;

  try {
    if (input.kind === "list") {
      if (!isAllowedProjectPath(input.projectPath)) {
        return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
      }
      const root = fs.realpathSync(path.resolve(input.projectPath));
      return NextResponse.json({ files: listProjectFiles(root) });
    }

    if (input.kind === "file") {
      if (!isAllowedProjectPath(input.projectPath)) {
        return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
      }
      const root = fs.realpathSync(path.resolve(input.projectPath));
      const candidate = path.resolve(root, input.relativePath);
      if (!fs.existsSync(candidate)) {
        return NextResponse.json({ error: "File not found." }, { status: 404 });
      }
      const realFile = fs.realpathSync(candidate);
      if (realFile !== root && !realFile.startsWith(root + path.sep)) {
        return NextResponse.json({ error: "Path escapes registered project root." }, { status: 403 });
      }
      const stat = fs.statSync(realFile);
      if (!stat.isFile()) {
        return NextResponse.json({ error: "Target is not a regular file." }, { status: 400 });
      }
      if (stat.size > MAX_FILE_BYTES) {
        return NextResponse.json({ error: "File exceeds 512 KB reader limit." }, { status: 413 });
      }
      const content = fs.readFileSync(realFile, "utf8");
      const rel = path.relative(root, realFile).replace(/\\/g, "/");
      const language = detectLanguageFromPath(rel);
      const doc: ReaderDocument = {
        id: `file:${shortHash(root)}:${rel}`,
        title: path.basename(rel),
        sourceLabel: rel,
        kind: "file",
        language,
        sections: splitDocumentIntoSections(content, { sourceLabel: rel, language }),
      };
      return NextResponse.json({ document: doc });
    }

    if (input.kind === "url") {
      const normalized = normalizeReadableUrl(input.url);
      let urlObj: URL;
      try {
        urlObj = new URL(normalized.fetchUrl);
      } catch {
        return NextResponse.json({ error: "Invalid URL." }, { status: 400 });
      }
      if (urlObj.protocol !== "https:" && urlObj.protocol !== "http:") {
        return NextResponse.json({ error: "Only http/https URLs are supported." }, { status: 400 });
      }
      if (isBlockedHostname(urlObj.hostname)) {
        return NextResponse.json({ error: "Local/private URLs are blocked." }, { status: 403 });
      }

      const fetchUrlText = async (target: string) => {
        const res = await fetch(target, {
          headers: { "User-Agent": "Mellon-Mnemonic-Reader/1.0" },
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) return null;
        const text = await res.text();
        if (Buffer.byteLength(text, "utf8") > MAX_URL_BYTES) {
          return text.slice(0, 600_000);
        }
        return text;
      };

      let fetchedUrl = normalized.fetchUrl;
      let rawText = await fetchUrlText(normalized.fetchUrl);
      if (!rawText && normalized.fallbackUrl) {
        fetchedUrl = normalized.fallbackUrl;
        rawText = await fetchUrlText(normalized.fallbackUrl);
      }
      if (!rawText) {
        return NextResponse.json(
          { error: "Could not fetch content from that URL." },
          { status: 502 },
        );
      }

      const looksHtml = /<html|<body|<article|<p[\s>]/i.test(rawText);
      const { title, markdown } = looksHtml
        ? htmlToReadableMarkdown(rawText)
        : { title: urlObj.pathname.split("/").pop() || urlObj.hostname, markdown: rawText };

      const doc: ReaderDocument = {
        id: `url:${fetchedUrl}`,
        title,
        sourceLabel: fetchedUrl,
        kind: "url",
        sections: splitDocumentIntoSections(markdown, { sourceLabel: title }),
      };
      return NextResponse.json({ document: doc });
    }

    const title = input.title?.trim() || "Pasted Study Source";
    const doc: ReaderDocument = {
      id: `paste:${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}:${shortHash(input.content)}`,
      title,
      sourceLabel: title,
      kind: "paste",
      language: input.language,
      sections: splitDocumentIntoSections(input.content, {
        sourceLabel: title,
        language: input.language,
      }),
    };
    return NextResponse.json({ document: doc });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load source." },
      { status: 500 },
    );
  }
}
