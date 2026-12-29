import { visibleAnswerMarkdown } from "@/lib/answer-markdown";
import type { LocalDb } from "./local-db";

export type SearchHitKind = "track" | "turn" | "note" | "concept";

export interface SearchHit {
  kind: SearchHitKind;
  id: string;
  trackId?: string;
  turnId?: string;
  title: string;
  snippet: string;
  /** Filesystem path for notes, or node id for concepts. */
  path?: string;
}

interface FtsTurnLike {
  id: string;
  prompt?: unknown;
  answerMarkdown?: unknown;
  [key: string]: unknown;
}

const ftsAvailability = new WeakMap<LocalDb, boolean>();

/** Returns true when the FTS5 `search_fts` virtual table exists in this DB. */
export function isFtsAvailable(db: LocalDb): boolean {
  const cached = ftsAvailability.get(db);
  if (cached !== undefined) return cached;
  let available = false;
  try {
    const row = db.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'search_fts'",
    );
    available = Boolean(row);
  } catch {
    available = false;
  }
  ftsAvailability.set(db, available);
  return available;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function compactBody(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-zA-Z0-9_-]*\n?/g, " "))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20_000);
}

function deleteWhere(db: LocalDb, whereSql: string, params: (string | number | null)[]): void {
  if (!isFtsAvailable(db)) return;
  try {
    db.run(`DELETE FROM search_fts WHERE ${whereSql}`, params);
  } catch {
    // Search index maintenance must never break workspace persistence.
  }
}

function insertRow(
  db: LocalDb,
  kind: SearchHitKind,
  refId: string,
  trackId: string | null,
  title: string,
  body: string,
): void {
  if (!isFtsAvailable(db)) return;
  try {
    db.run(
      `INSERT INTO search_fts (kind, ref_id, track_id, title, body) VALUES (?, ?, ?, ?, ?)`,
      [kind, refId, trackId, title.slice(0, 500), body],
    );
  } catch {
    // Search index maintenance must never break workspace persistence.
  }
}

export interface SearchDocument {
  kind: "note" | "concept";
  id: string;
  title: string;
  text: string;
}

export function syncSearchDocuments(db: LocalDb, documents: SearchDocument[]): void {
  if (!isFtsAvailable(db)) return;
  const existing = db.all<{ kind: string; ref_id: string; title: string; body: string }>(
    "SELECT kind, ref_id, title, body FROM search_fts WHERE kind IN ('note', 'concept')",
  );
  const stale = new Map(existing.map((row) => [`${row.kind}:${row.ref_id}`, row]));
  const changes: { document: SearchDocument; body: string; replace: boolean }[] = [];
  for (const document of documents) {
    const key = `${document.kind}:${document.id}`;
    const body = compactBody(document.text);
    const prior = stale.get(key);
    stale.delete(key);
    if (prior?.title === document.title.slice(0, 500) && prior.body === body) continue;
    changes.push({ document, body, replace: Boolean(prior) });
  }
  if (!changes.length && !stale.size) return;
  db.transaction(() => {
    for (const { document, body, replace } of changes) {
      if (replace) deleteWhere(db, "kind = ? AND ref_id = ?", [document.kind, document.id]);
      insertRow(db, document.kind, document.id, null, document.title, body);
    }
    for (const row of stale.values()) deleteWhere(db, "kind = ? AND ref_id = ?", [row.kind, row.ref_id]);
  });
}

export function ftsDeleteNote(db: LocalDb, notePath: string): void {
  deleteWhere(db, "kind = 'note' AND ref_id = ?", [notePath]);
}

export function ftsIndexTrack(
  db: LocalDb,
  trackId: string,
  title: string,
  extraText = "",
): void {
  deleteWhere(db, "kind = 'track' AND ref_id = ?", [trackId]);
  insertRow(db, "track", trackId, trackId, title, compactBody(extraText || title));
}

export function ftsDeleteTrack(db: LocalDb, trackId: string): void {
  deleteWhere(db, "track_id = ?", [trackId]);
}

export function ftsIndexTurn(db: LocalDb, trackId: string, turn: FtsTurnLike): void {
  ftsDeleteTurn(db, trackId, turn.id);
  const prompt = asText(turn.prompt);
  const answer = visibleAnswerMarkdown(asText(turn.answerMarkdown ?? turn.answer));
  insertRow(
    db,
    "turn",
    turn.id,
    trackId,
    prompt.slice(0, 500) || "Untitled turn",
    compactBody(`${prompt}\n${answer}`),
  );
}

export function ftsDeleteTurn(db: LocalDb, trackId: string, turnId: string): void {
  deleteWhere(db, "kind = 'turn' AND track_id = ? AND ref_id = ?", [trackId, turnId]);
}

const indexedDatabases = new WeakSet<LocalDb>();

/** Backfills indexes introduced after tracks and turns were already persisted. */
export function ensureWorkspaceSearchIndex(db: LocalDb): void {
  if (indexedDatabases.has(db) || !isFtsAvailable(db)) return;
  const ready = db.get("SELECT value FROM app_state WHERE key = 'workspaceSearchVersion' AND value = '2'");
  if (!ready) {
    db.transaction(() => {
      db.run("DELETE FROM search_fts WHERE kind IN ('track', 'turn')");
      for (const track of db.all<{ id: string; title: string }>("SELECT id, title FROM tracks")) {
        ftsIndexTrack(db, track.id, track.title);
      }
      for (const row of db.all<{ track_id: string; id: string; data: string }>(
        "SELECT track_id, id, data FROM turns",
      )) {
        const turn = JSON.parse(row.data) as FtsTurnLike;
        ftsIndexTurn(db, row.track_id, { ...turn, id: row.id });
      }
      db.run(
        `INSERT INTO app_state (key, value, updated_at) VALUES ('workspaceSearchVersion', '2', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [new Date().toISOString()],
      );
    });
  }
  indexedDatabases.add(db);
}

/** Builds a safe FTS5 MATCH expression from free-form user input. */
export function buildFtsMatchQuery(raw: string): string {
  // Split on punctuation (e.g. hyphens, dots) into separate prefix terms so
  // hyphenated queries match text tokenized the same way by unicode61.
  const terms = raw
    .trim()
    .split(/[^\p{L}\p{N}_]+/u)
    .map((term) => term.trim())
    .filter(Boolean)
    .slice(0, 8);
  if (terms.length === 0) return "";
  return terms.map((term) => `"${term.replace(/"/g, '""')}"*`).join(" ");
}

function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function makeSnippet(text: string, needle: string, maxLength = 180): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  const idx = needle ? lower.indexOf(needle.toLowerCase()) : -1;
  if (idx < 0) return flat.slice(0, maxLength);
  const start = Math.max(0, idx - 50);
  const snippet = flat.slice(start, start + maxLength);
  return `${start > 0 ? "…" : ""}${snippet}${start + maxLength < flat.length ? "…" : ""}`;
}

function searchWorkspaceLike(db: LocalDb, rawQuery: string, limit: number): SearchHit[] {
  const pattern = `%${escapeLike(rawQuery)}%`;
  const needle = rawQuery.toLowerCase();
  const hits: SearchHit[] = [];

  const tracks = db.all<{ id: string; title: string; data: string }>(
    `SELECT id, title, data FROM tracks
      WHERE title LIKE ? ESCAPE '\\' OR data LIKE ? ESCAPE '\\'
      ORDER BY updated_at DESC LIMIT ?`,
    [pattern, pattern, limit],
  );
  for (const track of tracks) {
    let title = track.title;
    let updatedAt = "";
    try {
      const parsed = JSON.parse(track.data) as Record<string, unknown>;
      if (typeof parsed.title === "string" && parsed.title) title = parsed.title;
      if (typeof parsed.updatedAt === "string") updatedAt = parsed.updatedAt;
    } catch {
      // keep indexed title
    }
    hits.push({
      kind: "track",
      id: track.id,
      trackId: track.id,
      title,
      snippet: makeSnippet(track.data, rawQuery),
      path: updatedAt || undefined,
    });
  }

  if (hits.length >= limit) return hits;

  const titleByTrack = new Map<string, string>();
  const trackRows = db.all<{ id: string; title: string }>("SELECT id, title FROM tracks");
  for (const row of trackRows) titleByTrack.set(row.id, row.title);
  for (let offset = 0; hits.length < limit; offset += limit) {
    const turns = db.all<{ track_id: string; id: string; data: string }>(
      `SELECT track_id, id, data FROM turns
        WHERE data LIKE ? ESCAPE '\\'
        ORDER BY created_at DESC, track_id, id LIMIT ? OFFSET ?`,
      [pattern, limit, offset],
    );
    for (const turnRow of turns) {
      let prompt = "";
      let answer = "";
      try {
        const parsed = JSON.parse(turnRow.data) as Record<string, unknown>;
        if (typeof parsed.prompt === "string") prompt = parsed.prompt;
        if (typeof parsed.answerMarkdown === "string") answer = parsed.answerMarkdown;
        else if (typeof parsed.answer === "string") answer = parsed.answer;
      } catch {
        // ignore malformed rows
      }
      const visibleText = `${prompt} ${visibleAnswerMarkdown(answer)}`;
      if (!visibleText.toLowerCase().includes(needle)) continue;
      hits.push({
        kind: "turn",
        id: turnRow.id,
        trackId: turnRow.track_id,
        turnId: turnRow.id,
        title: titleByTrack.get(turnRow.track_id) || prompt.slice(0, 80) || "Untitled track",
        snippet: makeSnippet(visibleText, rawQuery),
      });
      if (hits.length >= limit) break;
    }
    if (turns.length < limit) break;
  }

  return hits;
}

/**
 * Searches indexed tracks and turns. Uses FTS5 when available and falls back
 * to a LIKE scan on older DBs or SQLite builds without FTS5.
 */
export function searchWorkspaceFts(db: LocalDb, rawQuery: string, limit = 20): SearchHit[] {
  const query = rawQuery.trim();
  if (!query) return [];
  const max = Math.max(1, Math.min(limit, 50));

  if (isFtsAvailable(db)) {
    const match = buildFtsMatchQuery(query);
    if (match) {
      try {
        const rows = db.all<{
          kind: string;
          ref_id: string;
          track_id: string;
          title: string;
          snippet: string;
        }>(
          `SELECT kind, ref_id, track_id, title,
                  snippet(search_fts, 4, '[', ']', '…', 14) AS snippet
             FROM search_fts
            WHERE search_fts MATCH ?
            ORDER BY bm25(search_fts, 0, 0, 0, 4.0, 1.0)
            LIMIT ?`,
          [match, max],
        );
        return rows.map((row): SearchHit => {
          if (row.kind === "concept" || row.kind === "note") {
            return { kind: row.kind, id: row.ref_id, title: row.title, snippet: row.snippet, path: row.ref_id };
          }
          return row.kind === "track"
            ? {
                kind: "track" as const,
                id: row.ref_id,
                trackId: row.ref_id,
                title: row.title,
                snippet: row.snippet,
              }
            : {
                kind: "turn" as const,
                id: row.ref_id,
                trackId: row.track_id,
                turnId: row.ref_id,
                title: row.title,
                snippet: row.snippet,
              };
        });
      } catch {
        // Malformed MATCH or missing extension: fall through to LIKE scan.
      }
    }
  }

  try {
    return searchWorkspaceLike(db, query, max);
  } catch {
    return [];
  }
}
