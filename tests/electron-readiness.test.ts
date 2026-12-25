import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";
const { createReadySignalDetector, waitForServer, createBootReadinessGate } =
  createRequire(import.meta.url)("../electron/readiness.cjs");

async function startTempHttpServer(
  handler: http.RequestListener,
): Promise<{ server: http.Server; url: string; close: () => Promise<void> }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  return {
    server,
    url: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("createReadySignalDetector matches Ready in across split chunks, ANSI codes, and interleaved streams", () => {
  let count = 0;
  const detector = createReadySignalDetector(() => {
    count += 1;
  });

  assert.equal(detector.push("  ▲ Next.js 15.2.0\n  ✓ Re", "stdout"), false);
  assert.equal(detector.push("unrelated stderr warning\n", "stderr"), false);
  assert.equal(detector.push("ady ", "stdout"), false);
  assert.equal(detector.push("in 142ms\n", "stdout"), true);
  assert.equal(count, 1);
  assert.equal(detector.isMatched(), true);

  // Subsequent pushes must not fire onReady a second time.
  assert.equal(detector.push("Ready in 1ms\n", "stdout"), false);
  assert.equal(count, 1);

  // Split ANSI color escape across chunks should also match cleanly.
  let ansiHits = 0;
  const ansiDetector = createReadySignalDetector(() => {
    ansiHits += 1;
  });
  const esc = String.fromCharCode(27);
  assert.equal(ansiDetector.push(`${esc}[32mRea`, "stdout"), false);
  assert.equal(ansiDetector.push(`dy${esc}[0m in 88ms`, "stdout"), true);
  assert.equal(ansiHits, 1);
});

test("waitForServer fast path resolves via split Ready in chunks without redundant HTTP GET", async () => {
  let httpRequests = 0;
  const srv = await startTempHttpServer((_req, res) => {
    httpRequests += 1;
    res.writeHead(200);
    res.end("ok");
  });

  try {
    let resolveReady!: () => void;
    const readySignal = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const detector = createReadySignalDetector(() => resolveReady());

    const waitPromise = waitForServer(srv.url, {
      timeoutMs: 5000,
      readySignal,
      httpFallbackDelayMs: 300,
    });

    setTimeout(() => detector.push("✓ Read", "stdout"), 15);
    setTimeout(() => detector.push("y in 35ms\n", "stdout"), 30);

    await waitPromise;
    assert.equal(httpRequests, 0);
  } finally {
    await srv.close();
  }
});

test("waitForServer falls back to HTTP when Ready in is never emitted instead of hanging 90s", async () => {
  let httpRequests = 0;
  const srv = await startTempHttpServer((_req, res) => {
    httpRequests += 1;
    // Simulate a server returning 503 on first hit before becoming healthy.
    if (httpRequests === 1) {
      res.writeHead(503);
      res.end("booting");
      return;
    }
    res.writeHead(200);
    res.end("ok");
  });

  try {
    // Never resolves, simulating missing or reformatted Next.js startup banner.
    const neverReady = new Promise<void>(() => {});
    const started = Date.now();

    await waitForServer(srv.url, {
      timeoutMs: 5000,
      readySignal: neverReady,
      httpFallbackDelayMs: 50,
      httpPollIntervalMs: 30,
    });

    const elapsed = Date.now() - started;
    assert.ok(httpRequests >= 2, `expected HTTP fallback probes, got ${httpRequests}`);
    assert.ok(elapsed < 2000, `expected quick HTTP fallback resolution, took ${elapsed}ms`);
  } finally {
    await srv.close();
  }
});

test("waitForServer fails immediately when readySignal rejects on early child exit", async () => {
  let rejectReady!: (err: Error) => void;
  const readySignal = new Promise<void>((_resolve, reject) => {
    rejectReady = reject;
  });
  readySignal.catch(() => {});

  const started = Date.now();
  setTimeout(() => rejectReady(new Error("Next.js exited early with code 1.")), 25);

  await assert.rejects(
    () =>
      waitForServer("http://127.0.0.1:1", {
        timeoutMs: 10000,
        readySignal,
        httpFallbackDelayMs: 50,
      }),
    /Next\.js exited early with code 1/,
  );

  assert.ok(Date.now() - started < 1500);
});

test("createBootReadinessGate blocks navigation until both server readiness and session cookie priming finish", () => {
  const gate = createBootReadinessGate();

  assert.equal(gate.canNavigate(), false);
  assert.equal(gate.getReadyUrl(), null);
  assert.equal(gate.getReadyOrigin(), null);

  gate.setTarget("http://127.0.0.1:3933", "http://127.0.0.1:3933");
  assert.equal(gate.canNavigate(), false);
  assert.equal(gate.getReadyUrl(), null);
  assert.equal(gate.getReadyOrigin(), null);

  // Only cookie primed (managed boot overlap before serverReady) -> still blocked.
  gate.markCookiePrimed();
  assert.equal(gate.canNavigate(), false);
  assert.equal(gate.getReadyUrl(), null);
  assert.equal(gate.getReadyOrigin(), null);

  // Once serverReady also completes -> allowed.
  gate.markServerReady();
  assert.equal(gate.canNavigate(), true);
  assert.equal(gate.getReadyUrl(), "http://127.0.0.1:3933");
  assert.equal(gate.getReadyOrigin(), "http://127.0.0.1:3933");

  // Reverse order: serverReady before cookiePrimed (custom frontend URL flow) -> blocked until cookie primed.
  gate.setTarget("http://127.0.0.1:3000/study", "http://127.0.0.1:3000");
  gate.markServerReady();
  assert.equal(gate.canNavigate(), false);
  assert.equal(gate.getReadyUrl(), null);
  gate.markCookiePrimed();
  assert.equal(gate.canNavigate(), true);
  assert.equal(gate.getReadyUrl(), "http://127.0.0.1:3000/study");
  assert.equal(gate.getReadyOrigin(), "http://127.0.0.1:3000");
});
