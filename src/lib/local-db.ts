import { assertStandalone, hasSQLiteSidecars, nativeSqlite, withWorkspaceLock, workspaceSnapshot } from "./sqlite-files";
import fs from "node:fs";
import path from "node:path";
import initSqlJs from "sql.js-fts5";
import { backupFile, getMellonHome } from "./backup";
import { writeFileAtomicSync } from "./fs-atomic";

export type SqlParam = string | number | null | Uint8Array;

const DB_SCHEMA_VERSION = 4;

export class UnsupportedDbSchemaError extends Error {
  readonly foundVersion: number;
  constructor(foundVersion: number) {
    super(
      `Unsupported database schema version ${foundVersion} (this build supports up to v${DB_SCHEMA_VERSION}). Update Mellon or restore a backup.`,
    );
    this.name = "UnsupportedDbSchemaError";
    this.foundVersion = foundVersion;
  }
}

interface RawDriver {
  kind: "node:sqlite" | "sql.js";
  exec(sql: string): void;
  run(sql: string, params: SqlParam[]): void;
  all<T>(sql: string, params: SqlParam[]): T[];
  exportBytes?: () => Uint8Array;
  restoreBytes?: (bytes: Uint8Array) => void;
  close(): void;
}

export interface LocalDb {
  readonly kind: "node:sqlite" | "sql.js";
  readonly dbPath: string;
  readonly schemaVersion: number;
  readonly writeEpoch: number;
  readonly turnsWriteEpoch: number;
  readonly inTransaction: boolean;
  exec(sql: string): void;
  run(sql: string, params?: SqlParam[]): void;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[];
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | null;
  transaction<T>(fn: () => T): T;
  persist(): void;
  close(): void;
}

const DB_MIGRATIONS: Record<number, string[]> = {
  1: [
    `CREATE TABLE IF NOT EXISTS tracks (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      title TEXT NOT NULL,
      agent_id TEXT,
      updated_at TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_project ON tracks(project_id)`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_sort ON tracks(sort_order)`,
    `CREATE TABLE IF NOT EXISTS turns (
      track_id TEXT NOT NULL,
      id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      created_at TEXT,
      data TEXT NOT NULL,
      PRIMARY KEY (track_id, id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_turns_track_seq ON turns(track_id, seq)`,
    `CREATE TABLE IF NOT EXISTS drafts (
      track_id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      slash_mode TEXT,
      attachments TEXT,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  ],
  2: [
    // Full-text search index over tracks, turns, and synced notes/concepts.
    // The UNINDEXED columns identify the source row; title/body are tokenized
    // by SQLite's unicode61 tokenizer.
    `CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
      kind UNINDEXED,
      ref_id UNINDEXED,
      track_id UNINDEXED,
      title,
      body,
      tokenize = 'unicode61 remove_diacritics 2'
    )`,
  ],
  3: [
    `CREATE TABLE turn_receipts (
      turn_id TEXT PRIMARY KEY,
      end_seq INTEGER NOT NULL
    )`,
  ],
  4: [
    `CREATE TABLE IF NOT EXISTS knowledge_concepts (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      mastery TEXT NOT NULL DEFAULT 'introduced',
      stability REAL NOT NULL DEFAULT 1.0,
      difficulty REAL NOT NULL DEFAULT 5.0,
      reps INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      due_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      data TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_knowledge_concepts_due ON knowledge_concepts(due_at)`,
    `CREATE TABLE IF NOT EXISTS knowledge_edges (
      source TEXT NOT NULL,
      target TEXT NOT NULL,
      relation TEXT NOT NULL,
      weight INTEGER NOT NULL DEFAULT 1,
      data TEXT NOT NULL,
      PRIMARY KEY (source, target, relation)
    )`,
    `CREATE TABLE IF NOT EXISTS recall_prompts (
      id TEXT PRIMARY KEY,
      concept_id TEXT NOT NULL,
      question TEXT NOT NULL,
      hint TEXT,
      expected_invariant TEXT,
      source TEXT NOT NULL DEFAULT 'tutor',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_recall_prompts_concept ON recall_prompts(concept_id)`,
    `CREATE TABLE IF NOT EXISTS quick_captures (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      source_title TEXT,
      source_url TEXT,
      project_id TEXT,
      status TEXT NOT NULL DEFAULT 'inbox',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_quick_captures_status ON quick_captures(status, created_at)`,
    `CREATE TABLE IF NOT EXISTS study_packs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'crucible',
      data TEXT NOT NULL,
      installed_at TEXT NOT NULL
    )`,
  ],
};

function openNodeSqlite(dbPath: string, inMemory: boolean): RawDriver | null {
  if (!nativeSqlite) return null;
  const db = new nativeSqlite.DatabaseSync(dbPath);
  try {
    if (!inMemory) {
      db.exec("PRAGMA busy_timeout = 5000");
      const mode = db.prepare("PRAGMA journal_mode = WAL").get();
      if (mode?.journal_mode !== "wal") throw new Error("SQLite could not enable WAL mode.");
      db.exec("PRAGMA synchronous = FULL");
      db.exec("PRAGMA temp_store = MEMORY");
      db.exec("PRAGMA cache_size = -16000");
      // Establish the WAL before releasing the lock to another runtime.
      db.prepare("PRAGMA schema_version").get();
    }
    type PreparedStmt = ReturnType<typeof db.prepare>;
    const stmtCache = new Map<string, PreparedStmt>();
    const getStmt = (sql: string): PreparedStmt => {
      let stmt = stmtCache.get(sql);
      if (!stmt) {
        if (stmtCache.size >= 256) stmtCache.clear();
        stmt = db.prepare(sql);
        stmtCache.set(sql, stmt);
      }
      return stmt;
    };
    // Next can exit without calling closeLocalDatabase. Close synchronously
    // so SQLite can checkpoint the last connection on an orderly shutdown.
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      process.off("exit", close);
      stmtCache.clear();
      db.close();
    };
    if (!inMemory) process.once("exit", close);
    return {
      kind: "node:sqlite",
      exec(sql) {
        db.exec(sql);
      },
      run(sql, params) {
        getStmt(sql).run(...params);
      },
      all<T>(sql: string, params: SqlParam[]) {
        return getStmt(sql).all(...params) as T[];
      },
      close,
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

const GLOBAL_SQLJS_KEY = "__mellon_sqljs_module_v1__";

function getSqlJsModule(): ReturnType<typeof initSqlJs> {
  const g = globalThis as Record<string, unknown>;
  const cached = g[GLOBAL_SQLJS_KEY] as ReturnType<typeof initSqlJs> | undefined;
  if (cached) return cached;
  const wasmPath = resolveSqlJsWasm();
  if (!wasmPath) {
    return Promise.reject(
      new Error(
        "Could not locate sql.js wasm binary (node_modules/sql.js-fts5/dist/sql-wasm.wasm).",
      ),
    );
  }
  const wasmFile = fs.readFileSync(wasmPath);
  const wasmBinary = wasmFile.buffer.slice(
    wasmFile.byteOffset,
    wasmFile.byteOffset + wasmFile.byteLength,
  ) as ArrayBuffer;
  const ready = initSqlJs({ wasmBinary }).catch((err: unknown) => {
    if (g[GLOBAL_SQLJS_KEY] === ready) delete g[GLOBAL_SQLJS_KEY];
    throw err;
  });
  g[GLOBAL_SQLJS_KEY] = ready;
  return ready;
}

function resolveSqlJsWasm(): string | null {
  const candidates = [
    path.join(process.cwd(), "node_modules", "sql.js-fts5", "dist", "sql-wasm.wasm"),
    path.join(process.cwd(), "..", "node_modules", "sql.js-fts5", "dist", "sql-wasm.wasm"),
    path.join(process.cwd(), "..", "..", "node_modules", "sql.js-fts5", "dist", "sql-wasm.wasm"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

async function openSqlJs(existingBytes: Uint8Array | null): Promise<RawDriver> {
  const SQL = await getSqlJsModule();
  // sql.js can mutate its input buffer. Keep the last durable image immutable.
  let database = existingBytes ? new SQL.Database(new Uint8Array(existingBytes)) : new SQL.Database();
  return {
    kind: "sql.js",
    exec(sql) {
      database.exec(sql);
    },
    run(sql, params) {
      database.run(sql, params);
    },
    all<T>(sql: string, params: SqlParam[]) {
      const stmt = database.prepare(sql);
      try {
        if (params.length > 0) stmt.bind(params);
        const rows: T[] = [];
        while (stmt.step()) {
          rows.push(stmt.getAsObject() as T);
        }
        return rows;
      } finally {
        stmt.free();
      }
    },
    exportBytes() {
      return database.export();
    },
    restoreBytes(bytes) {
      const restored = new SQL.Database(new Uint8Array(bytes));
      database.close();
      database = restored;
    },
    close() {
      try {
        database.close();
      } catch {
        // ignore double close
      }
    },
  };
}

function readDbVersion(driver: RawDriver): number {
  const rows = driver.all<{ user_version?: number }>("PRAGMA user_version", []);
  const value = rows[0]?.user_version;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Opens (and migrates if needed) the single local SQLite database. Uses Node's
 * built-in `node:sqlite` when available (Electron 45 / Node >= 22.5), and falls
 * back to the bundled sql.js WASM build on older Node (e.g. Node 20 dev hosts).
 */
interface OpenDatabaseOptions {
  dbPath?: string;
  inMemory?: boolean;
}

export async function openLocalDatabase(options?: OpenDatabaseOptions): Promise<LocalDb> {
  const inMemory = options?.inMemory === true;
  const dbPath = inMemory ? ":memory:" : path.resolve(options?.dbPath ?? resolveDefaultDbPath());
  try {
    return await openDatabase(dbPath, inMemory);
  } catch (err) {
    if (!inMemory && isCorruptDatabase(err)) {
      throw new Error(
        `Workspace database is corrupt. Restore a validated backup for ${dbPath} before saving again.`,
        { cause: err },
      );
    }
    throw err;
  }
}

function isCorruptDatabase(error: unknown): boolean {
  return error instanceof Error &&
    /not a database|disk image is malformed|SQLite integrity check failed/i.test(error.message);
}

/** Validates an on-disk backup before replacing a closed, corrupt workspace. */
export async function restoreWorkspaceDatabase(dbPath: string, backupPath: string): Promise<string> {
  assertStandalone(dbPath);
  const saved = withWorkspaceLock(backupPath, () => {
    assertStandalone(backupPath);
    return fs.readFileSync(backupPath);
  });
  const candidate = await openSqlJs(saved);
  try {
    const result = candidate.all<{ quick_check: string }>("PRAGMA quick_check", []);
    if (result.length !== 1 || result[0].quick_check !== "ok") {
      throw new Error("Backup failed SQLite integrity verification.");
    }
    const version = readDbVersion(candidate);
    if (version > DB_SCHEMA_VERSION) throw new UnsupportedDbSchemaError(version);
    if (version < 1 || !candidate.all("SELECT name FROM sqlite_master WHERE name = 'tracks'", []).length) {
      throw new Error("Backup does not contain a Mellon workspace.");
    }
  } finally {
    candidate.close();
  }
  return withWorkspaceLock(dbPath, () => {
    assertStandalone(dbPath);
    const preserved = backupFile(dbPath, "before-restore");
    if (!preserved) throw new Error("Could not preserve the current workspace before restoring.");
    writeFileAtomicSync(dbPath, saved, { backup: false });
    return preserved;
  });
}

async function openDatabase(dbPath: string, inMemory: boolean): Promise<LocalDb> {
  if (!inMemory) fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const openFile = () => {
    const fileExists = fs.existsSync(dbPath) && fs.statSync(dbPath).size > 0;
    if (!fileExists) assertStandalone(dbPath);
    const nodeDriver = openNodeSqlite(dbPath, false);
    if (!nodeDriver) assertStandalone(dbPath);
    const existingBytes = !nodeDriver && fileExists ? fs.readFileSync(dbPath) : null;
    return { fileExists, nodeDriver, existingBytes };
  };
  const { fileExists, nodeDriver, existingBytes } = inMemory
    ? { fileExists: false, nodeDriver: openNodeSqlite(dbPath, true), existingBytes: null }
    : withWorkspaceLock(dbPath, openFile);

  const driver = nodeDriver ?? (await openSqlJs(existingBytes));
  let durableBytes: Uint8Array | null = existingBytes;

  let transactionDepth = 0;
  let txDirty = false;
  let writeEpoch = 0;
  let turnsWriteEpoch = 0;
  const persist = () => {
    if (inMemory || driver.kind !== "sql.js") return;
    const bytes = driver.exportBytes?.();
    if (!bytes) return;
    try {
      withWorkspaceLock(dbPath, () => {
        assertStandalone(dbPath);
        const current = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
        if (durableBytes ? !current?.equals(durableBytes) : current?.length) {
          throw new Error("Workspace changed in another process. Restart Mellon before saving again.");
        }
        writeFileAtomicSync(dbPath, bytes, { backup: false });
      });
      durableBytes = new Uint8Array(bytes);
    } catch (err) {
      if (durableBytes && driver.restoreBytes) {
        driver.restoreBytes(durableBytes);
        writeEpoch += 1;
        turnsWriteEpoch += 1;
      }
      throw err;
    }
  };

  const db: LocalDb = {
    kind: driver.kind,
    dbPath,
    schemaVersion: DB_SCHEMA_VERSION,
    get writeEpoch() {
      return writeEpoch;
    },
    get turnsWriteEpoch() {
      return turnsWriteEpoch;
    },
    get inTransaction() {
      return transactionDepth > 0;
    },
    exec(sql) {
      if (transactionDepth === 0) db.transaction(() => db.exec(sql));
      else {
        txDirty = true;
        writeEpoch += 1;
        turnsWriteEpoch += 1;
        driver.exec(sql);
      }
    },
    run(sql, params = []) {
      if (transactionDepth === 0) db.transaction(() => db.run(sql, params));
      else {
        txDirty = true;
        writeEpoch += 1;
        if (/\bturns\b/i.test(sql)) turnsWriteEpoch += 1;
        driver.run(sql, params);
      }
    },
    all<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []) {
      return driver.all<T>(sql, params);
    },
    get<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []) {
      return driver.all<T>(sql, params)[0] ?? null;
    },
    transaction<T>(fn: () => T): T {
      if (transactionDepth > 0) return fn();
      driver.exec("BEGIN IMMEDIATE");
      transactionDepth += 1;
      try {
        const result = fn();
        driver.exec("COMMIT");
        transactionDepth -= 1;
        const shouldPersist = txDirty;
        txDirty = false;
        if (shouldPersist) persist();
        return result;
      } catch (err) {
        transactionDepth = Math.max(0, transactionDepth - 1);
        if (transactionDepth === 0) txDirty = false;
        try {
          driver.exec("ROLLBACK");
        } catch {
          // ignore rollback failure
        }
        throw err;
      }
    },
    persist,
    close() {
      driver.close();
    },
  };

  try {
    const integrity = driver.all<{ quick_check: string }>("PRAGMA quick_check", []);
    if (integrity.length !== 1 || integrity[0].quick_check !== "ok") {
      throw new Error("SQLite integrity check failed.");
    }
    const foundVersion = readDbVersion(driver);
    if (foundVersion > DB_SCHEMA_VERSION) {
      throw new UnsupportedDbSchemaError(foundVersion);
    }
    if (fileExists && foundVersion === DB_SCHEMA_VERSION) {
      const backupPath = dbPath + ".bak";
      const snapshot = existingBytes ?? workspaceSnapshot(dbPath);
      withWorkspaceLock(backupPath, () => {
        if (hasSQLiteSidecars(backupPath)) {
          // An older backup may itself be open or awaiting recovery.
          backupFile(dbPath, "startup", undefined, snapshot);
        } else {
          writeFileAtomicSync(backupPath, snapshot, { backup: false });
        }
      });
    }
    if (foundVersion < DB_SCHEMA_VERSION) {
      if (fileExists) {
        backupFile(
          dbPath,
          foundVersion === 0 ? "pre-migrate-db-legacy" : `pre-migrate-db-v${foundVersion}`,
          undefined,
          existingBytes ?? workspaceSnapshot(dbPath),
        );
      }
      db.transaction(() => {
        for (let version = foundVersion + 1; version <= DB_SCHEMA_VERSION; version += 1) {
          for (const statement of DB_MIGRATIONS[version] ?? []) {
            try {
              db.exec(statement);
            } catch (err) {
              // FTS5 is optional: if the runtime's SQLite build lacks it, keep
              // the rest of the schema usable and let search fall back to LIKE.
              if (/search_fts/i.test(statement)) continue;
              throw err;
            }
          }
        }
        db.exec(`PRAGMA user_version = ${DB_SCHEMA_VERSION}`);
      });
    }
  } catch (err) {
    driver.close();
    throw err;
  }

  return db;
}

const GLOBAL_DB_KEY = "__mellon_local_db_v1__";

interface CachedDb {
  dbPath: string;
  ready: Promise<LocalDb>;
}

function resolveDefaultDbPath(): string {
  const override = process.env.MELLON_DB_PATH?.trim();
  return override ? path.resolve(override) : path.join(getMellonHome(), "mellon.db");
}

export function getLocalDatabase(): Promise<LocalDb> {
  const g = globalThis as Record<string, unknown>;
  const dbPath = resolveDefaultDbPath();
  const cached = g[GLOBAL_DB_KEY] as CachedDb | undefined;
  if (cached?.dbPath === dbPath) return cached.ready;
  closeLocalDatabase();
  const ready = openLocalDatabase({ dbPath }).catch((error: unknown) => {
    if ((g[GLOBAL_DB_KEY] as CachedDb | undefined)?.ready === ready) delete g[GLOBAL_DB_KEY];
    throw error;
  });
  g[GLOBAL_DB_KEY] = { dbPath, ready } satisfies CachedDb;
  return ready;
}

export function closeLocalDatabase(): void {
  const g = globalThis as Record<string, unknown>;
  const cached = g[GLOBAL_DB_KEY] as CachedDb | undefined;
  if (!cached) return;
  delete g[GLOBAL_DB_KEY];
  void cached.ready.then((db) => db.close()).catch(() => undefined);
}
