import fs from "node:fs";
import path from "node:path";
import { getMellonHome } from "./backup";
import { getLocalDatabase } from "./local-db";
import { listRegisteredProjectPaths } from "./project-registry";
import { ensureWorkspaceSearchIndex, isFtsAvailable, searchWorkspaceFts, syncSearchDocuments, type SearchDocument, type SearchHit } from "./search-fts";

export type { SearchHit } from "./search-fts";

const MAX_NOTE_BYTES = 512 * 1024;
const MAX_NOTES_PER_DIR = 100;

interface ConceptNodeLike {
  id?: unknown;
  label?: unknown;
  summary?: unknown;
  mastery?: unknown;
}

function queryTokens(raw: string): string[] {
  return raw
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .slice(0, 8);
}

function matchesAllTokens(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return false;
  const lower = haystack.toLowerCase();
  return tokens.every((token) => lower.includes(token));
}

function excerptAround(text: string, tokens: string[], maxLength = 180): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const lower = flat.toLowerCase();
  let idx = -1;
  for (const token of tokens) {
    idx = lower.indexOf(token);
    if (idx >= 0) break;
  }
  if (idx < 0) return flat.slice(0, maxLength);
  const start = Math.max(0, idx - 50);
  const slice = flat.slice(start, start + maxLength);
  return `${start > 0 ? "…" : ""}${slice}${start + maxLength < flat.length ? "…" : ""}`;
}

function extractNoteTitle(fileName: string, content: string): string {
  const fmTitle = content.match(/^title:\s*(.+)$/m)?.[1]?.trim();
  if (fmTitle) return fmTitle;
  const heading = content.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (heading) return heading;
  return fileName.replace(/\.md$/i, "");
}

export interface NotesSearchOptions {
  homeDir?: string;
  projectPaths?: string[];
  limit?: number;
}

/** Scans global `~/.mellon/notes` and registered project `.mellon/notes` dirs. */
export function searchNotes(rawQuery: string, options: NotesSearchOptions = {}): SearchHit[] {
  const tokens = queryTokens(rawQuery);
  if (tokens.length === 0) return [];
  const limit = Math.max(1, Math.min(options.limit ?? 20, 50));
  return enumerateNotes(options)
    .filter(({ title, text }) => matchesAllTokens(`${title}\n${text}`, tokens))
    .slice(0, limit)
    .map(({ id, title, text }) => ({
      kind: "note", id, title, path: id, snippet: excerptAround(text, tokens),
    }));
}

const noteCache = new Map<string, { modified: number; size: number; document: SearchDocument }>();

function enumerateNotes(options: NotesSearchOptions): SearchDocument[] {
  const homeDir = options.homeDir ?? getMellonHome();
  const projectPaths = options.projectPaths ?? listRegisteredProjectPaths();

  const dirs = new Set<string>();
  dirs.add(path.join(homeDir, "notes"));
  for (const projectPath of projectPaths) {
    if (!projectPath) continue;
    dirs.add(path.join(path.resolve(projectPath), ".mellon", "notes"));
  }

  const hits: SearchDocument[] = [];
  for (const dir of dirs) {
    let entries: fs.Dirent[];
    try {
      if (!fs.existsSync(dir)) continue;
      entries = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".md"))
        .slice(0, MAX_NOTES_PER_DIR);
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > MAX_NOTE_BYTES) continue;
        const cached = noteCache.get(fullPath);
        if (cached?.modified === stat.mtimeMs && cached.size === stat.size) {
          hits.push(cached.document);
          continue;
        }
        const content = fs.readFileSync(fullPath, "utf8");
        const document: SearchDocument = {
          kind: "note", id: fullPath, title: extractNoteTitle(entry.name, content),
          text: `${entry.name}\n${content}`,
        };
        if (noteCache.size >= 500) noteCache.clear();
        noteCache.set(fullPath, { modified: stat.mtimeMs, size: stat.size, document });
        hits.push(document);
      } catch {
        // skip unreadable note
      }
    }
  }
  return hits;
}

export interface ConceptSearchOptions {
  homeDir?: string;
  limit?: number;
}

/** Searches concept nodes stored in `~/.mellon/knowledge-graph.json`. */
export function searchConcepts(
  rawQuery: string,
  options: ConceptSearchOptions = {},
): SearchHit[] {
  const tokens = queryTokens(rawQuery);
  if (tokens.length === 0) return [];
  const limit = Math.max(1, Math.min(options.limit ?? 20, 50));
  return enumerateConcepts(options)
    .filter(({ title, text }) => matchesAllTokens(`${title}\n${text}`, tokens))
    .slice(0, limit)
    .map(({ id, title, text }) => ({ kind: "concept", id, title, path: id, snippet: text }));
}

const conceptCache = new Map<string, { modified: number; size: number; documents: SearchDocument[] }>();

function enumerateConcepts(options: ConceptSearchOptions): SearchDocument[] {
  const homeDir = options.homeDir ?? getMellonHome();
  const graphPath = path.join(homeDir, "knowledge-graph.json");

  let nodes: ConceptNodeLike[] = [];
  let mtimeMs = 0;
  let size = 0;
  try {
    const stat = fs.statSync(graphPath);
    mtimeMs = stat.mtimeMs;
    size = stat.size;
    const cached = conceptCache.get(graphPath);
    if (cached && cached.modified === mtimeMs && cached.size === size) {
      return cached.documents;
    }
    const parsed = JSON.parse(fs.readFileSync(graphPath, "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const rawNodes = (parsed as { nodes?: unknown }).nodes;
      if (Array.isArray(rawNodes)) nodes = rawNodes as ConceptNodeLike[];
    }
  } catch {
    conceptCache.delete(graphPath);
    return [];
  }

  const hits: SearchDocument[] = [];
  for (const node of nodes) {
    const label = typeof node.label === "string" ? node.label : "";
    const summary = typeof node.summary === "string" ? node.summary : "";
    const id =
      typeof node.id === "string" && node.id
        ? node.id
        : label
          ? label.toLowerCase().replace(/[^a-z0-9]+/g, "-")
          : "";
    if (!label && !summary) continue;
    const mastery = typeof node.mastery === "string" ? node.mastery : "";
    hits.push({
      kind: "concept",
      id: id || label,
      title: label || summary.slice(0, 60),
      text: mastery ? `${summary} (${mastery})`.trim() : summary,
    });
  }
  if (conceptCache.size >= 32) conceptCache.clear();
  conceptCache.set(graphPath, { modified: mtimeMs, size, documents: hits });
  return hits;
}

export interface SearchEverythingOptions {
  limit?: number;
  homeDir?: string;
  projectPaths?: string[];
}

const lastDocSync = new WeakMap<object, { at: number; projectsKey: string }>();
const DOC_SYNC_TTL_MS = 2_000;

/**
 * Sync file-backed notes and concepts before querying one ranked SQLite index.
 * Keep the existing scans as a fallback when SQLite or FTS5 is unavailable.
 */
export async function searchEverything(
  rawQuery: string,
  options: SearchEverythingOptions = {},
): Promise<SearchHit[]> {
  const query = rawQuery.trim();
  if (!query) return [];
  const limit = Math.max(1, Math.min(options.limit ?? 20, 50));
  const hits: SearchHit[] = [];

  try {
    const db = await getLocalDatabase();
    if (isFtsAvailable(db)) {
      ensureWorkspaceSearchIndex(db);
      const hasExplicitScope = Boolean(options.homeDir || options.projectPaths);
      const projectsKey = (options.projectPaths ?? listRegisteredProjectPaths()).join("\0");
      const prev = lastDocSync.get(db);
      const now = Date.now();
      if (
        hasExplicitScope ||
        !prev ||
        prev.projectsKey !== projectsKey ||
        now - prev.at >= DOC_SYNC_TTL_MS
      ) {
        syncSearchDocuments(db, [...enumerateNotes(options), ...enumerateConcepts(options)]);
        if (!hasExplicitScope) lastDocSync.set(db, { at: now, projectsKey });
      }
      return searchWorkspaceFts(db, query, limit);
    }
    hits.push(...searchWorkspaceFts(db, query, limit));
  } catch {
    // Workspace DB unavailable: still return notes/concepts.
  }
  if (hits.length < limit) {
    hits.push(
      ...searchNotes(query, {
        homeDir: options.homeDir,
        projectPaths: options.projectPaths,
        limit: limit - hits.length,
      }),
    );
  }
  if (hits.length < limit) {
    hits.push(
      ...searchConcepts(query, {
        homeDir: options.homeDir,
        limit: limit - hits.length,
      }),
    );
  }
  return hits.slice(0, limit);
}
