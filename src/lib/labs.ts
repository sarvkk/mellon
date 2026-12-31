import type { AcpConfigOptionValue } from "./acp/protocol";
import { getCachedPreference, setPreference } from "./preferences-sync";

export interface LabsSettings {
  economyMode: boolean;
  blindRecall: boolean;
  closedBookReader: boolean;
}

export const DEFAULT_LABS_SETTINGS: LabsSettings = {
  economyMode: false,
  blindRecall: false,
  closedBookReader: false,
};

export const LABS_STORAGE_KEY = "mellon:labs:v1";
export const LABS_CHANGE_EVENT = "mellon:labs-change";

export const ECONOMY_MODE_PROMPT_HINT =
  "Economy mode is active: keep answers concise and focused, and skip redundant tool calls or file reads unless strictly needed.";

let economyBypassOnce = false;

export function parseLabsSettings(raw: unknown): LabsSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_LABS_SETTINGS };
  const record = raw as Record<string, unknown>;
  return {
    economyMode: record.economyMode === true,
    blindRecall: record.blindRecall === true,
    closedBookReader: record.closedBookReader === true,
  };
}

export function readLabsSettings(): LabsSettings {
  const cached = getCachedPreference<unknown>("labs", null);
  if (cached && typeof cached === "object") {
    return parseLabsSettings(cached);
  }
  if (typeof window === "undefined") return { ...DEFAULT_LABS_SETTINGS };
  try {
    const stored = window.localStorage.getItem(LABS_STORAGE_KEY);
    if (!stored) return { ...DEFAULT_LABS_SETTINGS };
    return parseLabsSettings(JSON.parse(stored));
  } catch {
    return { ...DEFAULT_LABS_SETTINGS };
  }
}

function dispatchLabsChange(settings: LabsSettings): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<LabsSettings>(LABS_CHANGE_EVENT, { detail: settings }));
}

export function writeLabsSettings(patch: Partial<LabsSettings>): LabsSettings {
  const next = parseLabsSettings({ ...readLabsSettings(), ...patch });
  if (!next.economyMode) economyBypassOnce = false;
  setPreference("labs", next);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LABS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  dispatchLabsChange(next);
  return next;
}

export function hydrateLabsSettings(raw: unknown): LabsSettings {
  const next = parseLabsSettings(raw);
  if (!next.economyMode) economyBypassOnce = false;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LABS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  dispatchLabsChange(next);
  return next;
}

export function isEconomyBypassedOnce(): boolean {
  return economyBypassOnce;
}

export function setEconomyBypassOnce(bypass: boolean): void {
  economyBypassOnce = bypass;
  dispatchLabsChange(readLabsSettings());
}

export function consumeEconomyBypassOnce(): boolean {
  if (!economyBypassOnce) return false;
  economyBypassOnce = false;
  dispatchLabsChange(readLabsSettings());
  return true;
}

export function subscribeLabsSettings(listener: (settings: LabsSettings) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<LabsSettings>).detail;
    listener(detail ? parseLabsSettings(detail) : readLabsSettings());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === LABS_STORAGE_KEY) {
      listener(readLabsSettings());
    }
  };
  window.addEventListener(LABS_CHANGE_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(LABS_CHANGE_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Picks the lowest-cost reasoning effort option available for Economy mode.
 */
export function resolveEconomyEffort(
  options?: AcpConfigOptionValue[],
): string {
  if (options && options.length > 0) {
    const preferredOrder = ["minimal", "low", "none"];
    for (const target of preferredOrder) {
      const match = options.find((opt) => opt.value.toLowerCase() === target);
      if (match) return match.value;
    }
  }
  return "low";
}

/**
 * Avoids priority/fast service tiers when Economy mode is active.
 */
export function resolveEconomySpeed(
  options: AcpConfigOptionValue[],
  fallback?: string,
): string | undefined {
  if (options.length === 0) {
    return fallback && fallback.toLowerCase() === "fast" ? "default" : fallback;
  }
  const preferredOrder = ["flex", "default", "standard"];
  for (const target of preferredOrder) {
    const match = options.find((opt) => opt.value.toLowerCase() === target);
    if (match) return match.value;
  }
  const nonFast = options.find((opt) => opt.value.toLowerCase() !== "fast");
  return nonFast?.value ?? fallback;
}

export function applyEconomyPromptHint(
  basePrompt: string | undefined,
  economyMode: boolean,
): string | undefined {
  if (!economyMode) return basePrompt;
  const trimmed = basePrompt?.trim();
  if (!trimmed) return ECONOMY_MODE_PROMPT_HINT;
  if (trimmed.includes(ECONOMY_MODE_PROMPT_HINT)) return trimmed;
  return `${trimmed}\n\n${ECONOMY_MODE_PROMPT_HINT}`;
}
