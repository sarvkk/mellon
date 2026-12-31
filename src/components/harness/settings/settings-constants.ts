import type { ComponentType } from "react";
import { Cpu, FlaskConical, Keyboard, Monitor, Palette, RefreshCw, User, Wrench } from "lucide-react";
import type { SettingsSection } from "./settings-types";
export function probeErrorNeedsAuth(error?: string) {
  return Boolean(error) && /auth|login|sign/i.test(error ?? "");
}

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
    id: "labs",
    label: "Labs",
    description: "Opt-in experimental features and early prototypes you can toggle anytime.",
    icon: FlaskConical,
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
