import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { withTempEnv } from "./temp-env";
import { openLocalDatabase, restoreWorkspaceDatabase } from "@/lib/local-db";
import { backupFile, maybeBackupBeforeAppUpdate } from "@/lib/backup";

const native = Boolean(process.getBuiltinModule?.("node:sqlite"));

test("a snapshot includes committed WAL rows while the first connection is open", { skip: !native }, async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    const writer = await openLocalDatabase({ dbPath });
    try {
      assert.equal(writer.kind, "node:sqlite");
      writer.exec("INSERT INTO app_state VALUES ('test', 'committed', 'now')");
      assert.ok(fs.statSync(dbPath + "-wal").size > 0);
      const reader = await openLocalDatabase({ dbPath });
      reader.close();
      maybeBackupBeforeAppUpdate({ appVersion: "1", homeDir: dir });
      const update = maybeBackupBeforeAppUpdate({ appVersion: "2", homeDir: dir });
      assert.ok(update.backupDir);
      for (const file of [dbPath + ".bak", path.join(update.backupDir, "mellon.db")]) {
        assert.ok(!fs.existsSync(file + "-wal"));
        const snapshot = await openLocalDatabase({ dbPath: file });
        try {
          assert.equal(snapshot.get("SELECT value FROM app_state WHERE key='test'")?.value, "committed");
        } finally {
          snapshot.close();
        }
      }
    } finally {
      writer.close();
    }
  });
});

test("sql.js refuses pending journals before opening or publishing a save", { skip: native }, async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    const db = await openLocalDatabase({ dbPath });
    try {
      const before = fs.readFileSync(dbPath);
      for (const suffix of ["-wal", "-journal", "-shm"]) {
        fs.writeFileSync(dbPath + suffix, "pending");
        assert.throws(() => db.exec("DELETE FROM tracks"), /journal/i);
        await assert.rejects(openLocalDatabase({ dbPath }), /journal/i);
        assert.deepEqual(fs.readFileSync(dbPath), before);
        assert.equal(fs.readFileSync(dbPath + suffix, "utf8"), "pending");
        fs.unlinkSync(dbPath + suffix);
      }
    } finally {
      db.close();
    }
  });
});

test("a stale sql.js writer cannot replace a newer save", { skip: native }, async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    const a = await openLocalDatabase({ dbPath });
    const b = await openLocalDatabase({ dbPath });
    try {
      a.exec("INSERT INTO app_state VALUES ('test', 'first', 'now')");
      const saved = fs.readFileSync(dbPath);
      assert.throws(() => b.exec("INSERT INTO app_state VALUES ('test', 'second', 'now')"), /changed/i);
      assert.deepEqual(fs.readFileSync(dbPath), saved);
      assert.equal(b.get("SELECT * FROM app_state WHERE key='test'"), null);
    } finally {
      a.close();
      b.close();
    }
  });
});

test("restore refuses a backup with an unapplied journal", async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    const db = await openLocalDatabase({ dbPath });
    db.close();
    fs.copyFileSync(dbPath, dbPath + ".bak");
    fs.writeFileSync(dbPath + ".bak-wal", "pending");
    await assert.rejects(restoreWorkspaceDatabase(dbPath, dbPath + ".bak"), /journal/i);
  });
});

test("startup preserves orphaned journals and refuses to initialize an empty workspace", async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    fs.writeFileSync(dbPath + "-wal", "pending");
    await assert.rejects(openLocalDatabase({ dbPath }), /journal/i);
    assert.equal(fs.existsSync(dbPath), false);
    assert.equal(fs.readFileSync(dbPath + "-wal", "utf8"), "pending");
  });
});

test("startup keeps a journaled backup intact and writes a separate snapshot", async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    (await openLocalDatabase({ dbPath })).close();
    fs.writeFileSync(dbPath + ".bak", "previous");
    fs.writeFileSync(dbPath + ".bak-wal", "pending");
    (await openLocalDatabase({ dbPath })).close();
    assert.equal(fs.readFileSync(dbPath + ".bak", "utf8"), "previous");
    assert.equal(fs.readFileSync(dbPath + ".bak-wal", "utf8"), "pending");
    assert.ok(fs.readdirSync(path.join(dir, "backups")).some((name) => name.includes(".startup.")));
  });
});

test("native SQLite replays a killed writer and checkpoints on normal exit", { skip: !native }, async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    const loader = pathToFileURL(path.resolve("scripts/ts-test-loader.mjs")).href;
    const register = `import { register } from "node:module"; register(${JSON.stringify(loader)}, import.meta.url);`;
    const run = (body: string) => spawnSync(process.execPath, [
      "--import", "data:text/javascript," + encodeURIComponent(register),
      "--input-type=module", "-e",
      `import { getLocalDatabase } from "./src/lib/local-db.ts";
       const db = await getLocalDatabase();
       ${body}`,
    ], { encoding: "utf8", timeout: 15000 });
    const killed = run(`
      db.exec("INSERT INTO app_state VALUES ('test', 'durable', 'now')");
      process.kill(process.pid, 'SIGKILL');
    `);
    assert.notEqual(killed.status, 0);
    assert.ok(fs.existsSync(dbPath + "-wal"), killed.stderr);
    const restarted = run(`
      if (db.get("SELECT value FROM app_state WHERE key='test'")?.value !== "durable") throw Error("lost row");
      process.exit(0);
    `);
    assert.equal(restarted.status, 0, restarted.stderr);
    assert.equal(fs.existsSync(dbPath + "-wal"), false);
    assert.equal(fs.existsSync(dbPath + "-shm"), false);
  });
});

test("rolling snapshots never evict migration or recovery backups", async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    (await openLocalDatabase({ dbPath })).close();
    const migration = backupFile(dbPath, "pre-migrate-db-v3");
    const recovery = backupFile(dbPath, "before-restore");
    assert.ok(migration && recovery);
    fs.utimesSync(migration, 1, 1);
    fs.utimesSync(recovery, 1, 1);
    for (let i = 0; i < 10; i++) backupFile(dbPath, "startup");
    assert.ok(fs.existsSync(migration));
    assert.ok(fs.existsSync(recovery));
    assert.equal(fs.readdirSync(path.join(dir, "backups")).filter(name => name.includes(".startup.")).length, 8);
  });
});

test("sql.js skips atomic persist on read-only transactions and persists migrations and writes", { skip: native }, async () => {
  await withTempEnv(async (dir) => {
    const dbPath = path.join(dir, "mellon.db");
    const resolvedDbPath = path.resolve(dbPath);
    const origRenameSync = fs.renameSync;
    let dbWrites = 0;
    fs.renameSync = function patchedRenameSync(oldPath, newPath) {
      if (path.resolve(String(newPath)) === resolvedDbPath) dbWrites += 1;
      return origRenameSync.call(this, oldPath, newPath);
    };
    try {
      const db = await openLocalDatabase({ dbPath });
      try {
        assert.equal(dbWrites, 1, "fresh DB migration must persist to disk");
        assert.ok(fs.existsSync(dbPath));

        dbWrites = 0;
        const tables = db.transaction(() =>
          db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'"),
        );
        assert.ok(tables.some((row) => row.name === "tracks"));
        assert.equal(dbWrites, 0, "read-only transaction must not persist");

        db.transaction(() => {
          db.run("INSERT INTO app_state VALUES ('a', '1', 'now')");
          db.transaction(() => {
            db.run("INSERT INTO app_state VALUES ('b', '2', 'now')");
          });
        });
        assert.equal(dbWrites, 1, "mutating transaction (including nested) must persist once");

        dbWrites = 0;
        assert.throws(() => {
          db.transaction(() => {
            db.run("INSERT INTO app_state VALUES ('c', '3', 'now')");
            throw new Error("rollback");
          });
        }, /rollback/);
        assert.equal(dbWrites, 0);
        assert.equal(db.transaction(() => db.get("SELECT value FROM app_state WHERE key = 'c'")), null);
        assert.equal(dbWrites, 0, "rolled-back mutating transaction must not poison next read-only tx");

        fs.writeFileSync(dbPath + "-wal", "pending");
        assert.throws(() => {
          db.transaction(() => {
            db.run("INSERT INTO app_state VALUES ('d', '4', 'now')");
          });
        }, /journal/i);
        fs.unlinkSync(dbPath + "-wal");
        assert.equal(db.transaction(() => db.get("SELECT value FROM app_state WHERE key = 'd'")), null);
        assert.equal(dbWrites, 0, "failed persist must not leave txDirty set for next read-only tx");
      } finally {
        db.close();
      }

      const reopened = await openLocalDatabase({ dbPath });
      try {
        assert.equal(reopened.get<{ user_version: number }>("PRAGMA user_version")?.user_version, reopened.schemaVersion);
        assert.equal(reopened.get<{ value: string }>("SELECT value FROM app_state WHERE key = 'b'")?.value, "2");
      } finally {
        reopened.close();
      }
    } finally {
      fs.renameSync = origRenameSync;
    }
  });
});
