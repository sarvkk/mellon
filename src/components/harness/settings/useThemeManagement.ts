"use client";

import * as React from "react";
import type { CustomTheme } from "./settings-types";
import { accentForeground, DEFAULT_BORDER_CONTRAST, THEME_CHANGE_EVENT, THEME_PRESETS, themeDetails } from "@/lib/theme-presets";

const STORAGE_KEY = "mellon-theme";
const LEGACY_STORAGE_KEY = "learnharness-theme";
const PRESET_STORAGE_KEY = "mellon-preset";
const CONTRAST_STORAGE_KEY = "mellon-contrast";
const GLASS_STORAGE_KEY = "mellon-glass";
const CHAT_LAYOUT_STORAGE_KEY = "mellon-chat-layout";
const CHAT_LAYOUTS = ["bubbles", "notebook", "rail", "transcript"] as const;
export type ChatLayout = (typeof CHAT_LAYOUTS)[number];
const CHAT_WIDTH_STORAGE_KEY = "mellon-chat-width";
const INTERFACE_SIZE_STORAGE_KEY = "mellon-interface-size";
const MONO_SIZE_STORAGE_KEY = "mellon-mono-size";
const WORD_WRAP_STORAGE_KEY = "mellon-word-wrap";
const RADIUS_STORAGE_KEY = "mellon-radius";
const DENSITY_STORAGE_KEY = "mellon-density";
const READING_FONT_STORAGE_KEY = "mellon-reading-font";
const CUSTOM_READING_FONT_STORAGE_KEY = "mellon-custom-reading-font";
const SHOW_MINIMAP_STORAGE_KEY = "mellon-show-minimap";
const REDUCE_MOTION_STORAGE_KEY = "mellon-reduce-motion";
const CUSTOM_THEMES_STORAGE_KEY = "mellon-custom-themes";

export type ThemeMode = "system" | "dark" | "light";
export type CornerRadiusOption = "preset" | "sharp" | "balanced" | "rounded";
export type ReadingDensity = "compact" | "comfortable" | "spacious";
export type ReadingFont = "sans" | "system" | "serif" | "charter" | "mono" | "custom";

const RADIUS_VALUES: Record<Exclude<CornerRadiusOption, "preset">, string> = {
  sharp: "0.25rem",
  balanced: "0.5rem",
  rounded: "0.85rem",
};

const READING_FONT_VALUES: Record<Exclude<ReadingFont, "custom">, string> = {
  sans: "var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif",
  system: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  serif: "Georgia, 'Iowan Old Style', 'Palatino Linotype', serif",
  charter: "Charter, 'Bitstream Charter', 'Sitka Text', Cambria, Georgia, serif",
  mono: "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
};

const GENERIC_FONT_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "ui-rounded",
]);

function quoteFontStack(raw: string): string {
  return raw
    .split(",")
    .map((part) => part.trim().replace(/[;{}]/g, ""))
    .filter(Boolean)
    .map((part) => {
      if (
        (part.startsWith('"') && part.endsWith('"')) ||
        (part.startsWith("'") && part.endsWith("'")) ||
        GENERIC_FONT_FAMILIES.has(part.toLowerCase()) ||
        part.startsWith("var(")
      ) {
        return part;
      }
      return `"${part.replace(/"/g, "")}"`;
    })
    .join(", ");
}

export function ensureCustomFontsStylesheet(refresh = false) {
  const id = "mellon-custom-fonts-css";
  const existing = document.getElementById(id) as HTMLLinkElement | null;
  if (existing && !refresh) return;
  const link = existing ?? document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = refresh ? `/api/fonts/css?v=${Date.now()}` : "/api/fonts/css";
  if (!existing) document.head.appendChild(link);
}

export function resolveReadingFontCss(font: ReadingFont, customFont: string): string {
  if (font === "custom") {
    const cleaned = quoteFontStack(customFont);
    if (cleaned) return `${cleaned}, var(--font-geist-sans), system-ui, sans-serif`;
    return READING_FONT_VALUES.sans;
  }
  return READING_FONT_VALUES[font];
}

function readEnum<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const stored = window.localStorage.getItem(key) as T | null;
    if (stored && allowed.includes(stored)) return stored;
  } catch {
    // ignore
  }
  return fallback;
}

function applyTheme(mode: ThemeMode, dark: boolean) {
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}

function readTheme(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (stored === "system" || stored === "dark" || stored === "light") return stored;
  } catch {
    // ignore
  }
  return "light";
}

function readPreset(): string {
  try {
    const stored = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (stored && (stored.startsWith("custom:") || THEME_PRESETS.some(t => t.id === stored))) return stored;
  } catch {
    // ignore
  }
  return "mellon";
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

export function useThemeManagement() {
  const [themeMode, setThemeMode] = React.useState<ThemeMode>(readTheme);
  const [themePreset, setThemePreset] = React.useState<string>(readPreset);
  const [customThemes, setCustomThemes] = React.useState<CustomTheme[]>(() => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? (parsed as CustomTheme[]) : [];
    } catch {
      return [];
    }
  });
  const [createThemeOpen, setCreateThemeOpen] = React.useState(false);
  const [editingThemeId, setEditingThemeId] = React.useState<string | null>(null);
  const [themeName, setThemeName] = React.useState("");
  const [detailOverrides, setDetailOverrides] = React.useState<Partial<ReturnType<typeof themeDetails>>>({});
  const [themeCanvas, setThemeCanvas] = React.useState("#151513");
  const [themeSurface, setThemeSurface] = React.useState("#1c1c19");
  const [themeSidebar, setThemeSidebar] = React.useState("#171715");
  const [themeBrand, setThemeBrand] = React.useState("#c9a86a");
  const [themeForeground, setThemeForeground] = React.useState("#ebe8de");
  const details = { ...themeDetails(themeCanvas, themeSurface, themeForeground, themeBrand), ...detailOverrides };
  const setDetail = (key: keyof typeof details, value: string) =>
    setDetailOverrides((prev) => ({ ...prev, [key]: value }));
  const [contrast, setContrast] = React.useState(() => readNumber(CONTRAST_STORAGE_KEY, DEFAULT_BORDER_CONTRAST));
  const [glassOpacity, setGlassOpacity] = React.useState(() => readNumber(GLASS_STORAGE_KEY, 59));
  const [cornerRadius, setCornerRadius] = React.useState<CornerRadiusOption>(() =>
    readEnum(RADIUS_STORAGE_KEY, ["preset", "sharp", "balanced", "rounded"] as const, "rounded"),
  );
  const [density, setDensity] = React.useState<ReadingDensity>(() =>
    readEnum(DENSITY_STORAGE_KEY, ["compact", "comfortable", "spacious"] as const, "comfortable"),
  );
  const [readingFont, setReadingFont] = React.useState<ReadingFont>(() =>
    readEnum(
      READING_FONT_STORAGE_KEY,
      ["sans", "system", "serif", "charter", "mono", "custom"] as const,
      "system",
    ),
  );
  const [customReadingFont, setCustomReadingFont] = React.useState(() => {
    try {
      return window.localStorage.getItem(CUSTOM_READING_FONT_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [showMinimap, setShowMinimap] = React.useState(() => readBoolean(SHOW_MINIMAP_STORAGE_KEY, true));
  const [reduceMotion, setReduceMotion] = React.useState(() => readBoolean(REDUCE_MOTION_STORAGE_KEY, false));
  const [chatLayout, setChatLayout] = React.useState(() =>
    readEnum(CHAT_LAYOUT_STORAGE_KEY, CHAT_LAYOUTS, "bubbles"),
  );
  const [chatWidth, setChatWidth] = React.useState(() => {
    try {
      const stored = window.localStorage.getItem(CHAT_WIDTH_STORAGE_KEY);
      // "760" was the old default (before Compact existed); map it to the new default.
      // "1120" was the old Full cap.
      if (!stored || stored === "1120") return "full";
      if (stored === "760") return "900";
      return stored;
    } catch {
      return "full";
    }
  });
  const [interfaceSize, setInterfaceSize] = React.useState(() => readNumber(INTERFACE_SIZE_STORAGE_KEY, 16));
  const [monoSize, setMonoSize] = React.useState(() => readNumber(MONO_SIZE_STORAGE_KEY, 13));
  const [wordWrap, setWordWrap] = React.useState(() => readBoolean(WORD_WRAP_STORAGE_KEY, true));

  // Stay in sync with Alt+T quick toggle
  React.useEffect(() => {
    const onExternalTheme = (event: Event) => {
      const mode = (event as CustomEvent<ThemeMode>).detail;
      if (mode === "dark" || mode === "light" || mode === "system") setThemeMode(mode);
    };
    window.addEventListener(THEME_CHANGE_EVENT, onExternalTheme);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, onExternalTheme);
  }, []);

  const [systemDark, setSystemDark] = React.useState(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  React.useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const resolvedDark = themeMode === "system" ? systemDark : themeMode === "dark";

  React.useEffect(() => {
    const root = document.documentElement;
    const customTheme = customThemes.find((theme) => theme.id === themePreset);
    applyTheme(themeMode, customTheme ? accentForeground(customTheme.canvas) === "#ffffff" : resolvedDark);
    root.dataset.theme = customTheme || THEME_PRESETS.some(t => t.id === themePreset) ? themePreset : "mellon";
    const overrides = {
      "--bg": customTheme?.canvas,
      "--surface": customTheme?.surface,
      "--fg": customTheme?.foreground,
      "--fg-muted": customTheme?.muted,
      "--message-bg": customTheme?.message,
      "--line-base": customTheme?.line,
      "--brand": customTheme?.brand,
      "--brand-contrast": customTheme && accentForeground(customTheme.brand),
      "--sidebar": customTheme?.sidebar,
    };
    for (const [key, value] of Object.entries(overrides)) {
      if (value) root.style.setProperty(key, value);
      else root.style.removeProperty(key);
    }
    root.style.setProperty("--chat-width", chatWidth === "full" ? "100%" : `${chatWidth}px`);
    root.style.fontSize = `${interfaceSize}px`;
    root.style.setProperty("--interface-size", `${interfaceSize}px`);
    root.style.setProperty("--mono-size", `${monoSize}px`);
    root.style.setProperty("--glass-opacity", `${glassOpacity / 100}`);
    root.style.setProperty("--contrast-target", contrast < 100 ? "var(--bg)" : "var(--fg)");
    root.style.setProperty("--contrast-mix", `${Math.abs(contrast - 100)}%`);
    root.style.setProperty("--code-wrap", wordWrap ? "pre-wrap" : "pre");
    if (cornerRadius === "preset") {
      root.style.removeProperty("--radius");
    } else {
      root.style.setProperty("--radius", RADIUS_VALUES[cornerRadius]);
    }
    root.dataset.chatLayout = chatLayout;
    root.dataset.density = density;
    if (readingFont === "custom") ensureCustomFontsStylesheet();
    root.style.setProperty("--font-reading", resolveReadingFontCss(readingFont, customReadingFont));
    if (showMinimap) delete root.dataset.hideMinimap;
    else root.dataset.hideMinimap = "true";
    if (reduceMotion) root.dataset.reduceMotion = "true";
    else delete root.dataset.reduceMotion;

    try {
      window.localStorage.setItem(PRESET_STORAGE_KEY, themePreset);
      window.localStorage.setItem(CONTRAST_STORAGE_KEY, String(contrast));
      window.localStorage.setItem(GLASS_STORAGE_KEY, String(glassOpacity));
      window.localStorage.setItem(CHAT_LAYOUT_STORAGE_KEY, chatLayout);
      window.localStorage.setItem(CHAT_WIDTH_STORAGE_KEY, chatWidth);
      window.localStorage.setItem(INTERFACE_SIZE_STORAGE_KEY, String(interfaceSize));
      window.localStorage.setItem(MONO_SIZE_STORAGE_KEY, String(monoSize));
      window.localStorage.setItem(WORD_WRAP_STORAGE_KEY, String(wordWrap));
      window.localStorage.setItem(RADIUS_STORAGE_KEY, cornerRadius);
      window.localStorage.setItem(DENSITY_STORAGE_KEY, density);
      window.localStorage.setItem(READING_FONT_STORAGE_KEY, readingFont);
      window.localStorage.setItem(CUSTOM_READING_FONT_STORAGE_KEY, customReadingFont);
      window.localStorage.setItem(SHOW_MINIMAP_STORAGE_KEY, String(showMinimap));
      window.localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, String(reduceMotion));
      window.localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(customThemes));
    } catch {
      // ignore
    }
  }, [themeMode, resolvedDark, themePreset, customThemes, contrast, glassOpacity, chatLayout, chatWidth, interfaceSize, monoSize, wordWrap, cornerRadius, density, readingFont, customReadingFont, showMinimap, reduceMotion]);

  const closeThemeEditor = React.useCallback(() => {
    setCreateThemeOpen(false);
    setEditingThemeId(null);
  }, []);

  const populateDraftFromCustom = React.useCallback((theme: CustomTheme, label: string) => {
    const defaults = themeDetails(theme.canvas, theme.surface, theme.foreground, theme.brand);
    setThemeName(label);
    setThemeCanvas(theme.canvas);
    setThemeSurface(theme.surface);
    setThemeSidebar(theme.sidebar || theme.surface);
    setThemeBrand(theme.brand);
    setThemeForeground(theme.foreground);
    setDetailOverrides({
      ...(theme.line && theme.line !== defaults.line && { line: theme.line }),
      ...(theme.muted && theme.muted !== defaults.muted && { muted: theme.muted }),
      ...(theme.message && theme.message !== defaults.message && { message: theme.message }),
    });
  }, []);

  const openThemeCreator = React.useCallback(
    (activePreset: string, presets: typeof THEME_PRESETS) => {
      if (createThemeOpen) {
        closeThemeEditor();
        return;
      }
      setEditingThemeId(null);
      const activeCustom = customThemes.find((theme) => theme.id === activePreset);
      const activeBuiltin = presets.find((preset) => preset.id === activePreset);
      if (activeCustom) {
        populateDraftFromCustom(activeCustom, `${activeCustom.label} copy`);
      } else if (activeBuiltin) {
        const palette = resolvedDark ? activeBuiltin.dark : activeBuiltin.light;
        setThemeName("");
        setThemeCanvas(palette.canvas);
        setThemeSurface(palette.surface);
        setThemeSidebar(palette.sidebar);
        setThemeBrand(palette.brand);
        setThemeForeground(palette.fg);
        setDetailOverrides({ line: palette.line });
      } else {
        setThemeName("");
      }
      setCreateThemeOpen(true);
    },
    [closeThemeEditor, createThemeOpen, customThemes, populateDraftFromCustom, resolvedDark],
  );

  const editCustomTheme = React.useCallback(
    (id: string) => {
      const target = customThemes.find((theme) => theme.id === id);
      if (!target) return;
      setEditingThemeId(id);
      populateDraftFromCustom(target, target.label);
      setCreateThemeOpen(true);
    },
    [customThemes, populateDraftFromCustom],
  );

  const createTheme = React.useCallback(() => {
    const label = themeName.trim();
    if (!label) return;
    const id = editingThemeId ?? `custom:${Date.now().toString(36)}`;
    const theme: CustomTheme = {
      id,
      label,
      canvas: themeCanvas,
      surface: themeSurface,
      brand: themeBrand,
      foreground: themeForeground,
      ...themeDetails(themeCanvas, themeSurface, themeForeground, themeBrand),
      ...detailOverrides,
      sidebar: themeSidebar,
    };
    setCustomThemes((current) =>
      editingThemeId && current.some((entry) => entry.id === editingThemeId)
        ? current.map((entry) => (entry.id === editingThemeId ? theme : entry))
        : [...current, theme],
    );
    setThemePreset(id);
    setEditingThemeId(null);
    setCreateThemeOpen(false);
  }, [editingThemeId, themeName, themeCanvas, themeSurface, themeSidebar, themeBrand, themeForeground, detailOverrides]);

  const deleteCustomTheme = React.useCallback(
    (id: string) => {
      setCustomThemes((current) => current.filter((theme) => theme.id !== id));
      if (themePreset === id) setThemePreset("mellon");
      if (editingThemeId === id) {
        setEditingThemeId(null);
        setCreateThemeOpen(false);
      }
    },
    [editingThemeId, themePreset],
  );

  const resetReadingDefaults = React.useCallback(() => {
    setChatLayout("bubbles");
    setChatWidth("full");
    setInterfaceSize(16);
    setMonoSize(13);
    setWordWrap(true);
    setCornerRadius("rounded");
    setDensity("comfortable");
    setReadingFont("system");
    setCustomReadingFont("");
    setShowMinimap(true);
    setReduceMotion(false);
  }, []);

  const readingIsCustom =
    chatLayout !== "bubbles" ||
    chatWidth !== "full" ||
    interfaceSize !== 16 ||
    monoSize !== 13 ||
    !wordWrap ||
    cornerRadius !== "rounded" ||
    density !== "comfortable" ||
    readingFont !== "system" ||
    !showMinimap ||
    reduceMotion;

  return {
    themeMode,
    setThemeMode,
    themePreset,
    setThemePreset,
    customThemes,
    createThemeOpen,
    setCreateThemeOpen,
    themeName,
    setThemeName,
    details,
    setDetail,
    themeCanvas,
    setThemeCanvas,
    themeSurface,
    setThemeSurface,
    themeSidebar,
    setThemeSidebar,
    themeBrand,
    setThemeBrand,
    themeForeground,
    setThemeForeground,
    contrast,
    setContrast,
    glassOpacity,
    setGlassOpacity,
    cornerRadius,
    setCornerRadius,
    density,
    setDensity,
    readingFont,
    setReadingFont,
    customReadingFont,
    setCustomReadingFont,
    showMinimap,
    setShowMinimap,
    reduceMotion,
    setReduceMotion,
    chatLayout,
    setChatLayout,
    chatWidth,
    setChatWidth,
    interfaceSize,
    setInterfaceSize,
    monoSize,
    setMonoSize,
    wordWrap,
    setWordWrap,
    resolvedDark,
    openThemeCreator,
    editingThemeId,
    editCustomTheme,
    closeThemeEditor,
    createTheme,
    deleteCustomTheme,
    resetReadingDefaults,
    readingIsCustom,
  };
}
