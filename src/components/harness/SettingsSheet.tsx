"use client";

import * as React from "react";
import { Select } from "@base-ui/react/select";
import { Switch } from "@base-ui/react/switch";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  Gauge,
  Keyboard,
  Monitor,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Sun,
  Terminal,
  Trash2,
  User,
  Wrench,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { cn } from "@/lib/utils";
import {
  ACP_AGENT_IDS,
  ACP_AGENTS,
  type AcpAgentId,
  type AcpBinaryStatus,
  type AcpConfigOptionValue,
  type AcpSessionInfo,
} from "@/lib/acp/protocol";
import {
  HTTP_PROVIDER_PRESETS,
  type ApiStandard,
  type HttpProviderConfig,
  type HttpProviderId,
} from "@/lib/llm/providers";
import {
  BUILTIN_SHORTCUTS,
  LEARNING_MODES_ORDER,
  eventToCombo,
  formatCombo,
  getEffectiveCombo,
  type BuiltinShortcutAction,
  type CustomShortcut,
  type CustomShortcutKind,
  type KeybindConfig,
} from "@/lib/keybinds";
import type { ReleaseInfo } from "@/lib/changelog";
import {
  FOCUS_TOPIC_PRESETS,
  compileLearnerSystemPrompt,
  type FrictionLevel,
  type LearnerLevel,
  type LearnerProfile,
  type ResponseStyle,
} from "@/lib/learner-profile";
import type { LearningMode } from "@/lib/acp/protocol";

const STORAGE_KEY = "mellon-theme";
export const THEME_CHANGE_EVENT = "mellon-theme-change";
const LEGACY_STORAGE_KEY = "learnharness-theme";
const PRESET_STORAGE_KEY = "mellon-preset";
const CONTRAST_STORAGE_KEY = "mellon-contrast";
const GLASS_STORAGE_KEY = "mellon-glass";
const CHAT_WIDTH_STORAGE_KEY = "mellon-chat-width";
const INTERFACE_SIZE_STORAGE_KEY = "mellon-interface-size";
const MONO_SIZE_STORAGE_KEY = "mellon-mono-size";
const WORD_WRAP_STORAGE_KEY = "mellon-word-wrap";
const CUSTOM_THEMES_STORAGE_KEY = "mellon-custom-themes";

type ThemeMode = "system" | "dark" | "light";
type ThemePreset = string;
type SettingsSection =
  | "learner"
  | "appearance"
  | "agents"
  | "shortcuts"
  | "system";

interface CustomTheme {
  id: string;
  label: string;
  canvas: string;
  surface: string;
  brand: string;
  foreground: string;
  sidebar: string;
}

interface ThemeSwatchPalette {
  canvas: string;
  surface: string;
  sidebar: string;
  line: string;
  fg: string;
  brand: string;
}

const THEME_PRESETS: Array<{
  id: ThemePreset;
  label: string;
  dark: ThemeSwatchPalette;
  light: ThemeSwatchPalette;
}> = [
  {
    id: "slate",
    label: "Slate (T3)",
    dark: {
      canvas: "#12151a",
      surface: "#191e25",
      sidebar: "#161a20",
      line: "#262d38",
      fg: "#dce2ec",
      brand: "#6ba7d6",
    },
    light: {
      canvas: "#f4f6f9",
      surface: "#ffffff",
      sidebar: "#edf1f6",
      line: "#d8dfe9",
      fg: "#1b222c",
      brand: "#2f6fa3",
    },
  },
  {
    id: "true-dark",
    label: "True Dark",
    dark: {
      canvas: "#000000",
      surface: "#0c0c0d",
      sidebar: "#060607",
      line: "#202024",
      fg: "#dcdcd8",
      brand: "#c9a86a",
    },
    light: {
      canvas: "#f8f8f7",
      surface: "#ffffff",
      sidebar: "#f0f0ee",
      line: "#e2e2df",
      fg: "#1c1c1a",
      brand: "#7d6129",
    },
  },
  {
    id: "t3-chat",
    label: "T3 Chat",
    dark: {
      canvas: "#171318",
      surface: "#1d181f",
      sidebar: "#1d171e",
      line: "#382d39",
      fg: "#efe8ed",
      brand: "#db95b1",
    },
    light: {
      canvas: "#f7eff3",
      surface: "#fdf7fa",
      sidebar: "#f0e4ea",
      line: "#e0cdd6",
      fg: "#2b1d24",
      brand: "#a35275",
    },
  },
  {
    id: "grove",
    label: "Grove",
    dark: {
      canvas: "#141a16",
      surface: "#1a211c",
      sidebar: "#181f1a",
      line: "#303a32",
      fg: "#e5eee5",
      brand: "#91b09a",
    },
    light: {
      canvas: "#eff4ef",
      surface: "#f7faf7",
      sidebar: "#e5eee6",
      line: "#d0dfd1",
      fg: "#1b281d",
      brand: "#3f6e49",
    },
  },
  {
    id: "ocean",
    label: "Ocean",
    dark: {
      canvas: "#11171d",
      surface: "#172027",
      sidebar: "#151e24",
      line: "#293743",
      fg: "#e5edf2",
      brand: "#83b4d1",
    },
    light: {
      canvas: "#edf3f7",
      surface: "#f7fafc",
      sidebar: "#e3ecf3",
      line: "#cbd9e4",
      fg: "#182530",
      brand: "#2c658a",
    },
  },
  {
    id: "ember",
    label: "Ember",
    dark: {
      canvas: "#1b1714",
      surface: "#211d19",
      sidebar: "#201b17",
      line: "#3a3028",
      fg: "#efe8df",
      brand: "#d09a72",
    },
    light: {
      canvas: "#f7f1ea",
      surface: "#fcf8f3",
      sidebar: "#efe6db",
      line: "#dfd0bf",
      fg: "#2c2017",
      brand: "#9a5a32",
    },
  },
  {
    id: "iris",
    label: "Iris",
    dark: {
      canvas: "#17151b",
      surface: "#1d1a22",
      sidebar: "#1c1921",
      line: "#352f3d",
      fg: "#ece8f0",
      brand: "#b89bd8",
    },
    light: {
      canvas: "#f3eff8",
      surface: "#faf8fd",
      sidebar: "#eae3f3",
      line: "#d7cce6",
      fg: "#231d2d",
      brand: "#6f52a0",
    },
  },
];

const CHAT_WIDTH_OPTIONS = [
  { value: "660", label: "Narrow" },
  { value: "760", label: "Default" },
  { value: "900", label: "Wide" },
  { value: "1120", label: "Full" },
] as const;

const NAV_ITEMS: Array<{
  id: SettingsSection;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: "learner",
    label: "Learning",
    description: "Your learning priorities, productive friction level, and personal tutoring system prompt.",
    icon: User,
  },
  {
    id: "appearance",
    label: "Appearance",
    description: "Theme presets, color mode, reading width, and typography comfort.",
    icon: Palette,
  },
  {
    id: "agents",
    label: "Models & Agents",
    description: "Local ACP coding agents, Ollama, and hosted API providers.",
    icon: Cpu,
  },
  {
    id: "shortcuts",
    label: "Shortcuts",
    description: "Rebind built-in keybinds or add custom shortcuts for prompts, modes, and runtimes.",
    icon: Keyboard,
  },
  {
    id: "system",
    label: "Tools & Info",
    description: "Diagnostics and runtime environment details.",
    icon: Wrench,
  },
];

function applyTheme(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === "system") {
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
  } else {
    root.classList.toggle("dark", mode === "dark");
    root.style.colorScheme = mode;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}

function readTheme(): ThemeMode {
  try {
    const stored =
      window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (stored === "system" || stored === "dark" || stored === "light") return stored;
  } catch {
    // ignore
  }
  return "system";
}

function readPreset(): ThemePreset {
  try {
    const stored = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (
      THEME_PRESETS.some((preset) => preset.id === stored) ||
      stored?.startsWith("custom:")
    ) {
      return stored as ThemePreset;
    }
  } catch {
    // ignore
  }
  return "slate";
}

function readNumber(key: string, fallback: number) {
  try {
    const stored = window.localStorage.getItem(key);
    if (stored === null || stored.trim() === "") return fallback;
    const value = Number(stored);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  } catch {
    return fallback;
  }
}

function readBoolean(key: string, fallback: boolean) {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? fallback : stored === "true";
  } catch {
    return fallback;
  }
}

function StyledSelect({
  value,
  options,
  onValueChange,
  ariaLabel,
}: {
  value: string;
  options: { value: string; label: string; description?: string }[];
  onValueChange: (value: string) => void;
  ariaLabel: string;
}) {
  const selected = options.find((o) => o.value === value) ?? options[0];
  return (
    <Select.Root
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(String(next));
      }}
    >
      <Select.Trigger
        aria-label={ariaLabel}
        className="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-line bg-panel px-2.5 text-left text-[12px] text-ink outline-none transition-colors hover:border-line-strong focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
      >
        <Select.Value>
          <span className="truncate">{selected?.label ?? value}</span>
        </Select.Value>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-dim" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner side="bottom" align="start" sideOffset={4} className="z-[70]">
          <Select.Popup className="max-h-64 min-w-[var(--anchor-width)] overflow-y-auto rounded-lg border border-line bg-panel p-1 text-ink shadow-xl outline-none transition-[opacity,transform] duration-150 data-[starting-style]:opacity-0 data-[starting-style]:-translate-y-1 data-[ending-style]:opacity-0">
            {options.map((opt) => (
              <Select.Item
                key={opt.value}
                value={opt.value}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-[12px] text-ink outline-none transition-colors data-[highlighted]:bg-panel-2 data-[selected]:font-medium"
              >
                <div className="min-w-0">
                  <Select.ItemText className="block truncate">{opt.label}</Select.ItemText>
                  {opt.description && (
                    <span className="block truncate text-[10.5px] font-normal text-dim">
                      {opt.description}
                    </span>
                  )}
                </div>
                <Select.ItemIndicator className="shrink-0 text-brand">
                  <Check className="h-3.5 w-3.5" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

interface SettingsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentStatuses: AcpBinaryStatus[];
  probeErrors: Partial<Record<AcpAgentId, string>>;
  handleRecheck: () => void;
  copyCommand: (cmd: string) => void;
  agentSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  onSelectedModelsChange: (models: Partial<Record<AcpAgentId, string>>) => void;
  onSelectedEffortsChange: (efforts: Partial<Record<AcpAgentId, string>>) => void;
  httpProviders: Record<HttpProviderId, HttpProviderConfig>;
  onHttpProviderChange: (id: HttpProviderId, next: HttpProviderConfig) => void;
  onProbeHttpProvider: (id: HttpProviderId) => Promise<void>;
  keybinds: KeybindConfig;
  onKeybindsChange: (next: KeybindConfig) => void;
  learnerProfile?: LearnerProfile;
  onLearnerProfileChange?: (next: LearnerProfile) => void;
  onReplayWalkthrough?: () => void;
  onOpenUsage: () => void;
  onOpenInspector: () => void;
}

export function SettingsSheet({
  open,
  onOpenChange,
  agentStatuses,
  probeErrors,
  handleRecheck,
  copyCommand,
  agentSessions,
  selectedModels,
  selectedEfforts,
  onSelectedModelsChange,
  onSelectedEffortsChange,
  httpProviders,
  onHttpProviderChange,
  onProbeHttpProvider,
  keybinds,
  onKeybindsChange,
  learnerProfile,
  onLearnerProfileChange,
  onReplayWalkthrough,
  onOpenUsage,
  onOpenInspector,
}: SettingsSheetProps) {
  const [section, setSection] = React.useState<SettingsSection>("learner");
  const [runtimeSubTab, setRuntimeSubTab] = React.useState<"acp" | "http">("acp");
  const [copiedCmd, setCopiedCmd] = React.useState<string | null>(null);
  const [rechecking, setRechecking] = React.useState(false);
  const [testingProvider, setTestingProvider] = React.useState<HttpProviderId | null>(null);
  const [showApiKey, setShowApiKey] = React.useState(false);
  const [releaseInfo, setReleaseInfo] = React.useState<ReleaseInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = React.useState(false);
  const [updateStatus, setUpdateStatus] = React.useState<{
    checked: boolean;
    hasUpdate: boolean;
    latestVersion?: string;
    url?: string;
    error?: string;
  } | null>(null);

  const checkForUpdates = React.useCallback(() => {
    setCheckingUpdate(true);
    fetch("/api/release?check=1")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: (ReleaseInfo & { update?: typeof updateStatus }) | null) => {
        if (data) {
          setReleaseInfo(data);
          if (data.update) setUpdateStatus(data.update);
        }
      })
      .catch(() => {
        setUpdateStatus({ checked: false, hasUpdate: false, error: "Update check failed" });
      })
      .finally(() => setCheckingUpdate(false));
  }, []);
  const [recordingTarget, setRecordingTarget] = React.useState<
    { type: "builtin"; id: BuiltinShortcutAction } | { type: "custom-new" } | null
  >(null);
  const [newShortcutLabel, setNewShortcutLabel] = React.useState("");
  const [newShortcutCombo, setNewShortcutCombo] = React.useState("");
  const [newShortcutKind, setNewShortcutKind] = React.useState<CustomShortcutKind>("prompt");
  const [newShortcutPayload, setNewShortcutPayload] = React.useState("/feynman ");

  React.useEffect(() => {
    if (!open || releaseInfo) return;
    let cancelled = false;
    fetch("/api/release")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ReleaseInfo | null) => {
        if (!cancelled && data) setReleaseInfo(data);
      })
      .catch(() => {
        // release info is decorative; ignore failures
      });
    return () => {
      cancelled = true;
    };
  }, [open, releaseInfo]);

  React.useEffect(() => {
    if (!recordingTarget) return;
    const onCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingTarget(null);
        return;
      }
      if (e.key === "Backspace" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (recordingTarget.type === "builtin") {
          onKeybindsChange({
            ...keybinds,
            overrides: { ...keybinds.overrides, [recordingTarget.id]: "" },
          });
        } else {
          setNewShortcutCombo("");
        }
        setRecordingTarget(null);
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return;
      if (recordingTarget.type === "builtin") {
        onKeybindsChange({
          ...keybinds,
          overrides: { ...keybinds.overrides, [recordingTarget.id]: combo },
        });
      } else {
        setNewShortcutCombo(combo);
      }
      setRecordingTarget(null);
    };
    window.addEventListener("keydown", onCapture, { capture: true });
    return () => window.removeEventListener("keydown", onCapture, { capture: true });
  }, [recordingTarget, keybinds, onKeybindsChange]);

  const [themeMode, setThemeMode] = React.useState<ThemeMode>(readTheme);

  // Stay in sync with the Alt+T quick toggle so Settings never reverts it.
  React.useEffect(() => {
    const onExternalTheme = (event: Event) => {
      const mode = (event as CustomEvent<ThemeMode>).detail;
      if (mode === "dark" || mode === "light" || mode === "system") setThemeMode(mode);
    };
    window.addEventListener(THEME_CHANGE_EVENT, onExternalTheme);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, onExternalTheme);
  }, []);
  const [themePreset, setThemePreset] = React.useState<ThemePreset>(readPreset);
  const [customThemes, setCustomThemes] = React.useState<CustomTheme[]>(() => {
    try {
      const parsed = JSON.parse(
        window.localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY) || "[]",
      );
      return Array.isArray(parsed) ? (parsed as CustomTheme[]) : [];
    } catch {
      return [];
    }
  });
  const [createThemeOpen, setCreateThemeOpen] = React.useState(false);
  const [themeName, setThemeName] = React.useState("");
  const [themeCanvas, setThemeCanvas] = React.useState("#151513");
  const [themeSurface, setThemeSurface] = React.useState("#1c1c19");
  const [themeBrand, setThemeBrand] = React.useState("#c9a86a");
  const [themeForeground, setThemeForeground] = React.useState("#ebe8de");

  const [contrast, setContrast] = React.useState(() => readNumber(CONTRAST_STORAGE_KEY, 100));
  const [glassOpacity, setGlassOpacity] = React.useState(() => readNumber(GLASS_STORAGE_KEY, 60));
  const [chatWidth, setChatWidth] = React.useState(() => {
    try {
      return window.localStorage.getItem(CHAT_WIDTH_STORAGE_KEY) || "760";
    } catch {
      return "760";
    }
  });
  const [interfaceSize, setInterfaceSize] = React.useState(() =>
    readNumber(INTERFACE_SIZE_STORAGE_KEY, 16),
  );
  const [monoSize, setMonoSize] = React.useState(() => readNumber(MONO_SIZE_STORAGE_KEY, 13));
  const [wordWrap, setWordWrap] = React.useState(() => readBoolean(WORD_WRAP_STORAGE_KEY, true));

  const resolvedDark = React.useMemo(() => {
    if (themeMode === "dark") return true;
    if (themeMode === "light") return false;
    if (typeof window === "undefined") return true;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }, [themeMode]);

  React.useEffect(() => {
    applyTheme(themeMode);
    const root = document.documentElement;
    root.dataset.theme = themePreset;
    const customTheme = customThemes.find((theme) => theme.id === themePreset);
    if (customTheme) {
      root.style.setProperty("--bg", customTheme.canvas);
      root.style.setProperty("--surface", customTheme.surface);
      root.style.setProperty("--surface-subtle", customTheme.sidebar);
      root.style.setProperty("--fg", customTheme.foreground);
      root.style.setProperty("--brand", customTheme.brand);
      root.style.setProperty("--brand-soft", `${customTheme.brand}26`);
      root.style.setProperty("--brand-contrast", customTheme.canvas);
      root.style.setProperty("--sidebar", customTheme.sidebar);
      root.style.setProperty("--background", customTheme.canvas);
      root.style.setProperty("--foreground", customTheme.foreground);
      root.style.setProperty("--card", customTheme.surface);
      root.style.setProperty("--popover", customTheme.surface);
      root.style.setProperty("--ring", customTheme.brand);
    } else {
      [
        "--bg",
        "--surface",
        "--surface-subtle",
        "--fg",
        "--brand",
        "--brand-soft",
        "--brand-contrast",
        "--sidebar",
        "--background",
        "--foreground",
        "--card",
        "--popover",
        "--ring",
      ].forEach((property) => root.style.removeProperty(property));
    }
    root.style.setProperty("--chat-width", `${chatWidth}px`);
    root.style.fontSize = `${interfaceSize}px`;
    root.style.setProperty("--interface-size", `${interfaceSize}px`);
    root.style.setProperty("--mono-size", `${monoSize}px`);
    root.style.setProperty("--glass-opacity", `${glassOpacity / 100}`);
    root.style.setProperty("--contrast-mix", `${Math.round(8 + contrast / 12)}%`);
    root.style.setProperty("--code-wrap", wordWrap ? "pre-wrap" : "pre");

    try {
      window.localStorage.setItem(PRESET_STORAGE_KEY, themePreset);
      window.localStorage.setItem(CONTRAST_STORAGE_KEY, String(contrast));
      window.localStorage.setItem(GLASS_STORAGE_KEY, String(glassOpacity));
      window.localStorage.setItem(CHAT_WIDTH_STORAGE_KEY, chatWidth);
      window.localStorage.setItem(INTERFACE_SIZE_STORAGE_KEY, String(interfaceSize));
      window.localStorage.setItem(MONO_SIZE_STORAGE_KEY, String(monoSize));
      window.localStorage.setItem(WORD_WRAP_STORAGE_KEY, String(wordWrap));
      window.localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(customThemes));
    } catch {
      // ignore
    }
  }, [
    themeMode,
    themePreset,
    customThemes,
    contrast,
    glassOpacity,
    chatWidth,
    interfaceSize,
    monoSize,
    wordWrap,
  ]);

  const handleCopy = (cmd: string) => {
    copyCommand(cmd);
    setCopiedCmd(cmd);
    window.setTimeout(() => {
      setCopiedCmd((curr) => (curr === cmd ? null : curr));
    }, 1500);
  };

  const triggerRecheck = () => {
    setRechecking(true);
    handleRecheck();
    window.setTimeout(() => setRechecking(false), 650);
  };

  const openThemeCreator = () => {
    const activeCustom = customThemes.find((theme) => theme.id === themePreset);
    const activeBuiltin = THEME_PRESETS.find((preset) => preset.id === themePreset);
    if (activeCustom) {
      setThemeName(`${activeCustom.label} copy`);
      setThemeCanvas(activeCustom.canvas);
      setThemeSurface(activeCustom.surface);
      setThemeBrand(activeCustom.brand);
      setThemeForeground(activeCustom.foreground);
    } else if (activeBuiltin) {
      const palette = resolvedDark ? activeBuiltin.dark : activeBuiltin.light;
      setThemeName("");
      setThemeCanvas(palette.canvas);
      setThemeSurface(palette.surface);
      setThemeBrand(palette.brand);
      setThemeForeground(palette.fg);
    } else {
      setThemeName("");
    }
    setCreateThemeOpen((prev) => !prev);
  };

  const createTheme = () => {
    const label = themeName.trim();
    if (!label) return;
    const id = `custom:${Date.now().toString(36)}`;
    const theme: CustomTheme = {
      id,
      label,
      canvas: themeCanvas,
      surface: themeSurface,
      brand: themeBrand,
      foreground: themeForeground,
      sidebar: themeSurface,
    };
    setCustomThemes((current) => [...current, theme]);
    setThemePreset(id);
    setCreateThemeOpen(false);
  };

  const deleteCustomTheme = (id: string) => {
    setCustomThemes((current) => current.filter((theme) => theme.id !== id));
    if (themePreset === id) setThemePreset("true-dark");
  };

  const resetReadingDefaults = () => {
    setChatWidth("760");
    setInterfaceSize(16);
    setMonoSize(13);
    setWordWrap(true);
  };

  const liveModelsFor = (id: AcpAgentId): AcpConfigOptionValue[] => {
    const info = agentSessions[id];
    const cfg = info?.configOptions.find((c) => c.id === "model" || c.category === "model");
    return cfg?.options?.length ? cfg.options : [];
  };

  const liveEffortsFor = (id: AcpAgentId): AcpConfigOptionValue[] => {
    const info = agentSessions[id];
    const cfg = info?.configOptions.find(
      (c) => c.id === "effort" || c.category === "thought_level" || c.category === "effort",
    );
    return cfg?.options?.length ? cfg.options : [];
  };

  const handleModelChange = (id: AcpAgentId, value: string) => {
    onSelectedModelsChange({ ...selectedModels, [id]: value });
  };

  const handleEffortChange = (id: AcpAgentId, value: string) => {
    onSelectedEffortsChange({ ...selectedEfforts, [id]: value });
  };

  const readyCount = ACP_AGENT_IDS.filter((id) => {
    const status = agentStatuses.find((a) => a.id === id);
    const error = probeErrors[id];
    const needsAuth = Boolean(error) && /auth|login|sign/i.test(error ?? "");
    return Boolean(status?.installed) && !needsAuth;
  }).length;

  const activeNav = NAV_ITEMS.find((item) => item.id === section) ?? NAV_ITEMS[0];
  const readingIsCustom =
    chatWidth !== "760" || interfaceSize !== 16 || monoSize !== 13 || !wordWrap;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex h-[min(700px,86vh)] max-w-[880px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[880px] sm:flex-row"
      >
        {/* Left Navigation Rail */}
        <aside className="flex shrink-0 flex-col border-b border-line bg-sidebar sm:w-[208px] sm:border-r sm:border-b-0">
          <div className="px-4 pt-4 pb-3">
            <DialogTitle className="text-[14px] font-semibold tracking-tight text-ink">
              Settings
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[11.5px] text-dim">
              Mellon workspace
            </DialogDescription>
          </div>

          <nav
            aria-label="Settings sections"
            className="flex gap-1 overflow-x-auto px-2.5 pb-2.5 sm:flex-1 sm:flex-col sm:overflow-visible sm:px-2.5 sm:pb-3"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={cn(
                    "flex shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors",
                    active
                      ? "bg-panel-2 font-medium text-ink"
                      : "text-dim hover:bg-panel-2/60 hover:text-ink",
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        active ? "text-brand" : "text-dim",
                      )}
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.id === "agents" && (
                    <span className="font-mono text-[10.5px] tabular-nums text-dim">
                      {readyCount}/{ACP_AGENT_IDS.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="hidden border-t border-line px-4 py-3 sm:block">
            <div className="flex items-center justify-between text-[11px] text-dim">
              <span className="font-mono">ACP v1</span>
              <span className="capitalize">{themeMode}</span>
            </div>
          </div>
        </aside>

        {/* Right Content Pane */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-panel">
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-6 py-4 pr-12">
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold tracking-tight text-ink">
                {activeNav.label}
              </h2>
              <p className="mt-0.5 text-[12px] text-dim">{activeNav.description}</p>
            </div>

            {section === "agents" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={triggerRecheck}
                className="shrink-0 border-line bg-canvas text-[11.5px] text-ink hover:bg-panel-2"
              >
                <RefreshCw className={cn("h-3 w-3", rechecking && "animate-spin")} />
                Recheck
              </Button>
            )}

            {section === "appearance" && readingIsCustom && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetReadingDefaults}
                className="shrink-0 text-[11.5px] text-dim hover:text-ink"
              >
                <RotateCcw className="h-3 w-3" />
                Reset reading
              </Button>
            )}
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {/* LEARNER PROFILE & SYSTEM PROMPT */}
            {section === "learner" && learnerProfile && onLearnerProfileChange && (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="text-[11.5px] font-medium text-dim">Name (optional)</span>
                    <input
                      type="text"
                      value={learnerProfile.name}
                      onChange={(e) =>
                        onLearnerProfileChange({ ...learnerProfile, name: e.target.value })
                      }
                      placeholder="e.g. Alex"
                      className="h-8 w-full rounded-md border border-line bg-canvas px-2.5 text-xs text-ink outline-none focus:border-line-strong"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11.5px] font-medium text-dim">Preferred analogies</span>
                    <input
                      type="text"
                      value={learnerProfile.analogyDomain}
                      onChange={(e) =>
                        onLearnerProfileChange({ ...learnerProfile, analogyDomain: e.target.value })
                      }
                      placeholder="e.g. code and distributed systems"
                      className="h-8 w-full rounded-md border border-line bg-canvas px-2.5 text-xs text-ink outline-none focus:border-line-strong"
                    />
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="space-y-1">
                    <span className="text-[11.5px] font-medium text-dim">Background level</span>
                    <select
                      value={learnerProfile.level}
                      onChange={(e) =>
                        onLearnerProfileChange({
                          ...learnerProfile,
                          level: e.target.value as LearnerLevel,
                        })
                      }
                      className="h-8 w-full rounded-md border border-line bg-canvas px-2 text-xs text-ink outline-none focus:border-line-strong"
                    >
                      <option value="beginner">Beginner</option>
                      <option value="practitioner">Practitioner</option>
                      <option value="research">Deep / Research</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11.5px] font-medium text-dim">Productive friction</span>
                    <select
                      value={learnerProfile.frictionLevel}
                      onChange={(e) =>
                        onLearnerProfileChange({
                          ...learnerProfile,
                          frictionLevel: e.target.value as FrictionLevel,
                        })
                      }
                      className="h-8 w-full rounded-md border border-line bg-canvas px-2 text-xs text-ink outline-none focus:border-line-strong"
                    >
                      <option value="gentle">Gentle</option>
                      <option value="balanced">Balanced</option>
                      <option value="strict">Strict</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11.5px] font-medium text-dim">Default mode</span>
                    <select
                      value={learnerProfile.defaultMode}
                      onChange={(e) =>
                        onLearnerProfileChange({
                          ...learnerProfile,
                          defaultMode: e.target.value as LearningMode,
                        })
                      }
                      className="h-8 w-full rounded-md border border-line bg-canvas px-2 text-xs text-ink outline-none focus:border-line-strong"
                    >
                      <option value="explain">/explain</option>
                      <option value="plan">/plan</option>
                      <option value="feynman">/feynman</option>
                      <option value="quiz">/quiz</option>
                      <option value="code">/code</option>
                    </select>
                  </label>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11.5px] font-medium text-dim">Response style</span>
                  <div className="flex gap-2">
                    {(["concise", "thorough"] as ResponseStyle[]).map((style) => (
                      <button
                        key={style}
                        type="button"
                        onClick={() =>
                          onLearnerProfileChange({ ...learnerProfile, responseStyle: style })
                        }
                        className={cn(
                          "rounded-md border px-3 py-1.5 text-xs capitalize transition-colors",
                          learnerProfile.responseStyle === style
                            ? "border-brand bg-brand-soft font-medium text-ink"
                            : "border-line bg-canvas text-dim hover:text-ink",
                        )}
                      >
                        {style}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11.5px] font-medium text-dim">Focus topics</span>
                  <div className="flex flex-wrap gap-1.5">
                    {FOCUS_TOPIC_PRESETS.map((topic) => {
                      const active = learnerProfile.focusTopics.includes(topic);
                      return (
                        <button
                          key={topic}
                          type="button"
                          onClick={() => {
                            const nextTopics = active
                              ? learnerProfile.focusTopics.filter((t) => t !== topic)
                              : [...learnerProfile.focusTopics, topic].slice(0, 8);
                            onLearnerProfileChange({ ...learnerProfile, focusTopics: nextTopics });
                          }}
                          className={cn(
                            "rounded-full border px-2.5 py-1 text-[11.5px] transition-colors",
                            active
                              ? "border-brand bg-brand-soft font-medium text-ink"
                              : "border-line bg-canvas text-dim hover:text-ink",
                          )}
                        >
                          {topic}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-medium text-dim">
                      Active tutoring system prompt
                    </span>
                    {learnerProfile.customSystemPrompt?.trim() && (
                      <button
                        type="button"
                        onClick={() =>
                          onLearnerProfileChange({ ...learnerProfile, customSystemPrompt: "" })
                        }
                        className="text-[11px] text-brand hover:underline"
                      >
                        Reset to generated
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={6}
                    value={
                      learnerProfile.customSystemPrompt?.trim()
                        ? learnerProfile.customSystemPrompt
                        : compileLearnerSystemPrompt(learnerProfile)
                    }
                    onChange={(e) =>
                      onLearnerProfileChange({
                        ...learnerProfile,
                        customSystemPrompt: e.target.value,
                      })
                    }
                    className="w-full rounded-md border border-line bg-canvas p-2.5 font-mono text-[11.5px] leading-relaxed text-ink outline-none focus:border-line-strong"
                  />
                </div>

                {onReplayWalkthrough && (
                  <div className="flex items-center justify-between rounded-lg border border-line bg-canvas/60 px-3.5 py-2.5">
                    <div>
                      <div className="text-[12.5px] font-medium text-ink">Guided walkthrough</div>
                      <div className="text-[11px] text-dim">
                        Replay the 4-step Mellon tour and re-calibrate your profile.
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onOpenChange(false);
                        onReplayWalkthrough();
                      }}
                    >
                      Replay tour
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* MODELS & AGENTS (Unified ACP + Local & APIs) */}
            {section === "agents" && (
              <div className="space-y-4">
                <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5 text-[12px]">
                  <button
                    type="button"
                    onClick={() => setRuntimeSubTab("acp")}
                    className={cn(
                      "rounded-md px-3 py-1 transition-colors",
                      runtimeSubTab === "acp"
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    ACP Agents ({readyCount}/{ACP_AGENT_IDS.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRuntimeSubTab("http")}
                    className={cn(
                      "rounded-md px-3 py-1 transition-colors",
                      runtimeSubTab === "http"
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    Local &amp; APIs
                  </button>
                </div>

                {runtimeSubTab === "acp" && (
              <div className="space-y-3">
                {ACP_AGENT_IDS.map((id) => {
                  const agent = ACP_AGENTS[id];
                  const status = agentStatuses.find((a) => a.id === id);
                  const installed = Boolean(status?.installed);
                  const version = status?.version;
                  const path = status?.path;
                  const error = probeErrors[id];
                  const needsAuth = Boolean(error) && /auth|login|sign/i.test(error ?? "");
                  const models = liveModelsFor(id);
                  const efforts = liveEffortsFor(id);
                  const commandToCopy = needsAuth ? agent.loginHint : agent.installHint;
                  const isCopied = copiedCmd === commandToCopy;

                  return (
                    <div
                      key={id}
                      className="rounded-lg border border-line bg-canvas/55 p-3.5 transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <AgentAvatar
                            agentId={id}
                            size="sm"
                            state={installed && !needsAuth ? "idle" : "waiting"}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] font-medium text-ink">
                                {agent.shortLabel}
                              </span>
                              {version && (
                                <span className="font-mono text-[10.5px] text-dim">
                                  {version}
                                </span>
                              )}
                            </div>
                            <p
                              className="truncate font-mono text-[10.5px] text-dim"
                              title={
                                path ??
                                [agent.command, ...agent.args].filter(Boolean).join(" ")
                              }
                            >
                              {installed
                                ? (path ?? [agent.command, ...agent.args].filter(Boolean).join(" "))
                                : agent.description}
                            </p>
                          </div>
                        </div>

                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10.5px] font-medium",
                            installed && !needsAuth
                              ? "border-ok/25 bg-ok/10 text-ok"
                              : needsAuth
                                ? "border-danger/25 bg-danger/10 text-danger"
                                : "border-line bg-panel-2 text-dim",
                          )}
                        >
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              installed && !needsAuth
                                ? "bg-ok"
                                : needsAuth
                                  ? "bg-danger"
                                  : "bg-dim/60",
                            )}
                          />
                          {installed && !needsAuth
                            ? "Ready"
                            : needsAuth
                              ? "Sign in needed"
                              : "Not installed"}
                        </span>
                      </div>

                      {/* Installed & ready: inline Model + Effort controls */}
                      {installed && !needsAuth && (
                        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-line/70 pt-3 sm:grid-cols-2">
                          <div className="space-y-1">
                            <span className="block text-[11px] text-dim">Model</span>
                            {models.length > 0 ? (
                              <StyledSelect
                                ariaLabel={`${agent.shortLabel} model`}
                                value={selectedModels[id] || models[0]?.value || ""}
                                options={models.map((m) => ({
                                  value: m.value,
                                  label: m.name || m.value,
                                  description: m.description,
                                }))}
                                onValueChange={(next) => handleModelChange(id, next)}
                              />
                            ) : (
                              <div className="flex h-8 items-center rounded-md border border-dashed border-line bg-panel/50 px-2.5 text-[11.5px] text-dim">
                                Loads on first turn
                              </div>
                            )}
                          </div>

                          <div className="space-y-1">
                            <span className="block text-[11px] text-dim">Reasoning effort</span>
                            {efforts.length > 0 ? (
                              <StyledSelect
                                ariaLabel={`${agent.shortLabel} reasoning effort`}
                                value={selectedEfforts[id] || efforts[0]?.value || ""}
                                options={efforts.map((m) => ({
                                  value: m.value,
                                  label: m.name || m.value,
                                }))}
                                onValueChange={(next) => handleEffortChange(id, next)}
                              />
                            ) : (
                              <div className="flex h-8 items-center rounded-md border border-dashed border-line bg-panel/50 px-2.5 text-[11.5px] text-dim">
                                Default
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Missing or needs auth: actionable command strip */}
                      {(!installed || needsAuth) && (
                        <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-line bg-panel px-2.5 py-1.5">
                          <code className="truncate font-mono text-[11px] text-ink">
                            {commandToCopy}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(commandToCopy)}
                            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                            aria-label={needsAuth ? "Copy login command" : "Copy install command"}
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3 w-3 text-ok" />
                                <span className="text-ok">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                <p className="pt-1 text-[11.5px] text-dim">
                  Changes apply to new turns. You can also switch the active model directly from
                  the prompt bar.
                </p>
              </div>
                )}

                {runtimeSubTab === "http" && (
              <div className="space-y-4">
                {(["local", "api"] as HttpProviderId[]).map((providerId) => {
                  const cfg = httpProviders[providerId];
                  const presets = HTTP_PROVIDER_PRESETS.filter((p) => p.target === providerId);
                  const liveCount = liveModelsFor(providerId).length;
                  const probeErr = probeErrors[providerId];
                  const isTesting = testingProvider === providerId;

                  return (
                    <div
                      key={providerId}
                      className="space-y-3 rounded-lg border border-line bg-canvas/55 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <AgentAvatar agentId={providerId} size="sm" />
                          <div>
                            <p className="text-[13px] font-medium text-ink">
                              {providerId === "local" ? "Local Models" : "API Provider"}
                            </p>
                            <p className="text-[11px] text-dim">
                              {cfg.label} · {cfg.standard}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isTesting}
                          onClick={async () => {
                            setTestingProvider(providerId);
                            try {
                              await onProbeHttpProvider(providerId);
                            } finally {
                              setTestingProvider(null);
                            }
                          }}
                          className="h-7 text-[11.5px]"
                        >
                          <RefreshCw className={cn("h-3 w-3", isTesting && "animate-spin")} />
                          {isTesting ? "Testing…" : "Test & load models"}
                        </Button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {presets.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                preset: preset.id,
                                label: preset.label,
                                standard: preset.standard,
                                baseUrl: preset.baseUrl,
                              })
                            }
                            title={preset.hint}
                            className={cn(
                              "rounded-md border px-2 py-1 text-[11px] transition-colors",
                              cfg.preset === preset.id
                                ? "border-brand bg-brand-soft font-medium text-ink"
                                : "border-line bg-panel text-dim hover:text-ink",
                            )}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <span className="mb-1 block text-[11px] text-dim">API standard</span>
                          <StyledSelect
                            ariaLabel={`${providerId} API standard`}
                            value={cfg.standard}
                            options={[
                              {
                                value: "openai-compatible",
                                label: "OpenAI-compatible",
                                description: "/v1/chat/completions",
                              },
                              {
                                value: "ollama",
                                label: "Ollama native",
                                description: "/api/chat",
                              },
                              {
                                value: "anthropic",
                                label: "Anthropic Messages",
                                description: "/v1/messages",
                              },
                            ]}
                            onValueChange={(next) =>
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                standard: next as ApiStandard,
                              })
                            }
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] text-dim">Base URL</label>
                          <input
                            type="text"
                            value={cfg.baseUrl}
                            onChange={(e) =>
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                baseUrl: e.target.value,
                              })
                            }
                            placeholder={
                              providerId === "local"
                                ? "http://127.0.0.1:11434"
                                : "https://openrouter.ai/api/v1"
                            }
                            className="h-8 w-full rounded-md border border-line bg-panel px-2.5 font-mono text-[11.5px] text-ink outline-none focus-visible:border-line-strong"
                          />
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between">
                            <label className="text-[11px] text-dim">
                              API key {providerId === "local" ? "(optional)" : "(or env var)"}
                            </label>
                            <button
                              type="button"
                              onClick={() => setShowApiKey((v) => !v)}
                              className="text-[10.5px] text-dim hover:text-ink"
                            >
                              {showApiKey ? "Hide" : "Show"}
                            </button>
                          </div>
                          <input
                            type={showApiKey ? "text" : "password"}
                            value={cfg.apiKey || ""}
                            onChange={(e) =>
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                apiKey: e.target.value,
                              })
                            }
                            placeholder={
                              providerId === "local"
                                ? "Not required for local servers"
                                : "sk-or-v1-… (or OPENROUTER_API_KEY)"
                            }
                            className="h-8 w-full rounded-md border border-line bg-panel px-2.5 font-mono text-[11.5px] text-ink outline-none focus-visible:border-line-strong"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] text-dim">
                            Custom model ID (optional)
                          </label>
                          <input
                            type="text"
                            value={cfg.customModel || ""}
                            onChange={(e) =>
                              onHttpProviderChange(providerId, {
                                ...cfg,
                                customModel: e.target.value,
                              })
                            }
                            placeholder={
                              providerId === "local"
                                ? "e.g. qwen2.5-coder:14b"
                                : "e.g. anthropic/claude-sonnet-4"
                            }
                            className="h-8 w-full rounded-md border border-line bg-panel px-2.5 font-mono text-[11.5px] text-ink outline-none focus-visible:border-line-strong"
                          />
                        </div>
                      </div>

                      <p className={cn("text-[11px]", probeErr ? "text-danger" : "text-dim")}>
                        {probeErr
                          ? probeErr
                          : liveCount > 0
                            ? `${liveCount} model${liveCount === 1 ? "" : "s"} available in the prompt bar model picker.`
                            : "Click “Test & load models” to fetch models from this endpoint."}
                      </p>
                    </div>
                  );
                })}
                <p className="text-[11.5px] text-dim">
                  API keys are stored only in your local browser storage (or read from server env
                  vars: OPENROUTER_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, MELLON_API_KEY).
                </p>
              </div>
                )}
              </div>
            )}

            {/* APPEARANCE */}
            {section === "appearance" && (
              <div className="space-y-6">
                {/* Color Mode */}
                <section className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="text-[12.5px] font-medium text-ink">Color mode</h3>
                    <p className="mt-0.5 text-[11.5px] text-dim">
                      Follow OS preference or lock to dark or light.
                    </p>
                  </div>
                  <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5">
                    {(
                      [
                        { id: "system", label: "System", icon: Monitor },
                        { id: "dark", label: "Dark", icon: Moon },
                        { id: "light", label: "Light", icon: Sun },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setThemeMode(id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                          themeMode === id
                            ? "bg-panel-2 font-medium text-ink"
                            : "text-dim hover:text-ink",
                        )}
                      >
                        <Icon className="h-3 w-3" />
                        {label}
                      </button>
                    ))}
                  </div>
                </section>

                {/* Theme Presets */}
                <section className="border-t border-line pt-5">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-[12.5px] font-medium text-ink">Theme</h3>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Surface tone and accent palette.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={openThemeCreator}
                      className="border-line bg-canvas text-[11.5px] text-ink hover:bg-panel-2"
                    >
                      <Plus className="h-3 w-3" />
                      {createThemeOpen ? "Close builder" : "Custom theme"}
                    </Button>
                  </div>

                  {createThemeOpen && (
                    <div className="mb-4 rounded-lg border border-line bg-canvas p-3.5">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1 sm:col-span-2">
                          <span className="text-[11px] text-dim">Theme name</span>
                          <input
                            value={themeName}
                            onChange={(event) => setThemeName(event.target.value)}
                            maxLength={40}
                            placeholder="Warm Slate"
                            className="h-8 w-full rounded-md border border-line bg-panel px-2.5 text-[12px] text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
                          />
                        </label>
                        {(
                          [
                            ["Canvas", themeCanvas, setThemeCanvas],
                            ["Surface", themeSurface, setThemeSurface],
                            ["Accent", themeBrand, setThemeBrand],
                            ["Text", themeForeground, setThemeForeground],
                          ] as const
                        ).map(([label, value, setter]) => (
                          <label
                            key={label}
                            className="flex items-center justify-between gap-3 rounded-md border border-line bg-panel px-2.5 py-1.5"
                          >
                            <span className="text-[11.5px] text-dim">{label}</span>
                            <span className="flex items-center gap-2">
                              <span className="font-mono text-[10.5px] text-dim">{value}</span>
                              <input
                                type="color"
                                value={value}
                                onChange={(event) => setter(event.target.value)}
                                className="h-6 w-6 cursor-pointer rounded border border-line bg-transparent p-0"
                              />
                            </span>
                          </label>
                        ))}
                      </div>
                      <div className="mt-3 flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setCreateThemeOpen(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="accent"
                          size="sm"
                          disabled={!themeName.trim()}
                          onClick={createTheme}
                        >
                          Save theme
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {THEME_PRESETS.map((preset) => {
                      const active = themePreset === preset.id;
                      const swatch = resolvedDark ? preset.dark : preset.light;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setThemePreset(preset.id)}
                          className={cn(
                            "group rounded-lg border p-2 text-left transition-colors",
                            active
                              ? "border-brand bg-brand-soft"
                              : "border-line bg-canvas/60 hover:border-line-strong hover:bg-panel-2/60",
                          )}
                        >
                          <ThemePreviewSwatch palette={swatch} />
                          <div className="mt-2 flex items-center justify-between gap-2 px-0.5">
                            <span className="truncate text-[12px] font-medium text-ink">
                              {preset.label}
                            </span>
                            {active && <Check className="h-3.5 w-3.5 shrink-0 text-brand" />}
                          </div>
                        </button>
                      );
                    })}

                    {customThemes.map((theme) => {
                      const active = themePreset === theme.id;
                      const swatch: ThemeSwatchPalette = {
                        canvas: theme.canvas,
                        surface: theme.surface,
                        sidebar: theme.sidebar,
                        line: `${theme.foreground}24`,
                        fg: theme.foreground,
                        brand: theme.brand,
                      };
                      return (
                        <div
                          key={theme.id}
                          className={cn(
                            "group relative rounded-lg border p-2 transition-colors",
                            active
                              ? "border-brand bg-brand-soft"
                              : "border-line bg-canvas/60 hover:border-line-strong hover:bg-panel-2/60",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => setThemePreset(theme.id)}
                            className="w-full text-left"
                          >
                            <ThemePreviewSwatch palette={swatch} />
                            <div className="mt-2 flex items-center justify-between gap-2 px-0.5">
                              <span className="truncate text-[12px] font-medium text-ink">
                                {theme.label}
                              </span>
                              {active && <Check className="h-3.5 w-3.5 shrink-0 text-brand" />}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteCustomTheme(theme.id)}
                            className="absolute top-3 right-3 rounded-md border border-line bg-panel p-1 text-dim opacity-0 transition-opacity hover:text-danger group-hover:opacity-100 focus-visible:opacity-100"
                            aria-label={`Delete ${theme.label} theme`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Surface Sliders */}
                <section className="border-t border-line pt-5">
                  <h3 className="mb-3 text-[12.5px] font-medium text-ink">Surfaces</h3>
                  <div className="divide-y divide-line rounded-lg border border-line bg-canvas/55 px-4">
                    <div className="flex flex-wrap items-center justify-between gap-4 py-3">
                      <div>
                        <p className="text-[12.5px] font-medium text-ink">Border contrast</p>
                        <p className="mt-0.5 text-[11.5px] text-dim">
                          Adjust hairline and surface separation.
                        </p>
                      </div>
                      <div className="flex w-[180px] items-center gap-2.5">
                        <span className="w-9 text-right font-mono text-[11px] tabular-nums text-dim">
                          {contrast}%
                        </span>
                        <input
                          type="range"
                          min="70"
                          max="130"
                          value={contrast}
                          onChange={(event) => setContrast(Number(event.target.value))}
                          className="h-1 flex-1 accent-[var(--brand)]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 py-3">
                      <div>
                        <p className="text-[12.5px] font-medium text-ink">Overlay opacity</p>
                        <p className="mt-0.5 text-[11.5px] text-dim">
                          Control backdrop density for menus and drawers.
                        </p>
                      </div>
                      <div className="flex w-[180px] items-center gap-2.5">
                        <span className="w-9 text-right font-mono text-[11px] tabular-nums text-dim">
                          {glassOpacity}%
                        </span>
                        <input
                          type="range"
                          min="20"
                          max="100"
                          value={glassOpacity}
                          onChange={(event) => setGlassOpacity(Number(event.target.value))}
                          className="h-1 flex-1 accent-[var(--brand)]"
                        />
                      </div>
                    </div>
                  </div>
                </section>

                {/* READING & CODE (consolidated under Appearance) */}
                <section className="space-y-3 border-t border-line pt-5">
                  <div>
                    <h3 className="text-[12.5px] font-medium text-ink">Reading &amp; Code</h3>
                    <p className="mt-0.5 text-[11.5px] text-dim">
                      Conversation width, text scale, monospace size, and code wrapping.
                    </p>
                  </div>
                <div className="divide-y divide-line rounded-lg border border-line bg-canvas/55 px-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[12.5px] font-medium text-ink">Conversation width</p>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Maximum width for study turns and the prompt bar.
                      </p>
                    </div>
                    <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
                      {CHAT_WIDTH_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setChatWidth(option.value)}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                            chatWidth === option.value
                              ? "bg-panel-2 font-medium text-ink"
                              : "text-dim hover:text-ink",
                          )}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[12.5px] font-medium text-ink">Interface font size</p>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Geist Sans · scales UI and reading prose.
                      </p>
                    </div>
                    <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
                      {[14, 15, 16, 17, 18].map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setInterfaceSize(size)}
                          className={cn(
                            "rounded-md px-2 py-1 font-mono text-[11px] tabular-nums transition-colors",
                            interfaceSize === size
                              ? "bg-panel-2 font-medium text-ink"
                              : "text-dim hover:text-ink",
                          )}
                        >
                          {size}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[12.5px] font-medium text-ink">Monospace font size</p>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        JetBrains Mono · code blocks and ACP frames.
                      </p>
                    </div>
                    <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
                      {[11, 12, 13, 14, 15].map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setMonoSize(size)}
                          className={cn(
                            "rounded-md px-2 py-1 font-mono text-[11px] tabular-nums transition-colors",
                            monoSize === size
                              ? "bg-panel-2 font-medium text-ink"
                              : "text-dim hover:text-ink",
                          )}
                        >
                          {size}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[12.5px] font-medium text-ink">Wrap code lines</p>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Soft-wrap long lines instead of scrolling horizontally.
                      </p>
                    </div>
                    <Switch.Root
                      checked={wordWrap}
                      onCheckedChange={setWordWrap}
                      aria-label="Wrap code lines"
                      className={cn(
                        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                        wordWrap ? "border-brand bg-brand" : "border-line bg-panel-2",
                      )}
                    >
                      <Switch.Thumb
                        className={cn(
                          "pointer-events-none block h-3.5 w-3.5 rounded-full bg-brand-contrast transition-transform",
                          wordWrap ? "translate-x-[18px]" : "translate-x-[2px]",
                        )}
                      />
                    </Switch.Root>
                  </div>
                </div>

                {/* Live Reading & Code Preview */}
                <div className="rounded-lg border border-line bg-canvas p-4">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-dim">
                    <span>Preview</span>
                    <span className="font-mono tabular-nums">
                      {chatWidth}px · {interfaceSize}px / {monoSize}px
                    </span>
                  </div>
                  <p className="text-[13px] leading-relaxed text-ink">
                    Before jumping to the solution, predict what happens when a session cancels
                    mid-stream.
                  </p>
                  <pre className="mt-2.5 overflow-x-auto rounded-md border border-line bg-panel p-2.5 font-mono text-dim">
                    <code>
                      {`{"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"trk_01","reason":"user_abort"}}`}
                    </code>
                  </pre>
                </div>
                </section>
              </div>
            )}

            {/* SHORTCUTS */}
            {section === "shortcuts" && (
              <div className="space-y-6">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] text-dim">
                    Click any keybind to record a new combination. Press{" "}
                    <kbd className="rounded border border-line bg-panel px-1 py-0.5 font-mono text-[10px]">
                      Backspace
                    </kbd>{" "}
                    while recording to unbind, or{" "}
                    <kbd className="rounded border border-line bg-panel px-1 py-0.5 font-mono text-[10px]">
                      Esc
                    </kbd>{" "}
                    to cancel.
                  </p>
                  {Object.keys(keybinds.overrides).length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onKeybindsChange({ ...keybinds, overrides: {} })}
                      className="h-7 shrink-0 text-[11px]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset defaults
                    </Button>
                  )}
                </div>

                {(["Navigation", "Composer", "Study", "Panels"] as const).map((category) => {
                  const items = BUILTIN_SHORTCUTS.filter((s) => s.category === category);
                  return (
                    <section key={category}>
                      <h3 className="mb-2 text-[11.5px] font-medium text-dim">{category}</h3>
                      <div className="divide-y divide-line rounded-lg border border-line bg-canvas/55 px-3.5">
                        {items.map((item) => {
                          const effective = getEffectiveCombo(keybinds, item.id);
                          const isRecording =
                            recordingTarget?.type === "builtin" && recordingTarget.id === item.id;
                          const isModified =
                            keybinds.overrides[item.id] !== undefined &&
                            keybinds.overrides[item.id] !== item.defaultCombo;
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-3 py-2.5 text-[12px]"
                            >
                              <span className="text-ink">{item.label}</span>
                              <div className="flex items-center gap-1.5">
                                {isModified && (
                                  <button
                                    type="button"
                                    title={`Reset to ${formatCombo(item.defaultCombo)}`}
                                    onClick={() => {
                                      const nextOverrides = { ...keybinds.overrides };
                                      delete nextOverrides[item.id];
                                      onKeybindsChange({ ...keybinds, overrides: nextOverrides });
                                    }}
                                    className="rounded p-1 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRecordingTarget(
                                      isRecording ? null : { type: "builtin", id: item.id },
                                    )
                                  }
                                  className={cn(
                                    "rounded border px-2 py-0.5 font-mono text-[11px] transition-colors",
                                    isRecording
                                      ? "border-brand bg-brand-soft text-ink animate-pulse"
                                      : effective
                                        ? "border-line bg-panel text-ink hover:border-line-strong"
                                        : "border-line bg-panel text-dim/70 hover:border-line-strong",
                                  )}
                                >
                                  {isRecording ? "Press keys…" : formatCombo(effective)}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}

                <section className="border-t border-line pt-5">
                  <h3 className="mb-1 text-[12.5px] font-medium text-ink">Custom shortcuts</h3>
                  <p className="mb-3 text-[11.5px] text-dim">
                    Bind your own key combos to send a study prompt, prefill a slash command,
                    switch learning mode, or switch runtime.
                  </p>

                  {keybinds.custom.length > 0 && (
                    <div className="mb-3 divide-y divide-line rounded-lg border border-line bg-canvas/55 px-3.5">
                      {keybinds.custom.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-3 py-2.5 text-[12px]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink">{item.label}</p>
                            <p className="truncate font-mono text-[10.5px] text-dim">
                              {item.kind}: {item.payload}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <kbd className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-[11px] text-ink">
                              {formatCombo(item.combo)}
                            </kbd>
                            <button
                              type="button"
                              onClick={() =>
                                onKeybindsChange({
                                  ...keybinds,
                                  custom: keybinds.custom.filter((c) => c.id !== item.id),
                                })
                              }
                              className="rounded p-1 text-dim transition-colors hover:bg-danger/10 hover:text-danger"
                              aria-label={`Delete ${item.label}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2.5 rounded-lg border border-line bg-canvas/55 p-3.5">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-dim">Label</label>
                        <input
                          type="text"
                          value={newShortcutLabel}
                          onChange={(e) => setNewShortcutLabel(e.target.value)}
                          placeholder="e.g. Feynman teach-back"
                          className="h-8 w-full rounded-md border border-line bg-panel px-2.5 text-[12px] text-ink outline-none focus-visible:border-line-strong"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-dim">Key combo</label>
                        <button
                          type="button"
                          onClick={() =>
                            setRecordingTarget(
                              recordingTarget?.type === "custom-new"
                                ? null
                                : { type: "custom-new" },
                            )
                          }
                          className={cn(
                            "flex h-8 w-full items-center justify-between rounded-md border px-2.5 font-mono text-[11.5px] transition-colors",
                            recordingTarget?.type === "custom-new"
                              ? "border-brand bg-brand-soft text-ink animate-pulse"
                              : "border-line bg-panel text-ink hover:border-line-strong",
                          )}
                        >
                          <span>
                            {recordingTarget?.type === "custom-new"
                              ? "Press keys…"
                              : newShortcutCombo
                                ? formatCombo(newShortcutCombo)
                                : "Click to record…"}
                          </span>
                        </button>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-dim">Action type</label>
                        <select
                          value={newShortcutKind}
                          onChange={(e) => {
                            const nextKind = e.target.value as CustomShortcutKind;
                            setNewShortcutKind(nextKind);
                            if (nextKind === "mode") setNewShortcutPayload("feynman");
                            else if (nextKind === "runtime") setNewShortcutPayload("local");
                            else if (nextKind === "prefill") setNewShortcutPayload("/quiz ");
                            else setNewShortcutPayload("/feynman Quiz my mental model");
                          }}
                          className="h-8 w-full rounded-md border border-line bg-panel px-2 text-[12px] text-ink outline-none focus-visible:border-line-strong"
                        >
                          <option value="prompt">Send prompt immediately</option>
                          <option value="prefill">Prefill prompt box</option>
                          <option value="mode">Switch learning mode</option>
                          <option value="runtime">Switch runtime</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-dim">
                          {newShortcutKind === "mode"
                            ? "Learning mode"
                            : newShortcutKind === "runtime"
                              ? "Runtime"
                              : "Prompt / slash text"}
                        </label>
                        {newShortcutKind === "mode" ? (
                          <select
                            value={newShortcutPayload}
                            onChange={(e) => setNewShortcutPayload(e.target.value)}
                            className="h-8 w-full rounded-md border border-line bg-panel px-2 text-[12px] text-ink outline-none focus-visible:border-line-strong"
                          >
                            {LEARNING_MODES_ORDER.map((m) => (
                              <option key={m} value={m}>
                                /{m}
                              </option>
                            ))}
                          </select>
                        ) : newShortcutKind === "runtime" ? (
                          <select
                            value={newShortcutPayload}
                            onChange={(e) => setNewShortcutPayload(e.target.value)}
                            className="h-8 w-full rounded-md border border-line bg-panel px-2 text-[12px] text-ink outline-none focus-visible:border-line-strong"
                          >
                            {ACP_AGENT_IDS.map((id) => (
                              <option key={id} value={id}>
                                {ACP_AGENTS[id].label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={newShortcutPayload}
                            onChange={(e) => setNewShortcutPayload(e.target.value)}
                            placeholder="/quiz Give me a transfer question"
                            className="h-8 w-full rounded-md border border-line bg-panel px-2.5 font-mono text-[11.5px] text-ink outline-none focus-visible:border-line-strong"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        disabled={!newShortcutCombo || !newShortcutPayload.trim()}
                        onClick={() => {
                          const entry: CustomShortcut = {
                            id: `custom-${Date.now()}`,
                            label:
                              newShortcutLabel.trim() ||
                              `${newShortcutKind}: ${newShortcutPayload.trim().slice(0, 28)}`,
                            combo: newShortcutCombo,
                            kind: newShortcutKind,
                            payload: newShortcutPayload.trim(),
                          };
                          onKeybindsChange({
                            ...keybinds,
                            custom: [...keybinds.custom, entry],
                          });
                          setNewShortcutLabel("");
                          setNewShortcutCombo("");
                        }}
                        className="h-7 text-[11.5px]"
                      >
                        <Plus className="h-3 w-3" />
                        Add shortcut
                      </Button>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* TOOLS & INFO (Harness + Shortcuts + About unified) */}
            {section === "system" && (
              <div className="space-y-6">
                <section>
                  <h3 className="mb-2.5 text-[12.5px] font-medium text-ink">Diagnostics</h3>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenUsage();
                      }}
                      className="group flex items-start justify-between gap-3 rounded-lg border border-line bg-canvas/55 p-3.5 text-left transition-colors hover:border-line-strong hover:bg-panel-2/70"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
                          <Gauge className="h-3.5 w-3.5 text-brand" />
                          <span>Usage dashboard</span>
                        </div>
                        <p className="mt-1 text-[11.5px] text-dim">
                          Tokens, spend, and context windows across runtimes.
                        </p>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-dim transition-colors group-hover:text-ink" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenInspector();
                      }}
                      className="group flex items-start justify-between gap-3 rounded-lg border border-line bg-canvas/55 p-3.5 text-left transition-colors hover:border-line-strong hover:bg-panel-2/70"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
                          <Terminal className="h-3.5 w-3.5 text-brand" />
                          <span>ACP wire inspector</span>
                        </div>
                        <p className="mt-1 text-[11.5px] text-dim">
                          Inspect live JSON-RPC frames per turn.
                        </p>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-dim transition-colors group-hover:text-ink" />
                    </button>
                  </div>
                </section>

                <section className="border-t border-line pt-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-[12.5px] font-medium text-ink">Keyboard shortcuts</h3>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Customize built-in bindings or create your own shortcuts.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSection("shortcuts")}
                      className="h-7 text-[11.5px]"
                    >
                      <Keyboard className="h-3.5 w-3.5" />
                      Manage shortcuts
                    </Button>
                  </div>
                </section>

                <section className="border-t border-line pt-5">
                  <h3 className="mb-2.5 text-[12.5px] font-medium text-ink">About Mellon</h3>
                  <div className="divide-y divide-line rounded-lg border border-line bg-canvas/55 px-4 text-[12px]">
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Application</span>
                      <span className="font-medium text-ink">
                        Mellon · Agentic Learning Harness
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Version</span>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-[11.5px] text-ink">
                          v{releaseInfo?.version ?? "—"}
                        </span>
                        {updateStatus?.hasUpdate && updateStatus.url ? (
                          <a
                            href={updateStatus.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-brand/50 bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand hover:underline"
                          >
                            v{updateStatus.latestVersion} available
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={checkForUpdates}
                            disabled={checkingUpdate}
                            className="rounded border border-line bg-panel-2 px-2 py-0.5 text-[11px] text-dim transition-colors hover:text-ink disabled:opacity-50"
                          >
                            {checkingUpdate
                              ? "Checking…"
                              : updateStatus?.checked
                                ? "Up to date"
                                : updateStatus?.error
                                  ? "Retry check"
                                  : "Check for updates"}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Protocol</span>
                      <span className="font-mono text-[11.5px] text-ink">ACP v1 over stdio</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Supported runtimes</span>
                      <span className="text-right text-ink">
                        Antigravity, Claude Code, Codex, OpenCode, Copilot, Local (Ollama / llama.cpp), API (OpenRouter / OpenAI / Anthropic)
                      </span>
                    </div>
                  </div>
                </section>

                <section className="border-t border-line pt-5">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-[12.5px] font-medium text-ink">What&apos;s new</h3>
                    <a
                      href="https://github.com/sarvkk/mellon/releases"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11.5px] text-dim transition-colors hover:text-ink"
                    >
                      Release notes
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                  {releaseInfo && releaseInfo.entries.length > 0 ? (
                    <div className="mt-2.5 space-y-2.5">
                      {releaseInfo.entries.slice(0, 2).map((entry) => (
                        <div
                          key={`${entry.version}-${entry.date ?? ""}`}
                          className="rounded-lg border border-line bg-canvas/55 px-4 py-3"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="font-mono text-[11.5px] font-medium text-ink">
                              v{entry.version}
                            </span>
                            {entry.date && (
                              <span className="text-[11px] text-dim">{entry.date}</span>
                            )}
                          </div>
                          <div className="mt-2 space-y-2">
                            {entry.sections.map((group) => (
                              <div key={group.title}>
                                <div className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-dim">
                                  {group.title}
                                </div>
                                <ul className="mt-1 space-y-1">
                                  {group.items.slice(0, 4).map((item, index) => (
                                    <li
                                      key={`${group.title}-${index}`}
                                      className="flex gap-2 text-[11.5px] leading-relaxed text-ink"
                                    >
                                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-brand/70" />
                                      <span>{item}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-[11.5px] text-dim">
                      No release notes bundled with this build.
                    </p>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ThemePreviewSwatch({ palette }: { palette: ThemeSwatchPalette }) {
  return (
    <div
      className="flex h-16 overflow-hidden rounded-md border"
      style={{ backgroundColor: palette.canvas, borderColor: palette.line }}
    >
      <div
        className="flex w-1/4 flex-col gap-1.5 border-r p-2"
        style={{ backgroundColor: palette.sidebar, borderColor: palette.line }}
      >
        <span
          className="h-1.5 w-4/5 rounded-full"
          style={{ backgroundColor: palette.brand }}
        />
        <span
          className="h-1 w-full rounded-full opacity-25"
          style={{ backgroundColor: palette.fg }}
        />
        <span
          className="h-1 w-2/3 rounded-full opacity-20"
          style={{ backgroundColor: palette.fg }}
        />
      </div>
      <div className="flex flex-1 flex-col justify-between p-2">
        <div className="space-y-1.5">
          <span
            className="block h-1.5 w-3/5 rounded-full opacity-75"
            style={{ backgroundColor: palette.fg }}
          />
          <span
            className="block h-1 w-4/5 rounded-full opacity-30"
            style={{ backgroundColor: palette.fg }}
          />
        </div>
        <div
          className="flex items-center justify-between rounded border px-1.5 py-1"
          style={{ backgroundColor: palette.surface, borderColor: palette.line }}
        >
          <span
            className="h-1 w-1/2 rounded-full opacity-30"
            style={{ backgroundColor: palette.fg }}
          />
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: palette.brand }}
          />
        </div>
      </div>
    </div>
  );
}
