import type { ComponentType } from "react";
import { Cpu, Keyboard, Monitor, Palette, RefreshCw, User, Wrench } from "lucide-react";
import type { SettingsSection } from "./settings-types";
import type { ThemeSwatchPalette } from "./ThemePreviewSwatch";

type ThemePreset = string;

export const THEME_PRESETS: Array<{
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
] as const;

export const CHAT_WIDTH_OPTIONS = [
  { value: "660", label: "Narrow" },
  { value: "780", label: "Compact" },
  { value: "900", label: "Default" },
  { value: "full", label: "Full" },
] as const;

export const NAV_ITEMS: Array<{
  id: SettingsSection;
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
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
    label: "Agents",
    description: "Local ACP coding agents, model defaults, and readiness checks.",
    icon: Cpu,
  },
  {
    id: "providers",
    label: "Providers",
    description: "Ollama, local servers, and hosted API providers.",
    icon: Monitor,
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
    description: "Diagnostics, shortcuts, and runtime environment details.",
    icon: Wrench,
  },
  {
    id: "updates",
    label: "Updates",
    description: "Version, release notes, and update checks.",
    icon: RefreshCw,
  },
];
