import fs from "node:fs";
import path from "node:path";
import { withTempEnv } from "./temp-env";
import test from "node:test";
import assert from "node:assert/strict";

import {
  createQuickCapture,
  deleteQuickCapture,
  listQuickCaptures,
  updateQuickCaptureStatus,
} from "@/lib/quick-captures-store";
import { closeLocalDatabase, getLocalDatabase } from "@/lib/local-db";

test("quick captures store creates, lists, promotes, and deletes captures in SQLite", async () => {
  await withTempEnv(async () => {
    const db = await getLocalDatabase();
    const origPersist = db.persist;
    const origRename = fs.renameSync;
    let explicitPersistCalls = 0;
    let atomicDbWrites = 0;
    db.persist = () => {
      explicitPersistCalls += 1;
      origPersist();
    };
    fs.renameSync = (oldPath, newPath) => {
      if (path.resolve(String(newPath)) === db.dbPath) atomicDbWrites += 1;
      return origRename(oldPath, newPath);
    };

    let saved;
    try {
      saved = await createQuickCapture({
        text: "Why does epoll ET require draining EAGAIN?",
        sourceTitle: "man 7 epoll",
      });
    } finally {
      fs.renameSync = origRename;
      db.persist = origPersist;
    }
    assert.equal(explicitPersistCalls, 0);
    if (db.kind === "sql.js") assert.equal(atomicDbWrites, 1);
    assert.ok(saved.id.startsWith("cap-"));
    closeLocalDatabase();

    const inbox = await listQuickCaptures("inbox");
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].sourceTitle, "man 7 epoll");

    const promoted = await updateQuickCaptureStatus(saved.id, "promoted");
    assert.equal(promoted, true);
    assert.equal((await listQuickCaptures("inbox")).length, 0);
    assert.equal((await listQuickCaptures("promoted")).length, 1);

    const removed = await deleteQuickCapture(saved.id);
    assert.equal(removed, true);
    assert.equal((await listQuickCaptures("all")).length, 0);
  });
});
