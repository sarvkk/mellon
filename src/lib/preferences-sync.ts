"use client";

/**
 * Lightweight client bridge for non-FOUC preferences stored in SQLite `app_state`
 * under `pref:<key>` (synced via `PATCH /api/workspace`), with localStorage
 * acting only as a synchronous initial cache and one-time migration source.
 */

export interface LabRun {
  generation: number;
  code: string;
  results: import("./interactive-labs").RefereeCheckResult[];
  error: string | null;
  stdout: string | null;
}

export interface LabDraftState {
  runs?: LabRun[];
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

let flushing = false;

export function retryPreferences(): void {
  if (typeof window === "undefined" || flushing) return;
  const g = globalThis as Record<string, unknown>;
  if (g[FLUSH_TIMER_KEY]) return;
  g[FLUSH_TIMER_KEY] = window.setTimeout(async () => {
    delete g[FLUSH_TIMER_KEY];
    const pending = getPending();
    const payload = { ...pending };
    if (!Object.keys(payload).length) return;
    for (const key of Object.keys(payload)) delete pending[key];
    flushing = true;
    try {
      const response = await fetch("/api/workspace", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: payload }),
      });
      if (!response.ok) throw new Error("Workspace update failed");
      window.dispatchEvent(new Event("mellon:preferences-saved"));
    } catch {
      // A newer edit queued during the request always wins over failed data.
      for (const [key, value] of Object.entries(payload)) {
        if (!(key in pending)) pending[key] = value;
      }
      window.dispatchEvent(new Event("mellon:preferences-failed"));
      return;
    } finally {
      flushing = false;
    }
    if (Object.keys(pending).length) retryPreferences();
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
  retryPreferences();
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
