export interface ReaderSection {
  id: string;
  anchor: string;
  heading: string;
  content: string;
  lineStart?: number;
  lineEnd?: number;
  isCode: boolean;
}

export interface ReaderDocument {
  id: string;
  title: string;
  sourceLabel: string;
  kind: "file" | "url" | "paste";
  language?: string;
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

/**
 * Blocks loopback, link-local, RFC1918, CGNAT, ULA, and IPv4-mapped IPv6 targets
 * (both dotted and hex-normalized forms from `new URL()`).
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

  // IPv4-mapped IPv6 in dotted (::ffff:127.0.0.1) or hex (::ffff:7f00:1) form
  const mappedDotted = lower.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mappedDotted) {
    return isPrivateIpv4Tuple(mappedDotted[1].split(".").map(Number));
  }
  const mappedHex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateIpv4Tuple([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]);
  }

  // IPv6 loopback expanded (0:0:0:0:0:0:0:1), unspecified, ULA (fc00::/7), link-local (fe80::/10)
  if (lower.includes(":")) {
    if (/^(?:0+:){6,7}0*[01]$/.test(lower)) return true;
    if (/^f[cd][0-9a-f]{0,2}:/i.test(lower)) return true;
    if (/^fe[89ab][0-9a-f]:/i.test(lower)) return true;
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

/**
 * Strips scripts/styles/nav and extracts readable heading + paragraph text from HTML.
 */
export function htmlToReadableMarkdown(html: string): { title: string; markdown: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const decode = (s: string) =>
    s
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'");

  const title = decode((titleMatch?.[1] || "Web Article").replace(/<[^>]+>/g, "")).trim();

  // Focus on <article> or <main> if present.
  const mainMatch =
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ??
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i) ??
    html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  let body = mainMatch?.[1] ?? html;

  body = body
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, "\n")
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "\n# $1\n")
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "\n## $1\n")
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "\n### $1\n")
    .replace(/<h[4-6][^>]*>([\s\S]*?)<\/h[4-6]>/gi, "\n#### $1\n")
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, "\n```\n$1\n```\n")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<(p|div|section|br|tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  const cleaned = decode(body)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, markdown: cleaned };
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
  let currentHeading = options.sourceLabel;
  let currentStart = 1;
  let buffer: string[] = [];

  const flush = (endLine: number) => {
    const body = buffer.join("\n").trim();
    if (!body) return;
    const idx = sections.length + 1;
    sections.push({
      id: `sec-${idx}`,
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

/* --------------- ChatGPT / Claude "What Did I Forget?" Audit --------------- */

export interface AuditTopicCluster {
  id: string;
  topic: string;
  threadCount: number;
  questionCount: number;
  sampleQuestions: string[];
  suggestedPrompt: string;
}

export interface AiHistoryAuditReport {
  sourceFormat: "chatgpt" | "claude" | "generic";
  totalThreads: number;
  totalUserMessages: number;
  clusters: AuditTopicCluster[];
}

const AUDIT_STOPWORDS = new Set([
  "about", "after", "again", "against", "almost", "already", "also", "always", "another",
  "answer", "anything", "around", "asking", "because", "before", "being", "between", "build",
  "cannot", "change", "check", "claude", "chatgpt", "code", "could", "create", "currently",
  "debug", "difference", "different", "does", "doing", "dont", "error", "example", "explain",
  "feature", "file", "files", "first", "following", "found", "from", "getting", "give", "going",
  "good", "great", "have", "having", "help", "here", "however", "implement", "instead", "into",
  "issue", "just", "keep", "know", "like", "line", "lines", "look", "looking", "make", "making",
  "maybe", "mean", "means", "might", "more", "most", "much", "must", "need", "needs", "never",
  "next", "only", "other", "over", "part", "please", "point", "possible", "problem", "project",
  "question", "quick", "really", "right", "running", "same", "script", "seems", "should", "show",
  "simple", "since", "some", "something", "still", "sure", "take", "tell", "than", "thank",
  "thanks", "that", "their", "them", "then", "there", "these", "they", "thing", "things", "think",
  "this", "those", "though", "through", "time", "trying", "understand", "update", "using", "value",
  "very", "want", "what", "when", "where", "which", "while", "will", "with", "without", "work",
  "working", "works", "would", "write", "wrong", "your",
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

function extractTechnicalTerms(text: string): string[] {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .toLowerCase();
  const tokens = cleaned.match(/[a-z][a-z0-9+#._-]{2,28}/g) ?? [];
  const terms: string[] = [];
  for (const tok of tokens) {
    const norm = tok.replace(/^[._-]+|[._-]+$/g, "");
    if (norm.length < 3 || AUDIT_STOPWORDS.has(norm) || /^\d+$/.test(norm)) continue;
    terms.push(norm);
  }
  return terms;
}

/**
 * Analyzes an exported ChatGPT/Claude `conversations.json` locally and surfaces
 * technical topics the learner repeatedly asked AI about across separate threads.
 */
export function analyzeAiExportHistory(rawJson: string): AiHistoryAuditReport {
  const parsed = JSON.parse(rawJson) as unknown;
  const { format, threads } = extractThreadsFromExport(parsed);

  const termStats = new Map<
    string,
    { threadIndices: Set<number>; count: number; samples: string[] }
  >();

  let totalUserMessages = 0;
  threads.forEach((thread, threadIdx) => {
    totalUserMessages += thread.userMessages.length;
    const seenInThread = new Set<string>();
    const combinedText = `${thread.title}\n${thread.userMessages.join("\n")}`;
    const terms = extractTechnicalTerms(combinedText);

    for (const term of terms) {
      let entry = termStats.get(term);
      if (!entry) {
        entry = { threadIndices: new Set(), count: 0, samples: [] };
        termStats.set(term, entry);
      }
      entry.count += 1;
      if (!seenInThread.has(term)) {
        seenInThread.add(term);
        entry.threadIndices.add(threadIdx);
        const matchMsg =
          thread.userMessages.find((m) => m.toLowerCase().includes(term)) ?? thread.title;
        const cleanSample = matchMsg.replace(/\s+/g, " ").trim().slice(0, 140);
        if (entry.samples.length < 3 && cleanSample) {
          entry.samples.push(cleanSample);
        }
      }
    }
  });

  const ranked = Array.from(termStats.entries())
    .filter(([, s]) => s.threadIndices.size >= 2 || s.count >= 4)
    .sort(
      (a, b) =>
        b[1].threadIndices.size * 3 + b[1].count - (a[1].threadIndices.size * 3 + a[1].count),
    )
    .slice(0, 16);

  const usedIds = new Set<string>();
  const clusters: AuditTopicCluster[] = ranked.map(([term, stats]) => {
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
      questionCount: stats.count,
      sampleQuestions: stats.samples,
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
