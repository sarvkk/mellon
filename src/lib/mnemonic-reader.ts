export interface ReaderSection {
  id: string;
  anchor: string;
  heading: string;
  content: string;
  lineStart?: number;
  lineEnd?: number;
  isCode: boolean;
}

export interface ReaderMetadata {
  authors?: string[];
  notes?: string[];
  sourceUrl?: string;
}

export interface ReaderDocument {
  id: string;
  title: string;
  sourceLabel: string;
  kind: "file" | "url" | "paste";
  language?: string;
  metadata?: ReaderMetadata;
  sections: ReaderSection[];
}

const CODE_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "rs", "go", "java", "kt",
  "c", "cc", "cpp", "h", "hpp", "cs", "rb", "php", "sh", "bash", "zsh",
  "sql", "toml", "yaml", "yml", "json", "css", "scss", "html", "xml",
]);

export function detectLanguageFromPath(filePath: string): string | undefined {
  const ext = filePath.split(".").pop()?.toLowerCase();
  if (!ext || ext === filePath.toLowerCase()) return undefined;
  return ext;
}

export function isCodeLanguage(lang?: string): boolean {
  return Boolean(lang && CODE_EXTENSIONS.has(lang.toLowerCase()));
}

function isPrivateIpv4Tuple(parts: number[]): boolean {
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function parseIpv6Groups(raw: string): number[] | null {
  const withoutZone = raw.split("%")[0] ?? "";
  let input = withoutZone;
  const lastColon = input.lastIndexOf(":");
  if (lastColon !== -1 && input.slice(lastColon + 1).includes(".")) {
    const ipv4 = input.slice(lastColon + 1).split(".").map(Number);
    if (ipv4.length !== 4 || ipv4.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const lo = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    input = `${input.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = input.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;

  const parts = [...left, ...Array.from({ length: missing }, () => "0"), ...right];
  if (parts.length !== 8) return null;
  const groups: number[] = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
    groups.push(parseInt(part, 16));
  }
  return groups;
}

function groupsToIpv4Tuple(hi: number, lo: number): number[] {
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
}

/**
 * Blocks loopback, link-local, RFC1918, CGNAT, ULA, and IPv4-embedded IPv6 targets
 * (IPv4-mapped, IPv4-compatible, IPv4-translated, NAT64, 6to4, Teredo).
 */
export function isBlockedReaderHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!lower) return true;
  if (
    lower === "localhost" ||
    lower === "::" ||
    lower === "::1" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }

  // Pure dotted IPv4
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(lower)) {
    return isPrivateIpv4Tuple(lower.split(".").map(Number));
  }

  if (lower.includes(":")) {
    const groups = parseIpv6Groups(lower);
    if (!groups) return true; // Fail closed on malformed IPv6 literals.

    const isAllZeroPrefix = (count: number) => groups.slice(0, count).every((g) => g === 0);

    // Unspecified (::) and loopback (::1)
    if (isAllZeroPrefix(7) && (groups[7] === 0 || groups[7] === 1)) return true;
    // IPv4-compatible (::/96)
    if (isAllZeroPrefix(6) && isPrivateIpv4Tuple(groupsToIpv4Tuple(groups[6], groups[7]))) return true;
    // IPv4-mapped (::ffff:0:0/96)
    if (isAllZeroPrefix(5) && groups[5] === 0xffff && isPrivateIpv4Tuple(groupsToIpv4Tuple(groups[6], groups[7]))) {
      return true;
    }
    // IPv4-translated (::ffff:0:0:0/96)
    if (isAllZeroPrefix(4) && groups[4] === 0xffff && groups[5] === 0 && isPrivateIpv4Tuple(groupsToIpv4Tuple(groups[6], groups[7]))) {
      return true;
    }
    // NAT64 well-known (64:ff9b::/96) and local-use (64:ff9b:1::/48)
    if (groups[0] === 0x0064 && groups[1] === 0xff9b) {
      if (groups[2] === 0x0001) return true;
      if (groups.slice(2, 6).every((g) => g === 0) && isPrivateIpv4Tuple(groupsToIpv4Tuple(groups[6], groups[7]))) {
        return true;
      }
    }
    // 6to4 (2002::/16) embeds IPv4 in groups[1..2]
    if (groups[0] === 0x2002 && isPrivateIpv4Tuple(groupsToIpv4Tuple(groups[1], groups[2]))) return true;
    // Teredo (2001:0::/32) embeds XOR-obfuscated IPv4 in groups[6..7]
    if (groups[0] === 0x2001 && groups[1] === 0x0000) {
      const hi = groups[6] ^ 0xffff;
      const lo = groups[7] ^ 0xffff;
      if (isPrivateIpv4Tuple(groupsToIpv4Tuple(hi, lo))) return true;
    }
    // ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    if ((groups[0] & 0xfe00) === 0xfc00) return true;
    if ((groups[0] & 0xffc0) === 0xfe80) return true;
    if ((groups[0] & 0xff00) === 0xff00) return true;
  }

  return false;
}

/**
 * Rewrites arXiv /abs/ or /pdf/ URLs to arXiv's clean HTML endpoint.
 */
export function normalizeReadableUrl(rawUrl: string): {
  fetchUrl: string;
  fallbackUrl?: string;
  isArxiv: boolean;
} {
  const trimmed = rawUrl.trim();
  const arxivMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)(?:\.pdf)?/i,
  );
  if (arxivMatch) {
    const id = arxivMatch[1];
    return {
      fetchUrl: `https://arxiv.org/html/${id}`,
      fallbackUrl: `https://arxiv.org/abs/${id}`,
      isArxiv: true,
    };
  }
  return { fetchUrl: trimmed, isArxiv: false };
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    });
}

/**
 * Extracts balanced HTML elements matching a start tag pattern (e.g. `<div class="ltx_authors">`)
 * and returns both the matched outer HTML blocks and the remaining HTML with them removed.
 */
function extractBalancedElements(
  html: string,
  tagName: string,
  openTagRe: RegExp,
): { extracted: string[]; rest: string } {
  const extracted: string[] = [];
  let rest = "";
  let cursor = 0;
  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  const closeRe = new RegExp(`<\\/${tagName}\\s*>`, "gi");

  while (cursor < html.length) {
    openTagRe.lastIndex = cursor;
    const match = openTagRe.exec(html);
    if (!match) {
      rest += html.slice(cursor);
      break;
    }
    const start = match.index;
    rest += html.slice(cursor, start);
    let depth = 1;
    let pos = start + match[0].length;
    while (depth > 0 && pos < html.length) {
      openRe.lastIndex = pos;
      closeRe.lastIndex = pos;
      const nextOpen = openRe.exec(html);
      const nextClose = closeRe.exec(html);
      if (!nextClose) {
        pos = html.length;
        break;
      }
      if (nextOpen && nextOpen.index < nextClose.index) {
        depth += 1;
        pos = nextOpen.index + nextOpen[0].length;
      } else {
        depth -= 1;
        pos = nextClose.index + nextClose[0].length;
      }
    }
    extracted.push(html.slice(start, pos));
    cursor = pos;
  }

  return { extracted, rest };
}

function convertMathBlocksToTex(
  html: string,
  placeholders?: string[],
): string {
  return html.replace(/<math\b([^>]*)>([\s\S]*?)<\/math>/gi, (_full, attrs: string, inner: string) => {
    const isBlock = /\bdisplay\s*=\s*["']block["']/i.test(attrs);
    const annMatch = inner.match(
      /<annotation\b[^>]*encoding\s*=\s*["']application\/x-tex["'][^>]*>([\s\S]*?)<\/annotation>/i,
    );
    const altMatch = attrs.match(/\balttext\s*=\s*["']([^"']+)["']/i);
    const rawTex = annMatch?.[1] ?? altMatch?.[1];
    let rendered = "";
    if (rawTex) {
      const tex = decodeHtmlEntities(rawTex)
        .replace(/\s+/g, " ")
        .trim();
      if (!tex) return "";
      rendered = isBlock ? `\n$$\n${tex}\n$$\n` : `$${tex}$`;
    } else {
      // Fallback when no TeX annotation exists: strip annotations and keep plain presentation text once.
      rendered = decodeHtmlEntities(
        inner
          .replace(/<annotation(?:-xml)?\b[^>]*>[\s\S]*?<\/annotation(?:-xml)?>/gi, "")
          .replace(/<[^>]+>/g, ""),
      )
        .replace(/\s+/g, " ")
        .trim();
    }
    if (placeholders && rendered) {
      const idx = placeholders.push(rendered) - 1;
      return `@@MELLON_MATH_${idx}@@`;
    }
    return rendered;
  });
}

function resolveSafeHttpUrl(rawUrl: string, baseUrl?: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || /^data:/i.test(trimmed) || /^javascript:/i.test(trimmed)) return null;
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol !== "https:" && resolved.protocol !== "http:") return null;
    if (isBlockedReaderHost(resolved.hostname)) return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function cleanInlineText(fragment: string): string {
  return decodeHtmlEntities(
    convertMathBlocksToTex(fragment)
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function parseArxivAuthorsMetadata(authorBlocks: string[]): { authors: string[]; notes: string[] } {
  const authors: string[] = [];
  const notes: string[] = [];
  const seenAuthors = new Set<string>();
  const seenNotes = new Set<string>();

  const cleanNoteText = (raw: string) =>
    cleanInlineText(raw)
      .replace(/^\*{1,3}\s*thanks:\s*/i, "")
      .replace(/^(?:thanks|footnotemark)\s*[:.]?\s*/i, "")
      .replace(/\bfootnotemark\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();

  for (const block of authorBlocks) {
    // Extract thanks/footnote notes first so they don't pollute author names.
    const { extracted: noteSpans, rest: withoutNotes } = extractBalancedElements(
      block,
      "span",
      /<span\b[^>]*class\s*=\s*["'][^"']*\bltx_note\b[^"']*["'][^>]*>/gi,
    );
    for (const span of noteSpans) {
      const cleaned = cleanNoteText(span);
      if (cleaned && cleaned.length >= 4 && !seenNotes.has(cleaned)) {
        seenNotes.add(cleaned);
        notes.push(cleaned);
      }
    }

    // Extract person names from ltx_personname spans.
    const { extracted: personSpans } = extractBalancedElements(
      withoutNotes,
      "span",
      /<span\b[^>]*class\s*=\s*["'][^"']*\bltx_personname\b[^"']*["'][^>]*>/gi,
    );
    const nameSources = personSpans.length > 0 ? personSpans : [withoutNotes];
    for (const source of nameSources) {
      const text = cleanInlineText(
        source
          .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, "")
          .replace(/<br\s*\/?>/gi, ", "),
      )
        .replace(/\*{1,3}\s*thanks:[^,;\n]*/gi, "")
        .replace(/\bfootnotemark\b/gi, "")
        .replace(/\s+/g, " ")
        .trim();
      for (const part of text.split(/,\s*(?:and\s+)?|\s+and\s+|\s*;\s*/i)) {
        const name = part.replace(/^[*†‡§¶\d\s,.-]+|[*†‡§¶\d\s,.-]+$/g, "").trim();
        if (name.length >= 2 && name.length <= 80 && !seenAuthors.has(name)) {
          seenAuthors.add(name);
          authors.push(name);
        }
      }
    }
  }

  return { authors, notes };
}

function isTrustedReaderImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "arxiv.org" || host === "www.arxiv.org" || host === "export.arxiv.org";
  } catch {
    return false;
  }
}

function convertFiguresToMarkdown(html: string, baseUrl?: string): string {
  return html.replace(/<figure\b([^>]*)>([\s\S]*?)<\/figure>/gi, (_full, attrs: string, inner: string) => {
    const idMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
    const figId = idMatch?.[1];
    const captionMatch = inner.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
    const captionText = captionMatch ? cleanInlineText(captionMatch[1]) : "";
    const figLabelMatch = captionText.match(/^(Figure\s+\d+|Fig\.\s*\d+|Table\s+\d+)/i);
    const figLabel = figLabelMatch?.[1] ?? "Figure";

    const anchorUrl =
      baseUrl && figId
        ? resolveSafeHttpUrl(`#${encodeURIComponent(figId)}`, baseUrl)
        : baseUrl
          ? resolveSafeHttpUrl(baseUrl)
          : null;

    // Look for a safe raster <img> on trusted arXiv hosts (never embed <object>, SVG, or unvalidated hosts).
    const imgMatch = inner.match(/<img\b([^>]*)>/i);
    let rasterImgMarkdown = "";
    if (imgMatch) {
      const imgAttrs = imgMatch[1];
      const srcMatch = imgAttrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      const altMatch = imgAttrs.match(/\balt\s*=\s*["']([^"']*)["']/i);
      const resolvedSrc = srcMatch ? resolveSafeHttpUrl(srcMatch[1], baseUrl) : null;
      if (
        resolvedSrc &&
        isTrustedReaderImageUrl(resolvedSrc) &&
        /\.(?:png|jpe?g|webp|gif)(?:[?#]|$)/i.test(resolvedSrc)
      ) {
        const alt = decodeHtmlEntities(altMatch?.[1] || figLabel).replace(/[[\]]/g, "").trim() || figLabel;
        rasterImgMarkdown = `![${alt}](${resolvedSrc})`;
      }
    }

    const parts: string[] = [];
    if (rasterImgMarkdown) {
      parts.push(rasterImgMarkdown);
      if (anchorUrl) {
        parts.push(`[Open ${figLabel} in source](${anchorUrl})`);
      }
    } else if (anchorUrl) {
      parts.push(`[Open ${figLabel} in source](${anchorUrl}) *(figure visual omitted — open source to inspect)*`);
    } else {
      parts.push(`*(${figLabel} visual omitted)*`);
    }
    if (captionText) {
      parts.push(captionText);
    }

    return `\n\n${parts.join("\n\n")}\n\n`;
  });
}

/**
 * Strips scripts/styles/nav and extracts readable heading + paragraph text from HTML.
 * Handles arXiv LaTeXML front matter, MathML+TeX annotations, and figures cleanly.
 */
export function htmlToReadableMarkdown(
  html: string,
  options?: { baseUrl?: string },
): { title: string; markdown: string; metadata?: ReaderMetadata } {
  const baseUrl = options?.baseUrl;

  // Prefer visible LaTeXML document title with <br> normalized to spaces (fixes "instructionswith").
  const ltxTitleMatch = html.match(
    /<h1\b[^>]*class\s*=\s*["'][^"']*\bltx_title_document\b[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i,
  );
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = cleanInlineText(ltxTitleMatch?.[1] || titleMatch?.[1] || "Web Article") || "Web Article";

  // Focus on <article> or <main> if present.
  const mainMatch =
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ??
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i) ??
    html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  let body = mainMatch?.[1] ?? html;

  // Extract arXiv front-matter authors/notes into structured metadata instead of checkpoint sections.
  const { extracted: authorBlocks, rest: bodyWithoutAuthors } = extractBalancedElements(
    body,
    "div",
    /<div\b[^>]*class\s*=\s*["'][^"']*\bltx_authors\b[^"']*["'][^>]*>/gi,
  );
  body = bodyWithoutAuthors;

  let metadata: ReaderMetadata | undefined;
  if (authorBlocks.length > 0) {
    const parsedMeta = parseArxivAuthorsMetadata(authorBlocks);
    if (parsedMeta.authors.length > 0 || parsedMeta.notes.length > 0) {
      metadata = {
        ...(parsedMeta.authors.length > 0 ? { authors: parsedMeta.authors } : {}),
        ...(parsedMeta.notes.length > 0 ? { notes: parsedMeta.notes } : {}),
        ...(baseUrl ? { sourceUrl: baseUrl } : {}),
      };
    }
    // Also remove the duplicate document title & date header so §1 starts at the Abstract.
    body = body
      .replace(/<h1\b[^>]*class\s*=\s*["'][^"']*\bltx_title_document\b[^"']*["'][^>]*>[\s\S]*?<\/h1>/gi, "")
      .replace(/<div\b[^>]*class\s*=\s*["'][^"']*\bltx_dates\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, "");
  }

  // Convert figures before stripping <svg>/<object>/<img> tags.
  body = convertFiguresToMarkdown(body, baseUrl);

  // Convert MathML+TeX nodes to protected sentinels so HTML tag stripping never eats `<` / `>` inside TeX.
  const mathPlaceholders: string[] = [];
  body = convertMathBlocksToTex(body, mathPlaceholders);

  // Normalize LaTeXML abstract headings so Abstract becomes a clean section heading.
  body = body.replace(
    /<h6\b[^>]*class\s*=\s*["'][^"']*\bltx_title_abstract\b[^"']*["'][^>]*>([\s\S]*?)<\/h6>/gi,
    "\n## $1\n",
  );

  body = body
    .replace(/<(script|style|noscript|svg|object|nav|header|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, "\n")
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_m, inner: string) => `\n# ${inner.replace(/<br\s*\/?>/gi, " ")}\n`)
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_m, inner: string) => `\n## ${inner.replace(/<br\s*\/?>/gi, " ")}\n`)
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_m, inner: string) => `\n### ${inner.replace(/<br\s*\/?>/gi, " ")}\n`)
    .replace(/<h[4-6][^>]*>([\s\S]*?)<\/h[4-6]>/gi, (_m, inner: string) => `\n#### ${inner.replace(/<br\s*\/?>/gi, " ")}\n`)
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, "\n```\n$1\n```\n")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<(p|div|section|br|tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  const restored = decodeHtmlEntities(body).replace(
    /@@MELLON_MATH_(\d+)@@/g,
    (_m, idx: string) => mathPlaceholders[Number(idx)] ?? "",
  );

  const cleaned = restored
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, markdown: cleaned, ...(metadata ? { metadata } : {}) };
}

function stableSectionHash(input: string): string {
  // Deterministic 32-bit FNV-1a hash (browser- and server-safe, no node:crypto needed).
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Splits a Markdown/prose document or source code file into anchored sections
 * suitable for inline mnemonic checkpoints.
 */
export function splitDocumentIntoSections(
  content: string,
  options: { sourceLabel: string; language?: string },
): ReaderSection[] {
  const normalized = content.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const codeMode = isCodeLanguage(options.language);

  if (codeMode) {
    const sections: ReaderSection[] = [];
    const targetChunk = 50;
    let start = 0;
    let idx = 1;
    while (start < lines.length) {
      let end = Math.min(lines.length, start + targetChunk);
      // Prefer breaking on a blank line or top-level declaration nearby.
      if (end < lines.length) {
        for (let probe = end; probe >= Math.max(start + 20, end - 12); probe--) {
          const line = lines[probe] ?? "";
          if (line.trim() === "" || /^(export\s+)?(function|class|const|interface|type|def|fn|pub|struct)\b/.test(line)) {
            end = probe;
            break;
          }
        }
      }
      const chunkLines = lines.slice(start, end);
      const firstMeaningful =
        chunkLines.find((l) => /^(export\s+)?(async\s+)?(function|class|const|interface|type|def|fn|pub|struct)\b/.test(l.trim()))?.trim() ??
        chunkLines.find((l) => l.trim().length > 0)?.trim() ??
        `Lines ${start + 1}–${end}`;

      sections.push({
        id: `sec-${idx}`,
        anchor: `${options.sourceLabel}:L${start + 1}-L${end}`,
        heading: firstMeaningful.slice(0, 78),
        content: chunkLines.join("\n"),
        lineStart: start + 1,
        lineEnd: end,
        isCode: true,
      });
      start = end;
      idx += 1;
    }
    return sections;
  }

  // Prose / Markdown: split on Markdown headings.
  const sections: ReaderSection[] = [];
  const usedIds = new Set<string>();
  const makeSectionId = (heading: string, body: string) => {
    const base = `sec-v2-${stableSectionHash(`${heading.toLowerCase()}:${body.slice(0, 160)}`)}`;
    let id = base;
    let n = 2;
    while (usedIds.has(id)) {
      id = `${base}-${n++}`;
    }
    usedIds.add(id);
    return id;
  };
  let currentHeading = options.sourceLabel;
  let currentStart = 1;
  let buffer: string[] = [];

  const flush = (endLine: number) => {
    const body = buffer.join("\n").trim();
    if (!body) return;
    const idx = sections.length + 1;
    sections.push({
      id: makeSectionId(currentHeading, body),
      anchor: `§${idx}`,
      heading: currentHeading.slice(0, 96),
      content: body,
      lineStart: currentStart,
      lineEnd: endLine,
      isCode: false,
    });
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const headingMatch = line.match(/^#{1,4}\s+(.+?)\s*#*$/);
    if (headingMatch) {
      flush(i);
      currentHeading = headingMatch[1].trim();
      currentStart = i + 1;
    } else {
      buffer.push(line);
      // Avoid giant unbroken chunks without headings.
      if (buffer.length >= 45 && line.trim() === "") {
        flush(i + 1);
        currentStart = i + 2;
      }
    }
  }
  flush(lines.length);

  if (sections.length === 0 && normalized.trim()) {
    sections.push({
      id: "sec-1",
      anchor: "§1",
      heading: options.sourceLabel,
      content: normalized.trim(),
      lineStart: 1,
      lineEnd: lines.length,
      isCode: false,
    });
  }

  return sections.slice(0, 80);
}

export interface AuditTopicCluster {
  id: string;
  topic: string;
  threadCount: number;
  questionCount: number;
  sampleQuestions: string[];
  suggestedPrompt: string;
  isPhrase?: boolean;
}

export interface AiHistoryAuditReport {
  sourceFormat: "chatgpt" | "claude" | "generic";
  totalThreads: number;
  totalUserMessages: number;
  clusters: AuditTopicCluster[];
}

const AUDIT_STOPWORDS = new Set([
  "about", "after", "again", "against", "all", "almost", "already", "also", "always", "and",
  "another", "answer", "any", "anything", "are", "around", "ask", "asking", "because", "before",
  "being", "between", "build", "but", "can", "cannot", "change", "chat", "chats", "check",
  "claude", "chatgpt", "code", "compare", "could", "create", "currently", "debug", "define",
  "describe", "did", "difference", "different", "does", "doing", "dont", "error", "example",
  "examples", "explain", "explained", "explaining", "feature", "file", "files", "first",
  "following", "for", "found", "from", "get", "getting", "give", "going", "good", "great",
  "had", "happen", "happened", "happening", "happens", "has", "have", "having", "help", "here",
  "how", "however", "implement", "instead", "into", "issue", "its", "just", "keep", "know",
  "let", "like", "line", "lines", "look", "looking", "make", "making", "maybe", "mean", "means",
  "message", "messages", "might", "more", "most", "much", "must", "need", "needs", "never",
  "new", "next", "not", "now", "off", "old", "one", "only", "other", "our", "out", "over",
  "part", "please", "point", "possible", "prevent", "prevented", "preventing", "problem",
  "project", "prompt", "prompts", "put", "question", "questions", "quick", "really", "right",
  "run", "running", "same", "say", "script", "see", "seems", "session", "sessions", "set",
  "should", "show", "simple", "since", "some", "something", "still", "sure", "take", "tell",
  "test", "testing", "than", "thank", "thanks", "that", "the", "their", "them", "then", "there",
  "these", "they", "thing", "things", "think", "this", "those", "though", "thread", "threads",
  "through", "time", "topic", "topics", "try", "trying", "two", "understand", "update", "use",
  "used", "using", "value", "versus", "very", "want", "was", "way", "were", "what", "when",
  "where", "which", "while", "who", "why", "will", "with", "without", "work", "working", "works",
  "would", "write", "wrong", "you", "your",
]);

interface ExtractedThread {
  title: string;
  userMessages: string[];
}

function extractThreadsFromExport(raw: unknown): {
  format: "chatgpt" | "claude" | "generic";
  threads: ExtractedThread[];
} {
  const threads: ExtractedThread[] = [];
  if (!Array.isArray(raw)) {
    return { format: "generic", threads };
  }

  let detected: "chatgpt" | "claude" | "generic" = "generic";
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;

    // ChatGPT conversations.json format: { title, mapping: { [id]: { message: { author: { role }, content: { parts } } } } }
    if (obj.mapping && typeof obj.mapping === "object") {
      detected = "chatgpt";
      const msgs: string[] = [];
      for (const node of Object.values(obj.mapping as Record<string, unknown>)) {
        if (!node || typeof node !== "object") continue;
        const msg = (node as Record<string, unknown>).message as Record<string, unknown> | undefined;
        const author = msg?.author as Record<string, unknown> | undefined;
        if (author?.role !== "user") continue;
        const content = msg?.content as Record<string, unknown> | undefined;
        const parts = Array.isArray(content?.parts) ? content.parts : [];
        const text = parts.filter((p): p is string => typeof p === "string").join("\n").trim();
        if (text.length >= 10) msgs.push(text);
      }
      if (msgs.length > 0) {
        threads.push({
          title: typeof obj.title === "string" ? obj.title : msgs[0].slice(0, 60),
          userMessages: msgs,
        });
      }
      continue;
    }

    // Claude export format: { name, chat_messages: [{ sender: "human", text }] }
    if (Array.isArray(obj.chat_messages)) {
      detected = "claude";
      const msgs: string[] = [];
      for (const m of obj.chat_messages) {
        if (!m || typeof m !== "object") continue;
        const rec = m as Record<string, unknown>;
        if (rec.sender !== "human" && rec.role !== "user") continue;
        const text = typeof rec.text === "string" ? rec.text.trim() : "";
        if (text.length >= 10) msgs.push(text);
      }
      if (msgs.length > 0) {
        threads.push({
          title: typeof obj.name === "string" ? obj.name : msgs[0].slice(0, 60),
          userMessages: msgs,
        });
      }
      continue;
    }

    // Generic [{ title, messages: [{ role: "user", content }] }]
    if (Array.isArray(obj.messages)) {
      const msgs: string[] = [];
      for (const m of obj.messages) {
        if (!m || typeof m !== "object") continue;
        const rec = m as Record<string, unknown>;
        if (rec.role !== "user") continue;
        const text = typeof rec.content === "string" ? rec.content.trim() : "";
        if (text.length >= 10) msgs.push(text);
      }
      if (msgs.length > 0) {
        threads.push({
          title: typeof obj.title === "string" ? obj.title : msgs[0].slice(0, 60),
          userMessages: msgs,
        });
      }
    }
  }

  return { format: detected, threads };
}

function extractCandidateTermsFromMessage(text: string): { phrases: string[]; unigrams: string[] } {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .toLowerCase();

  const phrases: string[] = [];
  const unigrams: string[] = [];
  // Split into clauses so phrases never bridge punctuation boundaries.
  const clauses = cleaned.split(/[.!?;:\n,()[\]{}]+/);
  for (const clause of clauses) {
    const rawTokens = clause.match(/[a-z][a-z0-9+#._-]{1,28}/g) ?? [];
    const runs: string[][] = [];
    let currentRun: string[] = [];
    for (const tok of rawTokens) {
      const norm = tok.replace(/^[._-]+|[._-]+$/g, "");
      const isContent = norm.length >= 3 && !AUDIT_STOPWORDS.has(norm) && !/^\d+$/.test(norm);
      if (isContent) {
        currentRun.push(norm);
        unigrams.push(norm);
      } else if (currentRun.length > 0) {
        runs.push(currentRun);
        currentRun = [];
      }
    }
    if (currentRun.length > 0) runs.push(currentRun);

    for (const run of runs) {
      for (let i = 0; i < run.length; i++) {
        if (i + 1 < run.length) phrases.push(`${run[i]} ${run[i + 1]}`);
        if (i + 2 < run.length) phrases.push(`${run[i]} ${run[i + 1]} ${run[i + 2]}`);
      }
    }
  }

  return { phrases, unigrams };
}

/**
 * Analyzes an exported ChatGPT/Claude `conversations.json` locally and surfaces
 * technical topics and phrases the learner repeatedly asked AI about across separate threads.
 */
export function analyzeAiExportHistory(rawJson: string): AiHistoryAuditReport {
  const parsed = JSON.parse(rawJson) as unknown;
  const { format, threads } = extractThreadsFromExport(parsed);

  type StatEntry = {
    isPhrase: boolean;
    threadIndices: Set<number>;
    promptKeys: Set<string>;
    samples: string[];
  };

  const termStats = new Map<string, StatEntry>();
  const recordTerm = (
    term: string,
    isPhrase: boolean,
    threadIdx: number,
    promptKey: string,
    sample: string,
  ) => {
    let entry = termStats.get(term);
    if (!entry) {
      entry = { isPhrase, threadIndices: new Set(), promptKeys: new Set(), samples: [] };
      termStats.set(term, entry);
    }
    entry.threadIndices.add(threadIdx);
    const isNewPrompt = !entry.promptKeys.has(promptKey);
    entry.promptKeys.add(promptKey);
    if (isNewPrompt && entry.samples.length < 3 && sample) {
      entry.samples.push(sample);
    }
  };

  let totalUserMessages = 0;
  threads.forEach((thread, threadIdx) => {
    totalUserMessages += thread.userMessages.length;
    thread.userMessages.forEach((msg, msgIdx) => {
      const promptKey = `${threadIdx}:${msgIdx}`;
      const cleanSample = msg.replace(/\s+/g, " ").trim().slice(0, 140);
      const { phrases, unigrams } = extractCandidateTermsFromMessage(msg);
      for (const phrase of new Set(phrases)) {
        recordTerm(phrase, true, threadIdx, promptKey, cleanSample);
      }
      for (const uni of new Set(unigrams)) {
        recordTerm(uni, false, threadIdx, promptKey, cleanSample);
      }
    });
  });

  // Keep only topics recurring across >= 2 distinct threads (or >= 4 distinct prompts).
  const qualifying = Array.from(termStats.entries()).filter(
    ([, s]) => s.threadIndices.size >= 2 || s.promptKeys.size >= 4,
  );

  // Rank phrases ahead of equivalent unigrams, then suppress constituent unigrams
  // (or sub-phrases) whose prompts are already covered by a stronger kept phrase.
  const score = (s: StatEntry) =>
    s.threadIndices.size * 4 + s.promptKeys.size * 2 + (s.isPhrase ? 3 : 0);

  qualifying.sort((a, b) => score(b[1]) - score(a[1]));

  const kept: Array<[string, StatEntry]> = [];
  for (const [term, stats] of qualifying) {
    const coveredByStrongerPhrase = kept.some(([keptTerm, keptStats]) => {
      if (!keptStats.isPhrase || keptTerm === term) return false;
      const keptWords = keptTerm.split(" ");
      const termWords = term.split(" ");
      const isSubTerm = termWords.every((w) => keptWords.includes(w));
      if (!isSubTerm) return false;
      let shared = 0;
      for (const pk of stats.promptKeys) {
        if (keptStats.promptKeys.has(pk)) shared += 1;
      }
      return shared >= Math.ceil(stats.promptKeys.size * 0.7);
    });
    if (coveredByStrongerPhrase) continue;
    kept.push([term, stats]);
    if (kept.length >= 16) break;
  }

  const usedIds = new Set<string>();
  const clusters: AuditTopicCluster[] = kept.map(([term, stats]) => {
    const label = term.charAt(0).toUpperCase() + term.slice(1);
    const baseSlug =
      term
        .replace(/\+\+/g, "-plus-plus")
        .replace(/\+/g, "-plus")
        .replace(/#/g, "-sharp")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "topic";
    let id = baseSlug;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseSlug}-${suffix++}`;
    }
    usedIds.add(id);
    return {
      id,
      topic: label,
      threadCount: stats.threadIndices.size,
      questionCount: stats.promptKeys.size,
      sampleQuestions: stats.samples,
      isPhrase: stats.isPhrase,
      suggestedPrompt: `You asked AI about "${label}" across ${stats.threadIndices.size} separate sessions. Without looking anything up, explain its core invariant and one edge case that breaks it.`,
    };
  });

  return {
    sourceFormat: format,
    totalThreads: threads.length,
    totalUserMessages,
    clusters,
  };
}
