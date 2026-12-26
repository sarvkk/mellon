/**
 * Local perceived-performance telemetry for Mellon.
 * Records four separate milestones using the browser Performance API and exposes
 * a read-only snapshot on `window.__mellonPerf` for diagnostics and E2E tests.
 * Never transmits metrics off-device.
 */

export interface TrackReopenSample {
  trackId: string;
  turnCount: number;
  durationMs: number;
}

export interface MellonPerfSnapshot {
  coldStartToComposerMs: number | null;
  modelReadinessMs: number | null;
  lastModelProbeMs: number | null;
  firstAnswerMs: number | null;
  lastAnswerMs: number | null;
  lastTrackReopen: TrackReopenSample | null;
}

declare global {
  interface Window {
    __mellonPerf?: MellonPerfSnapshot;
  }
}

const state: MellonPerfSnapshot = {
  coldStartToComposerMs: null,
  modelReadinessMs: null,
  lastModelProbeMs: null,
  firstAnswerMs: null,
  lastAnswerMs: null,
  lastTrackReopen: null,
};

function roundMs(value: number): number {
  return Math.max(0, Math.round(value * 10) / 10);
}

function syncWindow(): void {
  if (typeof window === "undefined") return;
  window.__mellonPerf = { ...state };
}

function safeMark(name: string): void {
  if (typeof performance === "undefined" || typeof performance.mark !== "function") return;
  try {
    performance.mark(name);
  } catch {
    // Ignore unsupported performance environments.
  }
}

function safeMeasure(name: string, startMark?: string, endMark?: string): void {
  if (typeof performance === "undefined" || typeof performance.measure !== "function") return;
  try {
    if (startMark && endMark) performance.measure(name, startMark, endMark);
    else performance.measure(name);
  } catch {
    // Ignore missing marks.
  }
}

export function markComposerUsable(): void {
  if (typeof performance === "undefined" || state.coldStartToComposerMs !== null) return;
  state.coldStartToComposerMs = roundMs(performance.now());
  safeMark("mellon:composer-usable");
  safeMeasure("mellon:cold-start-to-composer");
  syncWindow();
}

export function markModelReady(probeDurationMs: number): void {
  if (typeof performance === "undefined") return;
  const duration = roundMs(probeDurationMs);
  state.lastModelProbeMs = duration;
  if (state.modelReadinessMs === null) {
    state.modelReadinessMs = roundMs(performance.now());
    safeMark("mellon:model-ready");
    safeMeasure("mellon:cold-start-to-model-ready");
  }
  syncWindow();
}

export function markAnswerReceived(turnDurationMs: number): void {
  if (typeof performance === "undefined") return;
  const duration = roundMs(turnDurationMs);
  state.lastAnswerMs = duration;
  if (state.firstAnswerMs === null) {
    state.firstAnswerMs = duration;
    safeMark("mellon:first-answer");
  }
  syncWindow();
}

export function startTrackReopenMeasure(trackId: string, turnCount: number): () => void {
  if (typeof performance === "undefined" || typeof window === "undefined") return () => {};
  const start = performance.now();
  let cancelled = false;
  const finish = () => {
    if (cancelled) return;
    const durationMs = roundMs(performance.now() - start);
    state.lastTrackReopen = { trackId, turnCount, durationMs };
    safeMark("mellon:track-reopened");
    syncWindow();
  };
  const raf = window.requestAnimationFrame(() => window.requestAnimationFrame(finish));
  return () => {
    cancelled = true;
    window.cancelAnimationFrame(raf);
  };
}

export function getPerfSnapshot(): MellonPerfSnapshot {
  return { ...state };
}

export function resetPerfMetricsForTest(): void {
  state.coldStartToComposerMs = null;
  state.modelReadinessMs = null;
  state.lastModelProbeMs = null;
  state.firstAnswerMs = null;
  state.lastAnswerMs = null;
  state.lastTrackReopen = null;
  syncWindow();
}
