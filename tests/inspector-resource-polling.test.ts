import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { pollInspectorResources } from "@/components/harness/inspector-resource-polling";
import { buildResourceSnapshot, type ResourceSnapshot } from "@/lib/acp/resources";

test("inspector polls only while visible and discards requests after hide or close", async (t) => {
  const document = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  Object.assign(globalThis, { document, window: globalThis });
  t.mock.timers.enable({ apis: ["setInterval"] });

  const requests: { signal: AbortSignal | null | undefined; resolve: (response: Response) => void }[] = [];
  t.mock.method(globalThis, "fetch", (url: string, options: RequestInit) => {
    assert.equal(url, "/api/acp/resources");
    return new Promise<Response>((resolve) => requests.push({ signal: options.signal, resolve }));
  });
  const snapshot = await buildResourceSnapshot();
  const snapshots: ResourceSnapshot[] = [];
  const errors: string[] = [];
  const close = pollInspectorResources((data) => snapshots.push(data), (error) => errors.push(error));
  t.after(() => {
    close();
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "window");
  });

  function setVisibility(visibility: string) {
    document.visibilityState = visibility;
    document.dispatchEvent(new Event("visibilitychange"));
  }

  t.mock.timers.tick(60_000);
  assert.equal(requests.length, 0);
  setVisibility("visible");
  assert.equal(requests.length, 1);
  t.mock.timers.tick(2000);
  assert.equal(requests.length, 1);

  setVisibility("hidden");
  assert.equal(requests[0].signal?.aborted, true);
  t.mock.timers.tick(60_000);
  assert.equal(requests.length, 1);
  setVisibility("visible");
  assert.equal(requests.length, 2);
  requests[0].resolve(Response.json(snapshot));
  requests[1].resolve(new Response(null, { status: 500 }));
  await setImmediate();
  assert.deepEqual(snapshots, []);
  assert.deepEqual(errors, ["Resource probe failed"]);

  t.mock.timers.tick(1999);
  assert.equal(requests.length, 2);
  t.mock.timers.tick(1);
  assert.equal(requests.length, 3);
  requests[2].resolve(Response.json(snapshot));
  await setImmediate();
  assert.deepEqual(snapshots, [snapshot]);

  t.mock.timers.tick(2000);
  assert.equal(requests.length, 4);
  close();
  assert.equal(requests[3].signal?.aborted, true);
  requests[3].resolve(new Response(null, { status: 500 }));
  setVisibility("hidden");
  setVisibility("visible");
  t.mock.timers.tick(60_000);
  await setImmediate();
  assert.equal(requests.length, 4);
  assert.deepEqual(errors, ["Resource probe failed"]);
});
