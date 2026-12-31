import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadVersionedJson } from "./store-schema";
import type { LocalDb } from "./local-db";
import { listRegisteredProjectPaths } from "./project-registry";
import {
  applyPendingFtsTurnChanges,
  deriveTurnSearchFields,
  ftsDeleteTrack,
  ftsDeleteTurn,
  ftsIndexTrack,
  ftsIndexTurn,
  readPendingFtsState,
  rememberPendingFtsEmpty,
} from "./search-fts";

const MAX_FTS_DIFF_TURN_BYTES = 262_144;

export interface WorkspaceSession {
  id: string;
  title?: string;
  agentId?: string;
  updatedAt?: string;
  projectId?: string;
  archived?: boolean;
  settled?: boolean;
  snoozedUntil?: string;
  [key: string]: unknown;
}

export interface WorkspaceTurn {
  id: string;
  [key: string]: unknown;
}

export interface WorkspaceSnapshot {
  sessions: WorkspaceSession[];
  turnsByTrack: Record<string, WorkspaceTurn[]>;
  /** Lightweight turn counts per track (populated in lazy-turns mode). */
  turnCountsByTrack?: Record<string, number>;
  /** Track IDs whose turns are present in `turnsByTrack` (populated in lazy-turns mode). */
  loadedTrackIds?: string[];
  drafts: unknown[];
  draftsByTrack: Record<string, string>;
  composerDraft: string;
  activeSessionId?: string;
  selectedModels?: Record<string, string>;
  selectedEfforts?: Record<string, string>;
  showCalibration?: boolean;
  /** Non-FOUC user preferences persisted in SQLite `app_state` (keybinds, lab drafts, reader checks, panel widths). */
  preferences?: Record<string, unknown>;
  updatedAt?: string;
  revision?: string;
  draftRevision?: string;
  expectedRevision?: string | null;
}

export interface WorkspacePatch {
  upsertTrack?: { session: WorkspaceSession; sortOrder?: number };
  deleteTrackId?: string;
  upsertTurn?: { trackId: string; turn: WorkspaceTurn; seq?: number };
  deleteTurn?: { trackId: string; turnId: string };
  setDraft?: { trackId: string; text: string };
  /** Merges keys under `pref:<key>` in SQLite `app_state`. Pass `null` to delete a preference key. */
  preferences?: Record<string, unknown>;
  expectedRevision?: string | null;
}

export function emptyWorkspaceSnapshot(): WorkspaceSnapshot {
  return {
    sessions: [],
    turnsByTrack: {},
    drafts: [],
    draftsByTrack: {},
    composerDraft: "",
  };
}

function parseJsonRecord(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function parseJsonValue<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function parseWorkspaceSession(raw: unknown): WorkspaceSession | null {
  const session = parseJsonRecord(raw);
  if (!session || typeof session.id !== "string" || !session.id) return null;
  return session as WorkspaceSession;
}

export function readTrackTurns(db: LocalDb, trackId: string): WorkspaceTurn[] {
  const turnRows = db.all<{ data: string }>(
    "SELECT data FROM turns WHERE track_id = ? ORDER BY seq ASC",
    [trackId],
  );
  const turns: WorkspaceTurn[] = [];
  for (const row of turnRows) {
    const turn = parseJsonRecord(row.data);
    if (turn && typeof turn.id === "string" && turn.id) {
      turn.rawWireEvents = [];
      turns.push(turn as WorkspaceTurn);
    }
  }
  return turns;
}

export function readWorkspace(
  db: LocalDb,
  options?: { lazyTurns?: boolean },
): WorkspaceSnapshot {
  const lazyTurns = options?.lazyTurns === true;
  const snapshot = emptyWorkspaceSnapshot();
  const trackRows = db.all<{ data: string }>("SELECT data FROM tracks ORDER BY sort_order ASC, id ASC");
  for (const row of trackRows) {
    const session = parseWorkspaceSession(row.data);
    if (session) {
      snapshot.sessions.push(session);
      if (!lazyTurns && !snapshot.turnsByTrack[session.id]) {
        snapshot.turnsByTrack[session.id] = [];
      }
    }
  }
  const trackIds = new Set(snapshot.sessions.map((s) => s.id));

  const draftRows = db.all<{ track_id: string; text: string }>("SELECT track_id, text FROM drafts");
  for (const row of draftRows) {
    if (typeof row.text === "string" && row.text.length > 0) {
      snapshot.draftsByTrack[row.track_id] = row.text;
    }
  }

  const stateRows = db.all<{ key: string; value: string }>("SELECT key, value FROM app_state");
  for (const row of stateRows) {
    switch (row.key) {
      case "drafts":
        snapshot.drafts = parseJsonValue<unknown[]>(row.value, []);
        break;
      case "composerDraft":
        snapshot.composerDraft = parseJsonValue<string>(row.value, "");
        break;
      case "activeSessionId":
        snapshot.activeSessionId = parseJsonValue<string>(row.value, "");
        break;
      case "selectedModels":
        snapshot.selectedModels = parseJsonValue<Record<string, string>>(row.value, {});
        break;
      case "selectedEfforts":
        snapshot.selectedEfforts = parseJsonValue<Record<string, string>>(row.value, {});
        break;
      case "showCalibration":
        snapshot.showCalibration = parseJsonValue<boolean>(row.value, true);
        break;
      case "revision":
        snapshot.revision = parseJsonValue<string | undefined>(row.value, undefined);
        break;
      case "draftRevision":
        snapshot.draftRevision = parseJsonValue<string | undefined>(row.value, undefined);
        break;
      case "updatedAt":
        snapshot.updatedAt = parseJsonValue<string>(row.value, "");
        break;
      default:
        if (row.key.startsWith("pref:")) {
          const prefKey = row.key.slice("pref:".length);
          if (prefKey) {
            (snapshot.preferences ??= {})[prefKey] = parseJsonValue<unknown>(row.value, null);
          }
        }
        break;
    }
  }

  if (lazyTurns) {
    const turnCountsByTrack: Record<string, number> = {};
    for (const session of snapshot.sessions) {
      turnCountsByTrack[session.id] = 0;
    }
    const countRows = db.all<{ track_id: string; cnt: number }>(
      "SELECT track_id, COUNT(*) AS cnt FROM turns GROUP BY track_id",
    );
    for (const row of countRows) {
      if (trackIds.has(row.track_id)) {
        turnCountsByTrack[row.track_id] = Number(row.cnt) || 0;
      }
    }
    snapshot.turnCountsByTrack = turnCountsByTrack;
    const activeId =
      snapshot.activeSessionId && trackIds.has(snapshot.activeSessionId)
        ? snapshot.activeSessionId
        : "";
    if (activeId) {
      snapshot.turnsByTrack[activeId] = readTrackTurns(db, activeId);
      snapshot.loadedTrackIds = [activeId];
    } else {
      snapshot.loadedTrackIds = [];
    }
  } else {
    const turnRows = db.all<{ track_id: string; data: string }>(
      "SELECT track_id, data FROM turns ORDER BY track_id ASC, seq ASC",
    );
    for (const row of turnRows) {
      if (!trackIds.has(row.track_id)) continue;
      const turn = parseJsonRecord(row.data);
      if (turn && typeof turn.id === "string" && turn.id) {
        turn.rawWireEvents = [];
        (snapshot.turnsByTrack[row.track_id] ??= []).push(turn as WorkspaceTurn);
      }
    }
  }

  return snapshot;
}

export function workspaceHasData(snapshot: WorkspaceSnapshot): boolean {
  return (
    snapshot.sessions.length > 0 ||
    Object.values(snapshot.turnsByTrack).some((list) => list.length > 0) ||
    Object.values(snapshot.turnCountsByTrack ?? {}).some((count) => count > 0) ||
    Object.keys(snapshot.draftsByTrack).length > 0 ||
    snapshot.drafts.length > 0 ||
    snapshot.composerDraft.length > 0
  );
}

/**
 * Persists the workspace into normalized SQLite tables inside one transaction.
 * Tracks/turns/drafts that are no longer present are removed; unchanged rows
 * are skipped so frequent streaming saves stay cheap.
 */
export class WorkspaceConflictError extends Error {
  constructor() {
    super("Workspace changed in another window. This window’s changes could not be saved.");
    this.name = "WorkspaceConflictError";
  }
}

export function writeWorkspace(db: LocalDb, input: Partial<WorkspaceSnapshot>): { savedAt: string; revision: string } {
  const hasSessions = Array.isArray(input.sessions);
  const sessions: WorkspaceSession[] = hasSessions
    ? (input.sessions as WorkspaceSession[]).filter(
        (s): s is WorkspaceSession =>
          Boolean(s) && typeof s === "object" && typeof (s as WorkspaceSession).id === "string",
      )
    : [];
  const turnsByTrack: Record<string, WorkspaceTurn[]> =
    input.turnsByTrack && typeof input.turnsByTrack === "object" ? input.turnsByTrack : {};
  const savedAt = new Date().toISOString();
  const revision = randomUUID();
  const hasDrafts = Array.isArray(input.drafts) || input.draftsByTrack !== undefined ||
    typeof input.composerDraft === "string";
  const scope = hasSessions || !hasDrafts ? "revision" : "draftRevision";

  let pendingDataVersion: number | null = null;
  let pendingEmptyAfterTx = false;

  db.transaction(() => {
    if (hasSessions && hasDrafts && input.expectedRevision === null &&
        db.get("SELECT 1 FROM app_state WHERE key = 'draftRevision'")) {
      // A draft-only save raced the first combined migration from another window.
      throw new WorkspaceConflictError();
    }
    if (input.expectedRevision !== undefined) {
      const saved = db.get<{ value: string }>("SELECT value FROM app_state WHERE key = ?", [scope]);
      if (parseJsonValue<string | null>(saved?.value, null) !== input.expectedRevision) {
        throw new WorkspaceConflictError();
      }
    }
    const pendingState = readPendingFtsState(db);
    pendingDataVersion = pendingState.dataVersion;
    pendingEmptyAfterTx = pendingState.knownEmpty;
    if (hasSessions) {
      const pendingAdd = new Map<string, [string, string]>();
      const pendingRemove = new Map<string, [string, string]>();
      const pendingClearTracks = new Set<string>();
      const markTurnPending = (trackId: string, turnId: string) => {
        const key = JSON.stringify([trackId, turnId]);
        pendingRemove.delete(key);
        pendingAdd.set(key, [trackId, turnId]);
      };
      const clearTurnPending = (trackId: string, turnId: string) => {
        const key = JSON.stringify([trackId, turnId]);
        pendingAdd.delete(key);
        pendingRemove.set(key, [trackId, turnId]);
      };
      const searchVersionRow = db.get<{ value: string }>(
        "SELECT value FROM app_state WHERE key = 'workspaceSearchVersion'",
      );
      const canSkipFts = searchVersionRow?.value === "2";
      const existingTracks = new Map(
        db
          .all<{ id: string; title: string; sort_order: number; data: string }>(
            "SELECT id, title, sort_order, data FROM tracks",
          )
          .map((row) => [row.id, row]),
      );
      const existingTurnsByTrack = new Map<string, Map<string, { seq: number; data: string }>>();
      for (const row of db.all<{ track_id: string; id: string; seq: number; data: string }>(
        "SELECT track_id, id, seq, data FROM turns",
      )) {
        let trackMap = existingTurnsByTrack.get(row.track_id);
        if (!trackMap) {
          trackMap = new Map();
          existingTurnsByTrack.set(row.track_id, trackMap);
        }
        trackMap.set(row.id, { seq: row.seq, data: row.data });
      }

      const incomingIds = new Set(sessions.map((s) => s.id));
      for (const staleId of existingTracks.keys()) {
        if (incomingIds.has(staleId)) continue;
        db.run("DELETE FROM tracks WHERE id = ?", [staleId]);
        db.run("DELETE FROM turns WHERE track_id = ?", [staleId]);
        ftsDeleteTrack(db, staleId);
        pendingClearTracks.add(staleId);
      }

      sessions.forEach((session, index) => {
        const existing = existingTracks.get(session.id);
        const serialized = JSON.stringify(session);
        const projectId = typeof session.projectId === "string" ? session.projectId : null;
        const title = typeof session.title === "string" && session.title ? session.title : "New track";
        const agentId = typeof session.agentId === "string" ? session.agentId : null;
        const updatedAt = typeof session.updatedAt === "string" ? session.updatedAt : null;
        if (!existing) {
          db.run(
            `INSERT INTO tracks (id, project_id, title, agent_id, updated_at, sort_order, data)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [session.id, projectId, title, agentId, updatedAt, index, serialized],
          );
          ftsIndexTrack(db, session.id, title);
          existingTracks.set(session.id, { id: session.id, title, sort_order: index, data: serialized });
        } else if (existing.data !== serialized) {
          db.run(
            `UPDATE tracks
                SET project_id = ?, title = ?, agent_id = ?, updated_at = ?, sort_order = ?, data = ?
              WHERE id = ?`,
            [projectId, title, agentId, updatedAt, index, serialized, session.id],
          );
          if (!(canSkipFts && existing.title === title)) {
            ftsIndexTrack(db, session.id, title);
          }
          existingTracks.set(session.id, { ...existing, title, sort_order: index, data: serialized });
        } else if (existing.sort_order !== index) {
          db.run("UPDATE tracks SET sort_order = ? WHERE id = ?", [index, session.id]);
          existingTracks.set(session.id, { ...existing, sort_order: index });
        }

        // Preserve existing turns in SQLite when a track is omitted from `turnsByTrack`
        // (e.g. an inactive track that has not been lazily hydrated on the client yet).
        if (
          !Object.prototype.hasOwnProperty.call(turnsByTrack, session.id) ||
          !Array.isArray(turnsByTrack[session.id])
        ) {
          return;
        }
        const turns = turnsByTrack[session.id];
        let priorTurns = existingTurnsByTrack.get(session.id);
        if (!priorTurns) {
          priorTurns = new Map();
          existingTurnsByTrack.set(session.id, priorTurns);
        }
        const keepTurnIds = new Set<string>();
        turns.forEach((turn, seq) => {
          if (!turn || typeof turn !== "object" || typeof turn.id !== "string") return;
          keepTurnIds.add(turn.id);
          const serializedTurn = JSON.stringify(turn);
          const prior = priorTurns.get(turn.id);
          if (prior === undefined || prior.data !== serializedTurn) {
            if (turn.isStreaming === false && typeof turn.streamEndSeq === "number" &&
                Number.isSafeInteger(turn.streamEndSeq) && turn.streamEndSeq > 0) {
              db.run(
                `INSERT INTO turn_receipts (turn_id, end_seq) VALUES (?, ?)
                 ON CONFLICT(turn_id) DO UPDATE SET end_seq = MAX(end_seq, excluded.end_seq)`,
                [turn.id, turn.streamEndSeq],
              );
            }
          }
          const createdAt = typeof turn.createdAt === "string" ? turn.createdAt : null;
          if (prior === undefined) {
            db.run(
              `INSERT INTO turns (track_id, id, seq, created_at, data) VALUES (?, ?, ?, ?, ?)`,
              [session.id, turn.id, seq, createdAt, serializedTurn],
            );
            ftsIndexTurn(db, session.id, turn);
            clearTurnPending(session.id, turn.id);
            priorTurns.set(turn.id, { seq, data: serializedTurn });
          } else if (prior.data !== serializedTurn) {
            db.run(
              `UPDATE turns SET seq = ?, created_at = ?, data = ? WHERE track_id = ? AND id = ?`,
              [seq, createdAt, serializedTurn, session.id, turn.id],
            );
            if (turn.isStreaming !== true) {
              const priorTurn =
                canSkipFts && prior.data.length <= MAX_FTS_DIFF_TURN_BYTES
                  ? parseJsonRecord(prior.data)
                  : null;
              const priorFields =
                priorTurn && priorTurn.isStreaming !== true
                  ? deriveTurnSearchFields(priorTurn)
                  : null;
              const nextFields = priorFields ? deriveTurnSearchFields(turn) : null;
              if (
                !priorFields ||
                !nextFields ||
                priorFields.title !== nextFields.title ||
                priorFields.body !== nextFields.body
              ) {
                ftsIndexTurn(db, session.id, turn);
                clearTurnPending(session.id, turn.id);
              }
            } else {
              markTurnPending(session.id, turn.id);
            }
            priorTurns.set(turn.id, { seq, data: serializedTurn });
          } else if (prior.seq !== seq) {
            db.run(
              "UPDATE turns SET seq = ? WHERE track_id = ? AND id = ?",
              [seq, session.id, turn.id],
            );
            priorTurns.set(turn.id, { seq, data: serializedTurn });
          }
        });
        for (const oldTurnId of priorTurns.keys()) {
          if (!keepTurnIds.has(oldTurnId)) {
            db.run("DELETE FROM turns WHERE track_id = ? AND id = ?", [session.id, oldTurnId]);
            ftsDeleteTurn(db, session.id, oldTurnId);
            clearTurnPending(session.id, oldTurnId);
          }
        }
      });

      pendingEmptyAfterTx = applyPendingFtsTurnChanges(
        db,
        {
          add: pendingAdd.values(),
          remove: pendingRemove.values(),
          clearTracks: pendingClearTracks,
        },
        { knownEmpty: pendingState.knownEmpty, updatedAt: savedAt },
      );
    }

    if (input.draftsByTrack && typeof input.draftsByTrack === "object") {
      const draftMap = input.draftsByTrack as Record<string, string>;
      const existingDrafts = new Map(
        db
          .all<{ track_id: string; text: string }>("SELECT track_id, text FROM drafts")
          .map((row) => [row.track_id, row.text]),
      );
      for (const [trackId, text] of Object.entries(draftMap)) {
        const prior = existingDrafts.get(trackId);
        if (typeof text === "string" && text.length > 0) {
          if (prior === undefined) {
            db.run("INSERT INTO drafts (track_id, text, updated_at) VALUES (?, ?, ?)", [
              trackId,
              text,
              savedAt,
            ]);
          } else if (prior !== text) {
            db.run("UPDATE drafts SET text = ?, updated_at = ? WHERE track_id = ?", [
              text,
              savedAt,
              trackId,
            ]);
          }
        } else if (prior !== undefined) {
          db.run("DELETE FROM drafts WHERE track_id = ?", [trackId]);
        }
      }
      for (const trackId of existingDrafts.keys()) {
        if (!(trackId in draftMap)) {
          db.run("DELETE FROM drafts WHERE track_id = ?", [trackId]);
        }
      }
    }

    const upsertState = (key: string, value: unknown) => {
      db.run(
        `INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, JSON.stringify(value), savedAt],
      );
    };
    if (Array.isArray(input.drafts)) upsertState("drafts", input.drafts);
    if (typeof input.composerDraft === "string") upsertState("composerDraft", input.composerDraft);
    if (typeof input.activeSessionId === "string") {
      upsertState("activeSessionId", input.activeSessionId);
    }
    if (input.selectedModels && typeof input.selectedModels === "object") {
      upsertState("selectedModels", input.selectedModels);
    }
    if (input.selectedEfforts && typeof input.selectedEfforts === "object") {
      upsertState("selectedEfforts", input.selectedEfforts);
    }
    if (typeof input.showCalibration === "boolean") {
      upsertState("showCalibration", input.showCalibration);
    }
    if (input.preferences && typeof input.preferences === "object") {
      for (const [prefKey, prefValue] of Object.entries(input.preferences)) {
        if (!prefKey) continue;
        if (prefValue === null || prefValue === undefined) {
          db.run("DELETE FROM app_state WHERE key = ?", [`pref:${prefKey}`]);
        } else {
          upsertState(`pref:${prefKey}`, prefValue);
        }
      }
    }
    upsertState("updatedAt", savedAt);
    upsertState(scope, revision);
    if (hasDrafts && hasSessions) upsertState("draftRevision", revision);
  });

  if (pendingEmptyAfterTx && !db.inTransaction) {
    rememberPendingFtsEmpty(db, pendingDataVersion);
  }

  return { savedAt, revision };
}

/**
 * Incremental workspace mutation inside a single SQLite transaction.
 * Avoids re-serializing and diffing the entire tracks/turns history on every
 * single-track, single-turn, draft, or preference update.
 */
export function patchWorkspace(
  db: LocalDb,
  patch: WorkspacePatch,
): { savedAt: string; revision: string } {
  const savedAt = new Date().toISOString();
  const revision = randomUUID();
  const touchesWorkspace = Boolean(
    patch.upsertTrack || patch.deleteTrackId || patch.upsertTurn || patch.deleteTurn,
  );
  const touchesDrafts = Boolean(patch.setDraft);
  const scope: "revision" | "draftRevision" | null = touchesWorkspace
    ? "revision"
    : touchesDrafts
      ? "draftRevision"
      : null;

  let effectiveRevision: string = revision;

  db.transaction(() => {
    if (scope && patch.expectedRevision !== undefined) {
      const saved = db.get<{ value: string }>("SELECT value FROM app_state WHERE key = ?", [scope]);
      if (parseJsonValue<string | null>(saved?.value, null) !== patch.expectedRevision) {
        throw new WorkspaceConflictError();
      }
    }

    if (patch.deleteTrackId) {
      db.run("DELETE FROM tracks WHERE id = ?", [patch.deleteTrackId]);
      db.run("DELETE FROM turns WHERE track_id = ?", [patch.deleteTrackId]);
      db.run("DELETE FROM drafts WHERE track_id = ?", [patch.deleteTrackId]);
      ftsDeleteTrack(db, patch.deleteTrackId);
    }

    if (patch.upsertTrack) {
      const { session } = patch.upsertTrack;
      const serialized = JSON.stringify(session);
      const projectId = typeof session.projectId === "string" ? session.projectId : null;
      const title =
        typeof session.title === "string" && session.title ? session.title : "New track";
      const agentId = typeof session.agentId === "string" ? session.agentId : null;
      const updatedAt = typeof session.updatedAt === "string" ? session.updatedAt : savedAt;
      const existing = db.get<{ sort_order: number }>(
        "SELECT sort_order FROM tracks WHERE id = ?",
        [session.id],
      );
      if (existing) {
        const sortOrder = patch.upsertTrack.sortOrder ?? existing.sort_order;
        db.run(
          `UPDATE tracks
              SET project_id = ?, title = ?, agent_id = ?, updated_at = ?, sort_order = ?, data = ?
            WHERE id = ?`,
          [projectId, title, agentId, updatedAt, sortOrder, serialized, session.id],
        );
      } else {
        const maxRow = db.get<{ max_order: number | null }>(
          "SELECT MAX(sort_order) AS max_order FROM tracks",
        );
        const sortOrder =
          patch.upsertTrack.sortOrder ?? (typeof maxRow?.max_order === "number" ? maxRow.max_order + 1 : 0);
        db.run(
          `INSERT INTO tracks (id, project_id, title, agent_id, updated_at, sort_order, data)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [session.id, projectId, title, agentId, updatedAt, sortOrder, serialized],
        );
      }
      ftsIndexTrack(db, session.id, title);
    }

    if (patch.deleteTurn) {
      db.run("DELETE FROM turns WHERE track_id = ? AND id = ?", [
        patch.deleteTurn.trackId,
        patch.deleteTurn.turnId,
      ]);
      ftsDeleteTurn(db, patch.deleteTurn.trackId, patch.deleteTurn.turnId);
    }

    if (patch.upsertTurn) {
      const { trackId, turn } = patch.upsertTurn;
      const serializedTurn = JSON.stringify(turn);
      const existing = db.get<{ seq: number }>(
        "SELECT seq FROM turns WHERE track_id = ? AND id = ?",
        [trackId, turn.id],
      );
      if (existing) {
        const seq = patch.upsertTurn.seq ?? existing.seq;
        db.run("UPDATE turns SET seq = ?, data = ? WHERE track_id = ? AND id = ?", [
          seq,
          serializedTurn,
          trackId,
          turn.id,
        ]);
      } else {
        const maxRow = db.get<{ max_seq: number | null }>(
          "SELECT MAX(seq) AS max_seq FROM turns WHERE track_id = ?",
          [trackId],
        );
        const seq =
          patch.upsertTurn.seq ?? (typeof maxRow?.max_seq === "number" ? maxRow.max_seq + 1 : 0);
        db.run("INSERT INTO turns (id, track_id, seq, data) VALUES (?, ?, ?, ?)", [
          turn.id,
          trackId,
          seq,
          serializedTurn,
        ]);
      }
      ftsIndexTurn(db, trackId, turn);
    }

    if (patch.setDraft) {
      const { trackId, text } = patch.setDraft;
      if (text.length > 0) {
        db.run(
          `INSERT INTO drafts (track_id, text, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(track_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`,
          [trackId, text, savedAt],
        );
      } else {
        db.run("DELETE FROM drafts WHERE track_id = ?", [trackId]);
      }
    }

    const upsertState = (key: string, value: unknown) => {
      db.run(
        `INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, JSON.stringify(value), savedAt],
      );
    };

    if (patch.preferences && typeof patch.preferences === "object") {
      for (const [prefKey, prefValue] of Object.entries(patch.preferences)) {
        if (!prefKey) continue;
        if (prefValue === null || prefValue === undefined) {
          db.run("DELETE FROM app_state WHERE key = ?", [`pref:${prefKey}`]);
        } else {
          upsertState(`pref:${prefKey}`, prefValue);
        }
      }
    }

    upsertState("updatedAt", savedAt);
    if (scope) {
      upsertState(scope, revision);
    } else {
      const current = db.get<{ value: string }>("SELECT value FROM app_state WHERE key = 'revision'");
      effectiveRevision = parseJsonValue<string | null>(current?.value, null) ?? "";
    }
  });

  return { savedAt, revision: effectiveRevision };
}

export interface LegacyImportResult {
  projectsScanned: number;
  tracksImported: number;
  turnsImported: number;
}

/**
 * One-time idempotent import of legacy per-project `.mellon/tracks.json`
 * blobs into SQLite. Tracks already present in the DB are left untouched.
 */
export async function importLegacyProjectTracks(
  db: LocalDb,
  projectPaths: string[] = listRegisteredProjectPaths(),
): Promise<LegacyImportResult> {
  const result: LegacyImportResult = {
    projectsScanned: 0,
    tracksImported: 0,
    turnsImported: 0,
  };
  const existingTrackIds = new Set(
    db.all<{ id: string }>("SELECT id FROM tracks").map((row) => row.id),
  );
  let sortOrder = existingTrackIds.size;

  for (const projectPath of projectPaths) {
    const filePath = path.join(path.resolve(projectPath), ".mellon", "tracks.json");
    const receipt = "legacyTracks:v1:" + filePath;
    const alreadyImported = () => db.get("SELECT 1 FROM app_state WHERE key = ?", [receipt]);
    if (alreadyImported() || !fs.existsSync(filePath)) continue;
    result.projectsScanned += 1;
    let legacy: { sessions?: unknown[]; turnsByTrack?: Record<string, unknown[]> } | null = null;
    try {
      legacy = await loadVersionedJson<{
        sessions?: unknown[];
        turnsByTrack?: Record<string, unknown[]>;
      }>(filePath, "tracks");
    } catch {
      continue;
    }
    if (!Array.isArray(legacy?.sessions)) continue;

    const sessions = legacy.sessions;
    const turnsByTrack =
      legacy.turnsByTrack && typeof legacy.turnsByTrack === "object" ? legacy.turnsByTrack : {};

    db.transaction(() => {
      // Recheck after asynchronous file migration. A second reader may have
      // finished importing while this one was waiting on the file.
      if (alreadyImported()) return;
      db.run("INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)", [
        receipt, "true", new Date().toISOString(),
      ]);
      for (const rawSession of sessions) {
        const session = parseJsonRecord(rawSession);
        if (!session || typeof session.id !== "string" || !session.id) continue;
        if (existingTrackIds.has(session.id)) continue;
        existingTrackIds.add(session.id);
        result.tracksImported += 1;
        const turns = Array.isArray(turnsByTrack[session.id])
          ? (turnsByTrack[session.id] as unknown[])
          : [];
        const importedTitle =
          typeof session.title === "string" && session.title ? session.title : "New track";
        db.run(
          `INSERT INTO tracks (id, project_id, title, agent_id, updated_at, sort_order, data)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            session.id,
            typeof session.projectId === "string" ? session.projectId : null,
            importedTitle,
            typeof session.agentId === "string" ? session.agentId : null,
            typeof session.updatedAt === "string" ? session.updatedAt : null,
            sortOrder++,
            JSON.stringify(session),
          ],
        );
        ftsIndexTrack(db, session.id, importedTitle);
        let seq = 0;
        for (const rawTurn of turns) {
          const turn = parseJsonRecord(rawTurn);
          if (!turn || typeof turn.id !== "string" || !turn.id) continue;
          result.turnsImported += 1;
          db.run(
            `INSERT OR REPLACE INTO turns (track_id, id, seq, created_at, data) VALUES (?, ?, ?, ?, ?)`,
            [
              session.id,
              turn.id,
              seq++,
              typeof turn.createdAt === "string" ? turn.createdAt : null,
              JSON.stringify(turn),
            ],
          );
          ftsIndexTurn(
            db,
            session.id,
            turn as { id: string; prompt?: unknown; answerMarkdown?: unknown },
          );
        }
      }
    });
  }

  return result;
}
