"use client";

/**
 * Lightweight client bridge for non-FOUC preferences stored in SQLite `app_state`
 * under `pref:<key>` (synced via `PATCH /api/workspace`), with localStorage
 * acting only as a synchronous initial cache and one-time migration source.
 */

export interface LabDraftState {
  code: string;
  generation: number;
  failedAttempts: number;
  revealedHintCount: number;
  updatedAt: string;
}

export type LabDraftsMap = Record<string, LabDraftState>;

const PREFS_CACHE_KEY = "__mellon_sqlite_prefs_cache_v1__";
const PENDING_PATCH_KEY = "__mellon_sqlite_prefs_pending_v1__";
const FLUSH_TIMER_KEY = "__mellon_sqlite_prefs_timer_v1__";

function getCache(): Record<string, unknown> {
  const g = globalThis as Record<string, unknown>;
  if (!g[PREFS_CACHE_KEY]) g[PREFS_CACHE_KEY] = {};
  return g[PREFS_CACHE_KEY] as Record<string, unknown>;
}

function getPending(): Record<string, unknown> {
  const g = globalThis as Record<string, unknown>;
  if (!g[PENDING_PATCH_KEY]) g[PENDING_PATCH_KEY] = {};
  return g[PENDING_PATCH_KEY] as Record<string, unknown>;
}

/** Called once after `GET /api/workspace` resolves to seed the in-memory preference cache. */
export function hydratePreferencesFromWorkspace(
  preferences: Record<string, unknown> | undefined,
): void {
  if (!preferences || typeof preferences !== "object") return;
  const cache = getCache();
  for (const [k, v] of Object.entries(preferences)) {
    cache[k] = v;
  }
}

export function getCachedPreference<T>(key: string, fallback: T): T {
  const cache = getCache();
  if (key in cache && cache[key] !== undefined && cache[key] !== null) {
    return cache[key] as T;
  }
  return fallback;
}

function scheduleFlush(): void {
  if (typeof window === "undefined") return;
  const g = globalThis as Record<string, unknown>;
  if (g[FLUSH_TIMER_KEY]) return;
  g[FLUSH_TIMER_KEY] = window.setTimeout(() => {
    delete g[FLUSH_TIMER_KEY];
    const pending = getPending();
    const entries = Object.entries(pending);
    if (entries.length === 0) return;
    const payload: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      payload[k] = v;
      delete pending[k];
    }
    void fetch("/api/workspace", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preferences: payload }),
      keepalive: true,
    }).catch(() => {
      // Non-fatal: localStorage fallback still retains latest value on this origin.
    });
  }, 350);
}

export function setPreference<T>(key: string, value: T | null): void {
  const cache = getCache();
  if (value === null) {
    delete cache[key];
  } else {
    cache[key] = value;
  }
  getPending()[key] = value;
  scheduleFlush();
}

const LAB_DRAFTS_LS_KEY = "mellon-lab-drafts:v1";

export function loadLabDraft(labId: string): LabDraftState | null {
  const cached = getCachedPreference<LabDraftsMap>("labDrafts", {});
  if (cached[labId]) return cached[labId];
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAB_DRAFTS_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LabDraftsMap;
    return parsed && typeof parsed === "object" ? (parsed[labId] ?? null) : null;
  } catch {
    return null;
  }
}

export function saveLabDraft(labId: string, draft: LabDraftState | null): void {
  const existing = { ...getCachedPreference<LabDraftsMap>("labDrafts", {}) };
  if (draft === null) {
    delete existing[labId];
  } else {
    existing[labId] = draft;
    // Cap stored lab drafts to the 40 most recently updated labs so app_state stays compact.
    const keys = Object.keys(existing);
    if (keys.length > 40) {
      keys
        .sort((a, b) => (existing[a]?.updatedAt || "").localeCompare(existing[b]?.updatedAt || ""))
        .slice(0, keys.length - 40)
        .forEach((k) => {
          delete existing[k];
        });
    }
  }
  setPreference("labDrafts", existing);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LAB_DRAFTS_LS_KEY, JSON.stringify(existing));
    } catch {
      // ignore quota errors
    }
  }
}
