import type { LearningMode } from "@/lib/acp/protocol";
import { getCachedPreference, setPreference } from "@/lib/preferences-sync";

export type BuiltinShortcutAction =
  | "commandPalette"
  | "filterTracks"
  | "newTrack"
  | "toggleSidebar"
  | "focusPrompt"
  | "modelPicker"
  | "prevTrack"
  | "nextTrack"
  | "openSettings"
  | "openUsage"
  | "toggleInspector"
  | "openSetup"
  | "cycleLearningMode"
  | "toggleTheme"
  | "stopGeneration"
  | "stashMessage";

export interface BuiltinShortcutDef {
  id: BuiltinShortcutAction;
  label: string;
  category: "Navigation" | "Composer" | "Panels" | "Study";
  defaultCombo: string;
}

export type CustomShortcutKind = "prompt" | "prefill" | "mode" | "runtime";

export interface CustomShortcut {
  id: string;
  label: string;
  combo: string;
  kind: CustomShortcutKind;
  /** Prompt text (for prompt/prefill), LearningMode (for mode), or AcpAgentId (for runtime). */
  payload: string;
}

export interface KeybindConfig {
  overrides: Partial<Record<BuiltinShortcutAction, string>>;
  custom: CustomShortcut[];
}

export const KEYBINDS_STORAGE_KEY = "mellon-keybinds:v1";

export const BUILTIN_SHORTCUTS: BuiltinShortcutDef[] = [
  { id: "commandPalette", label: "Open command palette", category: "Navigation", defaultCombo: "Mod+K" },
  { id: "filterTracks", label: "Filter sidebar tracks", category: "Navigation", defaultCombo: "Mod+Shift+F" },
  { id: "newTrack", label: "New track / stash draft", category: "Navigation", defaultCombo: "Alt+N" },
  { id: "toggleSidebar", label: "Toggle sidebar", category: "Navigation", defaultCombo: "Mod+B" },
  { id: "prevTrack", label: "Previous track", category: "Navigation", defaultCombo: "Alt+ArrowUp" },
  { id: "nextTrack", label: "Next track", category: "Navigation", defaultCombo: "Alt+ArrowDown" },
  { id: "focusPrompt", label: "Focus prompt box", category: "Composer", defaultCombo: "Mod+/" },
  { id: "stashMessage", label: "Stash / pop draft message", category: "Composer", defaultCombo: "Mod+S" },
  { id: "modelPicker", label: "Open model picker", category: "Composer", defaultCombo: "Mod+M" },
  { id: "stopGeneration", label: "Stop active generation", category: "Composer", defaultCombo: "Escape" },
  { id: "cycleLearningMode", label: "Cycle learning mode (/explain, /plan, …)", category: "Study", defaultCombo: "Alt+M" },
  { id: "openSetup", label: "Open track setup", category: "Study", defaultCombo: "Mod+Shift+S" },
  { id: "openSettings", label: "Open settings", category: "Panels", defaultCombo: "Mod+," },
  { id: "openUsage", label: "Open usage dashboard", category: "Panels", defaultCombo: "Mod+Shift+U" },
  { id: "toggleInspector", label: "Toggle ACP wire inspector", category: "Panels", defaultCombo: "Mod+J" },
  { id: "toggleTheme", label: "Toggle dark / light theme", category: "Panels", defaultCombo: "Alt+T" },
];

export const DEFAULT_KEYBIND_CONFIG: KeybindConfig = {
  overrides: {},
  custom: [],
};

const MODIFIER_ONLY_KEYS = new Set(["Control", "Meta", "Alt", "Shift", "OS", "AltGraph"]);

function normalizeKeyName(key: string): string {
  if (key === " ") return "Space";
  if (key.length === 1) return key.toUpperCase();
  return key;
}

/** Converts a KeyboardEvent into a canonical combo string like "Mod+Shift+U" or "Alt+ArrowUp". */
export function eventToCombo(e: KeyboardEvent): string | null {
  if (MODIFIER_ONLY_KEYS.has(e.key)) return null;
  const parts: string[] = [];
  if (e.metaKey || e.ctrlKey) parts.push("Mod");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey && e.key.length > 1) {
    parts.push("Shift");
  } else if (e.shiftKey && /^[a-zA-Z]$/.test(e.key)) {
    parts.push("Shift");
  }
  parts.push(normalizeKeyName(e.key));
  return parts.join("+");
}

export function getEffectiveCombo(config: KeybindConfig, id: BuiltinShortcutAction): string {
  const override = config.overrides[id];
  if (override !== undefined) return override;
  return BUILTIN_SHORTCUTS.find((s) => s.id === id)?.defaultCombo ?? "";
}

export function matchesCombo(e: KeyboardEvent, combo: string): boolean {
  if (!combo) return false;
  const tokens = combo.split("+").filter(Boolean);
  if (tokens.length === 0) return false;

  const keyToken = tokens[tokens.length - 1];
  const mods = new Set(tokens.slice(0, -1));

  const wantMod = mods.has("Mod");
  const wantAlt = mods.has("Alt");
  const wantShift = mods.has("Shift");

  const hasMod = e.metaKey || e.ctrlKey;
  if (hasMod !== wantMod) return false;
  if (e.altKey !== wantAlt) return false;

  // For symbol keys like "/" or "?", Shift may be implicit on some layouts; enforce Shift strictly for letters & named keys.
  const isLetterOrNamed = keyToken.length > 1 || /^[A-Z]$/.test(keyToken);
  if (isLetterOrNamed && e.shiftKey !== wantShift) return false;

  if (normalizeKeyName(e.key).toLowerCase() === keyToken.toLowerCase()) return true;

  // macOS Option+letter produces composed characters (Option+N -> "ñ"), and non-Latin
  // layouts change e.key entirely. Fall back to the physical key code for letters/digits.
  if (/^[A-Z]$/.test(keyToken)) return e.code === `Key${keyToken}`;
  if (/^[0-9]$/.test(keyToken)) return e.code === `Digit${keyToken}`;
  return false;
}

export function formatCombo(combo: string): string {
  if (!combo) return "Unbound";
  return combo
    .split("+")
    .map((part) => {
      switch (part) {
        case "Mod":
          return "⌘/Ctrl";
        case "Shift":
          return "⇧";
        case "Alt":
          return "Alt";
        case "ArrowUp":
          return "↑";
        case "ArrowDown":
          return "↓";
        case "ArrowLeft":
          return "←";
        case "ArrowRight":
          return "→";
        case "Escape":
          return "Esc";
        default:
          return part;
      }
    })
    .join(" + ");
}

export function loadKeybindConfig(): KeybindConfig {
  const cached = getCachedPreference<Partial<KeybindConfig> | null>("keybinds", null);
  if (cached && typeof cached === "object") {
    return {
      overrides: cached.overrides && typeof cached.overrides === "object" ? cached.overrides : {},
      custom: Array.isArray(cached.custom)
        ? cached.custom.filter(
            (item) =>
              item &&
              typeof item.id === "string" &&
              typeof item.label === "string" &&
              typeof item.combo === "string" &&
              typeof item.payload === "string",
          )
        : [],
    };
  }
  try {
    const raw = window.localStorage.getItem(KEYBINDS_STORAGE_KEY);
    if (!raw) return DEFAULT_KEYBIND_CONFIG;
    const parsed = JSON.parse(raw) as Partial<KeybindConfig>;
    return {
      overrides: parsed.overrides && typeof parsed.overrides === "object" ? parsed.overrides : {},
      custom: Array.isArray(parsed.custom)
        ? parsed.custom.filter(
            (item) =>
              item &&
              typeof item.id === "string" &&
              typeof item.label === "string" &&
              typeof item.combo === "string" &&
              typeof item.payload === "string",
          )
        : [],
    };
  } catch {
    return DEFAULT_KEYBIND_CONFIG;
  }
}

export function saveKeybindConfig(config: KeybindConfig): void {
  setPreference("keybinds", config);
  try {
    window.localStorage.setItem(KEYBINDS_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

export const LEARNING_MODES_ORDER: LearningMode[] = [
  "explain",
  "plan",
  "feynman",
  "quiz",
  "code",
  "crucible",
];
