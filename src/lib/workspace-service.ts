import { initializeTurnJournal, listTurns } from "./acp/turn-broker";
import { ensureStartupMaintenance, getMellonHome } from "./backup";
import { getLocalDatabase, UnsupportedDbSchemaError, type LocalDb } from "./local-db";
import {
  importLegacyProjectTracks,
  parseWorkspaceSession,
  patchWorkspace,
  readTrackTurns,
  readWorkspace,
  workspaceHasData,
  writeWorkspace,
  type WorkspacePatch,
  type WorkspaceSession,
  type WorkspaceSnapshot,
  type WorkspaceTurn,
} from "./workspace-store";

const LEGACY_IMPORT_KEY = "__mellon_legacy_workspace_import_v1__";
const RECEIPT_QUERY_CHUNK_SIZE = 500;
const SESSION_ID_PROJECTION_SQL = `SELECT CASE
  WHEN json_valid(data) THEN
    CASE
      WHEN json_type(data) = 'object' AND json_type(data, '$.id') = 'text'
        THEN json_extract(data, '$.id')
    END
END AS session_id
FROM tracks`;

function isMissingJsonFunctionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /no such function:\s*json_(?:valid|type|extract)\b/i.test(message) ||
    /json1.*(?:not available|unavailable)/i.test(message);
}

function listTrackSessionIds(db: LocalDb): string[] {
  try {
    return db
      .all<{ session_id: string | null }>(SESSION_ID_PROJECTION_SQL)
      .map((row) => row.session_id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch (error) {
    if (!isMissingJsonFunctionError(error)) throw error;
    return db
      .all<{ data: string }>("SELECT data FROM tracks")
      .map((row) => parseWorkspaceSession(row.data))
      .filter((session): session is WorkspaceSession => session !== null)
      .map((session) => session.id);
  }
}

function readTurnReceipts(db: LocalDb, turnIds: string[]): Map<string, number> {
  const receipts = new Map<string, number>();
  for (let i = 0; i < turnIds.length; i += RECEIPT_QUERY_CHUNK_SIZE) {
    const chunk = turnIds.slice(i, i + RECEIPT_QUERY_CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");
    for (const { turn_id, end_seq } of db.all<{ turn_id: string; end_seq: number }>(
      `SELECT turn_id, end_seq FROM turn_receipts WHERE turn_id IN (${placeholders})`,
      chunk,
    )) {
      receipts.set(turn_id, end_seq);
    }
  }
  return receipts;
}

function acknowledgeRemovedTurns(db: LocalDb, remainingTrackIds?: Set<string>) {
  initializeTurnJournal(getMellonHome());
  const pending: Array<[string, number]> = [];
  for (const turn of listTurns()) {
    if (turn.status === "running") continue;
    if (remainingTrackIds?.has(turn.trackId)) continue;
    pending.push([turn.turnId, turn.lastSeq]);
  }
  if (!pending.length) return;
  const existing = readTurnReceipts(
    db,
    pending.map(([turnId]) => turnId),
  );
  const toWrite = pending.filter(([turnId, lastSeq]) => {
    const endSeq = existing.get(turnId);
    return endSeq === undefined || endSeq < lastSeq;
  });
  if (!toWrite.length) return;
  db.transaction(() => {
    for (const [turnId, lastSeq] of toWrite) {
      db.run(
        `INSERT INTO turn_receipts (turn_id, end_seq) VALUES (?, ?)
         ON CONFLICT(turn_id) DO UPDATE SET end_seq = MAX(end_seq, excluded.end_seq)`,
        [turnId, lastSeq],
      );
    }
  });
}

async function readyWorkspaceDatabase() {
  const db = await getLocalDatabase();
  const g = globalThis as Record<string, unknown>;
  const imports = (g[LEGACY_IMPORT_KEY] ??= new WeakMap()) as WeakMap<typeof db, Promise<unknown>>;
  let pending = imports.get(db);
  if (!pending) {
    pending = importLegacyProjectTracks(db).catch((error: unknown) => {
      imports.delete(db);
      throw error;
    });
    imports.set(db, pending);
  }
  await pending;
  return db;
}

export async function loadWorkspaceForClient(options?: {
  lazyTurns?: boolean;
}): Promise<{
  storage: "sqlite";
  workspace: WorkspaceSnapshot;
  hasData: boolean;
}> {
  ensureStartupMaintenance();
  const db = await readyWorkspaceDatabase();
  const workspace = readWorkspace(db, options);
  return { storage: "sqlite", workspace, hasData: workspaceHasData(workspace) };
}

export async function loadTrackTurnsForClient(trackId: string): Promise<{
  storage: "sqlite";
  trackId: string;
  turns: WorkspaceTurn[];
}> {
  ensureStartupMaintenance();
  const db = await readyWorkspaceDatabase();
  return {
    storage: "sqlite",
    trackId,
    turns: readTrackTurns(db, trackId),
  };
}

export async function saveWorkspaceForClient(
  workspaceInput: Partial<WorkspaceSnapshot>,
): Promise<{ savedAt: string; revision: string }> {
  ensureStartupMaintenance();
  const db = await readyWorkspaceDatabase();
  const saved = writeWorkspace(db, workspaceInput);
  if (Array.isArray(workspaceInput.sessions)) {
    acknowledgeRemovedTurns(
      db,
      new Set(workspaceInput.sessions.map((session) => session.id).filter(Boolean)),
    );
  }
  return saved;
}

export async function patchWorkspaceForClient(
  patch: WorkspacePatch,
): Promise<{ savedAt: string; revision: string }> {
  ensureStartupMaintenance();
  const db = await readyWorkspaceDatabase();
  const saved = patchWorkspace(db, patch);
  if (patch.deleteTrackId) {
    acknowledgeRemovedTurns(db, new Set(listTrackSessionIds(db)));
  }
  return saved;
}

export { UnsupportedDbSchemaError };

export async function listRecoverableTurns(options: { trackId?: string; activeOnly?: boolean }) {
  initializeTurnJournal(getMellonHome());
  const turns = listTurns(options);
  if (options.activeOnly || !turns.length) return turns;
  const turnIds: string[] = [];
  for (const turn of turns) {
    if (turn.status !== "running") turnIds.push(turn.turnId);
  }
  if (!turnIds.length) return turns;
  const db = await getLocalDatabase();
  const receipts = readTurnReceipts(db, turnIds);
  return turns.filter((turn) => turn.status === "running" ||
    (receipts.get(turn.turnId) ?? 0) < turn.lastSeq);
}
