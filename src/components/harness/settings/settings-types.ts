"use client";

import type { ChatLayout } from "./useThemeManagement";
import type * as React from "react";
import type {
  AcpAgentId,
  AcpBinaryStatus,
  AcpConfigOptionValue,
  AcpSessionInfo,
} from "@/lib/acp/protocol";
import type { HttpProviderConfig, HttpProviderId } from "@/lib/llm/providers";
import type {
  BuiltinShortcutAction,
  CustomShortcutKind,
  KeybindConfig,
} from "@/lib/keybinds";
import type { LearnerProfile } from "@/lib/learner-profile";
import type { ReleaseInfo } from "@/lib/changelog";
import type { ThemeSwatchPalette } from "./ThemePreviewSwatch";

export type ThemeMode = "system" | "dark" | "light";

export type SettingsSection =
  | "learner"
  | "appearance"
  | "agents"
  | "providers"
  | "shortcuts"
  | "system"
  | "updates";

export interface CustomTheme {
  id: string;
  label: string;
  canvas: string;
  surface: string;
  brand: string;
  foreground: string;
  muted?: string;
  message?: string;
  line?: string;
  sidebar: string;
}

export interface ThemePresetDefinition {
  id: string;
  label: string;
  dark: ThemeSwatchPalette;
  light: ThemeSwatchPalette;
}

export interface UpdateStatus {
  checked: boolean;
  hasUpdate: boolean;
  latestVersion?: string;
  url?: string;
  error?: string;
}

export interface SettingsPanelContext {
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

  THEME_PRESETS: ThemePresetDefinition[];
  CHAT_WIDTH_OPTIONS: ReadonlyArray<{ value: string; label: string }>;
  customThemes: CustomTheme[];
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  themePreset: string;
  setThemePreset: (preset: string) => void;
  resolvedDark: boolean;
  contrast: number;
  setContrast: (value: number) => void;
  glassOpacity: number;
  setGlassOpacity: (value: number) => void;
  cornerRadius: "preset" | "sharp" | "balanced" | "rounded";
  setCornerRadius: (value: "preset" | "sharp" | "balanced" | "rounded") => void;
  density: "compact" | "comfortable" | "spacious";
  setDensity: (value: "compact" | "comfortable" | "spacious") => void;
  readingFont: "sans" | "system" | "serif" | "charter" | "mono" | "custom";
  setReadingFont: (value: "sans" | "system" | "serif" | "charter" | "mono" | "custom") => void;
  customReadingFont: string;
  setCustomReadingFont: (value: string) => void;
  showMinimap: boolean;
  setShowMinimap: (value: boolean) => void;
  reduceMotion: boolean;
  setReduceMotion: (value: boolean) => void;
  chatLayout: ChatLayout;
  setChatLayout: (value: ChatLayout) => void;
  chatWidth: string;
  setChatWidth: (value: string) => void;
  interfaceSize: number;
  setInterfaceSize: (value: number) => void;
  monoSize: number;
  setMonoSize: (value: number) => void;
  wordWrap: boolean;
  setWordWrap: (value: boolean) => void;
  createThemeOpen: boolean;
  setCreateThemeOpen: (updater: boolean | ((open: boolean) => boolean)) => void;
  themeName: string;
  setThemeName: (value: string) => void;
  details: { line: string; muted: string; message: string };
  setDetail: (key: "line" | "muted" | "message", value: string) => void;
  themeCanvas: string;
  setThemeCanvas: (value: string) => void;
  themeSurface: string;
  setThemeSurface: (value: string) => void;
  themeSidebar: string;
  setThemeSidebar: (value: string) => void;
  themeBrand: string;
  setThemeBrand: (value: string) => void;
  themeForeground: string;
  setThemeForeground: (value: string) => void;
  openThemeCreator: () => void;
  createTheme: () => void;
  deleteCustomTheme: (id: string) => void;

  releaseInfo: ReleaseInfo | null;
  checkingUpdate: boolean;
  updateStatus: UpdateStatus | null;
  checkForUpdates: () => void;

  recordingTarget:
    | { type: "builtin"; id: BuiltinShortcutAction }
    | { type: "custom-new" }
    | null;
  setRecordingTarget: (
    target:
      | { type: "builtin"; id: BuiltinShortcutAction }
      | { type: "custom-new" }
      | null,
  ) => void;
  newShortcutLabel: string;
  setNewShortcutLabel: (value: string) => void;
  newShortcutCombo: string;
  setNewShortcutCombo: (value: string) => void;
  newShortcutKind: CustomShortcutKind;
  setNewShortcutKind: (value: CustomShortcutKind) => void;
  newShortcutPayload: string;
  setNewShortcutPayload: (value: string) => void;

  copiedCmd: string | null;
  handleCopy: (cmd: string) => void;
  testingProvider: HttpProviderId | null;
  setTestingProvider: (id: HttpProviderId | null) => void;
  showApiKey: boolean;
  setShowApiKey: (updater: boolean | ((show: boolean) => boolean)) => void;
  liveModelsFor: (id: AcpAgentId) => AcpConfigOptionValue[];
  liveEffortsFor: (id: AcpAgentId) => AcpConfigOptionValue[];
  StyledSelect: React.ComponentType<{
    value: string;
    options: { value: string; label: string; description?: string }[];
    onValueChange: (value: string) => void;
    ariaLabel: string;
  }>;
  section: SettingsSection;
  setSection: (value: SettingsSection | ((prev: SettingsSection) => SettingsSection)) => void;
  handleModelChange: (agentId: AcpAgentId, model: string) => void;
  handleEffortChange: (agentId: AcpAgentId, effort: string) => void;
  [key: string]: any;
}
