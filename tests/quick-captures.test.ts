import { withTempEnv } from "./temp-env";
import test from "node:test";
import assert from "node:assert/strict";

import {
  createQuickCapture,
  deleteQuickCapture,
  listQuickCaptures,
  updateQuickCaptureStatus,
} from "@/lib/quick-captures-store";
import { closeLocalDatabase } from "@/lib/local-db";

test("quick captures store creates, lists, promotes, and deletes captures in SQLite", async () => {
  await withTempEnv(async () => {
    const saved = await createQuickCapture({
      text: "Why does epoll ET require draining EAGAIN?",
      sourceTitle: "man 7 epoll",
    });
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
