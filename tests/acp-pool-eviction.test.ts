import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  clearPersistentAcpPoolForTests,
  evictIdleAcpRuntimes,
  getPersistentAcpRuntime,
  listPersistentAcpRuntimes,
} from "@/lib/acp/acp-runtime";

describe("ACP runtime pool idle & LRU eviction", () => {
  afterEach(() => {
    clearPersistentAcpPoolForTests();
  });

  it("evicts idle runtimes past the idle TTL", () => {
    const r1 = getPersistentAcpRuntime("claude", "/tmp/proj-a", {}, "track-1");
    const r2 = getPersistentAcpRuntime("claude", "/tmp/proj-a", {}, "track-2");
    r1.touch(1_000);
    r2.touch(9_000);

    const evicted = evictIdleAcpRuntimes(10_000, { idleTtlMs: 5_000, maxSize: 10 });
    assert.equal(evicted, 1);
    const remaining = listPersistentAcpRuntimes();
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0], r2);
  });

  it("evicts oldest idle runtimes when pool exceeds maxSize (LRU)", () => {
    const r1 = getPersistentAcpRuntime("claude", "/tmp/proj-a", {}, "track-1");
    const r2 = getPersistentAcpRuntime("claude", "/tmp/proj-a", {}, "track-2");
    const r3 = getPersistentAcpRuntime("claude", "/tmp/proj-a", {}, "track-3");
    r1.touch(100);
    r2.touch(300);
    r3.touch(200);

    const evicted = evictIdleAcpRuntimes(500, { idleTtlMs: 60_000, maxSize: 2 });
    assert.equal(evicted, 1);
    const remaining = listPersistentAcpRuntimes();
    assert.equal(remaining.length, 2);
    assert.ok(!remaining.includes(r1));
    assert.ok(remaining.includes(r2));
    assert.ok(remaining.includes(r3));
  });
});
