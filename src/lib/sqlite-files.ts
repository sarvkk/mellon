import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { lockSync } from "proper-lockfile";

// SQLite locks protect an open file, but cannot stop sql.js renaming a different
// file over it. Serialize that rename with native startup until WAL is visible.
export function withWorkspaceLock<T>(file: string, action: () => T): T {
  const release = lockSync(file, { realpath: false, stale: 60_000 });
  try {
    return action();
  } finally {
    release();
  }
}

export function hasSQLiteSidecars(file: string): boolean {
  return ["-wal", "-shm", "-journal"].some((suffix) => fs.existsSync(file + suffix));
}

export function assertStandalone(file: string): void {
  if (hasSQLiteSidecars(file)) {
    throw new Error(
      "SQLite journal detected. Close other Mellon instances and open the workspace in the desktop app to recover it before retrying. Keep the journal files.",
    );
  }
}

export const nativeSqlite: typeof import("node:sqlite") | undefined = process.getBuiltinModule?.("node:sqlite");

// VACUUM INTO reads one consistent SQLite transaction, including committed WAL
// frames. Never copy a live database and its sidecars independently.
export function workspaceSnapshot(file: string): Buffer {
  return withWorkspaceLock(file, () => {
    if (!nativeSqlite) {
      assertStandalone(file);
      return fs.readFileSync(file);
    }
    const dir = fs.mkdtempSync(path.join(path.dirname(file), ".mellon-snapshot-"));
    try {
      const target = path.join(dir, "snapshot.db");
      const db = new nativeSqlite.DatabaseSync(file, { readOnly: true });
      try {
        db.prepare("VACUUM INTO ?").run(target);
        return fs.readFileSync(target);
      } finally {
        db.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
