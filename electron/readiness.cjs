const net = require("node:net");
const { setTimeout: delay } = require("node:timers/promises");
const { stripVTControlCharacters } = require("node:util");

/**
 * Detects a readiness marker across arbitrarily split stdout/stderr chunks.
 * Keeps a bounded rolling buffer per stream so interleaved streams or split
 * tokens (e.g. "Read" + "y in 120ms", or split ANSI codes) still match.
 */
function createReadySignalDetector(onReady) {
  let matched = false;
  const buffers = new Map();

  return {
    push(chunk, streamKey = "default") {
      if (matched || chunk == null) return false;
      const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
      if (!text) return false;
      const next = (buffers.get(streamKey) || "") + text;
      buffers.set(streamKey, next.slice(-4096));
      if (/\bReady in\b/.test(stripVTControlCharacters(next))) {
        matched = true;
        buffers.clear();
        onReady();
        return true;
      }
      return false;
    },
    isMatched() {
      return matched;
    },
  };
}

function canConnectLoopback(port, host = "127.0.0.1", timeoutMs = 250) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.once("timeout", () => done(false));
  });
}

// The Next banner saves a redundant render of /. If logging is disabled or
// the format changes, fall back to probing HTTP within the same deadline.
async function waitForServer(url, {
  timeoutMs = 90000,
  readySignal,
  getProcessState,
  httpFallbackDelayMs = 1500,
  httpPollIntervalMs = 100,
} = {}) {
  const deadline = Date.now() + timeoutMs;
  const parsed = new URL(url);
  const port = Number(parsed.port) || (parsed.protocol === "https:" ? 443 : 80);
  const host = parsed.hostname === "localhost" ? "127.0.0.1" : parsed.hostname;
  let lastError = "";
  if (readySignal) {
    const banner = await Promise.race([
      readySignal.then(() => true),
      delay(Math.min(httpFallbackDelayMs, timeoutMs), false, { ref: false }),
    ]);
    if (banner && await canConnectLoopback(port, host)) return;
  }

  while (Date.now() < deadline) {
    const state = getProcessState?.();
    if (state?.exited) throw new Error(`Next.js exited early with code ${state.exitCode}.`);
    try {
      const signal = AbortSignal.timeout(Math.max(1, Math.min(3000, deadline - Date.now())));
      const response = await fetch(url, { signal });
      await response.body?.cancel();
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (err) {
      lastError = err.message;
    }
    await delay(httpPollIntervalMs);
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError}`);
}

/**
 * Tracks whether both server readiness and session cookie priming have
 * completed before any window, tray action, shortcut, or macOS `activate`
 * event is allowed to navigate.
 */
function createBootReadinessGate() {
  const state = {
    url: null,
    origin: null,
    serverReady: false,
    cookiePrimed: false,
  };

  function canNavigate() {
    return Boolean(state.url && state.origin && state.serverReady && state.cookiePrimed);
  }

  return {
    setTarget(url, origin) {
      state.url = url || null;
      state.origin = origin || null;
      state.serverReady = false;
      state.cookiePrimed = false;
    },
    markServerReady() {
      state.serverReady = true;
    },
    markCookiePrimed() {
      state.cookiePrimed = true;
    },
    canNavigate,
    getReadyUrl() {
      return canNavigate() ? state.url : null;
    },
    getReadyOrigin() {
      return canNavigate() ? state.origin : null;
    },
  };
}

function tryBindPort(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      const boundPort = typeof address === "object" && address ? address.port : port;
      server.close(() => resolve(boundPort));
    });
  });
}

module.exports = {
  tryBindPort,
  createReadySignalDetector,
  waitForServer,
  createBootReadinessGate,
};
