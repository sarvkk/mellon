import { createHash, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { extractLocalPdfToMarkdown } from "@/lib/pdf-reader";
import {
  detectLanguageFromPath,
  htmlToReadableMarkdown,
  isBlockedReaderHost,
  normalizeReadableUrl,
  splitDocumentIntoSections,
  type ReaderDocument,
} from "@/lib/mnemonic-reader";
import { parseJsonText, serverError } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILE_BYTES = 512 * 1024;
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_URL_BYTES = 1_500_000;
const SKIP_DIRS = new Set([
  ".git", "node_modules", ".next", "dist", "build", "release", ".turbo", "coverage", ".venv", "__pycache__",
]);

const readerRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("list"),
    projectPath: z.string().min(1),
    query: z.string().max(200).optional(),
    pdfOnly: z.boolean().optional(),
    limit: z.number().int().min(1).max(500).optional(),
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

async function validatePublicUrl(raw: string): Promise<{ ok: true; url: URL } | { ok: false; status: number; error: string }> {
  let urlObj: URL;
  try {
    urlObj = new URL(raw);
  } catch {
    return { ok: false, status: 400, error: "Invalid URL." };
  }
  if (urlObj.protocol !== "https:" && urlObj.protocol !== "http:") {
    return { ok: false, status: 400, error: "Only http/https URLs are supported." };
  }
  if (isBlockedReaderHost(urlObj.hostname)) {
    return { ok: false, status: 403, error: "Local/private URLs are blocked." };
  }
  try {
    const host = urlObj.hostname.replace(/^\[|\]$/g, "");
    const records = await lookup(host, { all: true });
    if (!records.length || records.some((r) => isBlockedReaderHost(r.address))) {
      return { ok: false, status: 403, error: "Local/private URLs are blocked." };
    }
  } catch {
    return { ok: false, status: 502, error: "Could not resolve hostname." };
  }
  return { ok: true, url: urlObj };
}

function listProjectFiles(
  root: string,
  options: { query?: string; pdfOnly?: boolean; maxFiles?: number } = {},
): { files: string[]; totalMatched: number; truncated: boolean } {
  const maxFiles = options.maxFiles ?? 200;
  const q = options.query?.trim().toLowerCase() ?? "";
  const pdfOnly = Boolean(options.pdfOnly);
  const results: string[] = [];
  const pdfs: string[] = [];
  let totalMatched = 0;
  let inspected = 0;
  const walk = (dir: string, depth: number) => {
    if (depth > 6 || inspected >= 10_000) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (++inspected > 10_000) break;
      if (entry.name.startsWith(".") && entry.name !== ".agents") continue;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        const rel = path.relative(root, path.join(dir, entry.name)).replace(/\\/g, "/");
        if (/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|zip|tar|gz|wasm|db|sqlite|lock)$/i.test(rel)) {
          continue;
        }
        const isPdf = /\.pdf$/i.test(rel);
        if (pdfOnly && !isPdf) continue;
        if (q && !rel.toLowerCase().includes(q)) continue;
        totalMatched++;
        if (isPdf) pdfs.push(rel);
        else if (results.length < maxFiles) results.push(rel);
      }
    }
  };
  walk(root, 0);
  const combined = [...pdfs.sort(), ...results.sort()];
  const files = combined.slice(0, Math.max(maxFiles, pdfs.length));
  return { files, totalMatched, truncated: totalMatched > files.length || inspected >= 10_000 };
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    let tempFile = "";
    try {
      const formData = await req.formData();
      const uploaded = formData.get("file");
      if (!(uploaded instanceof File)) {
        return NextResponse.json({ error: "Choose a local PDF file." }, { status: 400 });
      }
      const name = path.basename(uploaded.name || "document.pdf");
      if (!/\.pdf$/i.test(name) && uploaded.type !== "application/pdf") {
        return NextResponse.json({ error: "Only PDF files can be opened here." }, { status: 400 });
      }
      if (uploaded.size <= 0) {
        return NextResponse.json({ error: "Selected PDF file is empty." }, { status: 400 });
      }
      if (uploaded.size > MAX_PDF_BYTES) {
        return NextResponse.json({ error: "PDF exceeds 25 MB reader limit." }, { status: 413 });
      }
      const bytes = Buffer.from(await uploaded.arrayBuffer());
      tempFile = path.join(os.tmpdir(), `mellon-reader-${randomUUID()}.pdf`);
      fs.writeFileSync(tempFile, bytes);
      const extracted = await extractLocalPdfToMarkdown(tempFile);
      const doc: ReaderDocument = {
        id: `local-pdf:${shortHash(`${name}:${bytes.length}:${shortHash(bytes.subarray(0, 4096).toString("hex"))}`)}`,
        title: name,
        sourceLabel: `${name} (${extracted.pageCount} pages)`,
        kind: "file",
        language: "markdown",
        sections: splitDocumentIntoSections(extracted.markdown, {
          sourceLabel: name,
          language: "markdown",
        }),
      };
      return NextResponse.json({ document: doc });
    } catch (pdfErr) {
      return NextResponse.json(
        { error: pdfErr instanceof Error ? pdfErr.message : "Failed to extract PDF text." },
        { status: 422 },
      );
    } finally {
      if (tempFile) {
        try { fs.unlinkSync(tempFile); } catch { /* Best-effort cleanup */ }
      }
    }
  }

  const parsed = parseJsonText(await req.text(), readerRequestSchema);
  if (!parsed.ok) return parsed.response;
  const input = parsed.data;

  try {
    if (input.kind === "list") {
      if (!isAllowedProjectPath(input.projectPath)) {
        return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
      }
      const root = fs.realpathSync(path.resolve(input.projectPath));
      return NextResponse.json(
        listProjectFiles(root, {
          query: input.query,
          pdfOnly: input.pdfOnly,
          maxFiles: input.limit,
        }),
      );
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
      const isPdf = /\.pdf$/i.test(realFile);
      const maxBytes = isPdf ? MAX_PDF_BYTES : MAX_FILE_BYTES;
      if (stat.size > maxBytes) {
        return NextResponse.json(
          { error: isPdf ? "PDF exceeds 25 MB reader limit." : "File exceeds 512 KB reader limit." },
          { status: 413 },
        );
      }
      const rel = path.relative(root, realFile).replace(/\\/g, "/");
      if (isPdf) {
        let extracted;
        try {
          extracted = await extractLocalPdfToMarkdown(realFile);
        } catch (pdfErr) {
          return NextResponse.json(
            { error: pdfErr instanceof Error ? pdfErr.message : "Failed to extract PDF text." },
            { status: 422 },
          );
        }
        const doc: ReaderDocument = {
          id: `file:${shortHash(root)}:${rel}`,
          title: path.basename(rel),
          sourceLabel: `${rel} (${extracted.pageCount} pages)`,
          kind: "file",
          language: "markdown",
          sections: splitDocumentIntoSections(extracted.markdown, {
            sourceLabel: rel,
            language: "markdown",
          }),
        };
        return NextResponse.json({ document: doc });
      }
      const content = fs.readFileSync(realFile, "utf8");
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
      const checked = await validatePublicUrl(normalized.fetchUrl);
      if (!checked.ok) {
        return NextResponse.json({ error: checked.error }, { status: checked.status });
      }
      const urlObj = checked.url;

      const fetchUrlText = async (
        initialTarget: string,
      ): Promise<{ ok: true; text: string; finalUrl: string } | { ok: false; blocked?: string }> => {
        let current = initialTarget;
        for (let hops = 0; hops < 5; hops++) {
          const check = await validatePublicUrl(current);
          if (!check.ok) return { ok: false, blocked: check.error };
          const res = await fetch(current, {
            headers: { "User-Agent": "Mellon-Mnemonic-Reader/1.0" },
            redirect: "manual",
            signal: AbortSignal.timeout(12_000),
          });
          if (res.status >= 300 && res.status < 400) {
            const location = res.headers.get("location");
            if (!location) return { ok: false };
            current = new URL(location, current).toString();
            continue;
          }
          if (!res.ok) return { ok: false };
          const text = await res.text();
          return {
            ok: true,
            finalUrl: current,
            text: Buffer.byteLength(text, "utf8") > MAX_URL_BYTES ? text.slice(0, 600_000) : text,
          };
        }
        return { ok: false };
      };

      let result = await fetchUrlText(normalized.fetchUrl);
      if (!result.ok && !result.blocked && normalized.fallbackUrl) {
        result = await fetchUrlText(normalized.fallbackUrl);
      }
      if (!result.ok) {
        if (result.blocked) {
          return NextResponse.json({ error: result.blocked }, { status: 403 });
        }
        return NextResponse.json(
          { error: "Could not fetch content from that URL." },
          { status: 502 },
        );
      }

      const fetchedUrl = result.finalUrl;
      const rawText = result.text;

      const looksHtml = /<html|<body|<article|<p[\s>]/i.test(rawText);
      const { title, markdown, metadata } = looksHtml
        ? htmlToReadableMarkdown(rawText, { baseUrl: fetchedUrl })
        : { title: urlObj.pathname.split("/").pop() || urlObj.hostname, markdown: rawText, metadata: undefined };

      const doc: ReaderDocument = {
        id: `url:${fetchedUrl}`,
        title,
        sourceLabel: fetchedUrl,
        kind: "url",
        ...(metadata ? { metadata } : {}),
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
    return serverError(err, "Failed to load source.");
  }
}
