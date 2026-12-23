"use client";

import * as React from "react";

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

export type ThemeMode = "system" | "dark" | "light";

export interface CustomTheme {
  id: string;
  label: string;
  canvas: string;
  surface: string;
  brand: string;
  foreground: string;
  sidebar: string;
}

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
    const stored = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (stored === "system" || stored === "dark" || stored === "light") return stored;
  } catch {
    // ignore
  }
  return "system";
}

function readPreset(): string {
  try {
    const stored = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (stored) return stored;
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

/**
 * Extracted from SettingsSheet.tsx: theme mode, preset, custom themes, and typography state management.
 */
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
  const [themeName, setThemeName] = React.useState("");
  const [themeCanvas, setThemeCanvas] = React.useState("#151513");
  const [themeSurface, setThemeSurface] = React.useState("#1c1c19");
  const [themeBrand, setThemeBrand] = React.useState("#c9a86a");
  const [themeForeground, setThemeForeground] = React.useState("#ebe8de");
  const [contrast, setContrast] = React.useState(() => readNumber(CONTRAST_STORAGE_KEY, 100));
  const [glassOpacity, setGlassOpacity] = React.useState(() => readNumber(GLASS_STORAGE_KEY, 60));
  const [chatWidth, setChatWidth] = React.useState(() => {
    try {
      const stored = window.localStorage.getItem(CHAT_WIDTH_STORAGE_KEY);
      // "760" was the old default (before Compact existed); map it to the new default.
      // "1120" was the old Full cap.
      if (!stored || stored === "760") return "900";
      if (stored === "1120") return "full";
      return stored;
    } catch {
      return "900";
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

  const resolvedDark = React.useMemo(() => {
    if (themeMode === "dark") return true;
    if (themeMode === "light") return false;
    if (typeof window === "undefined") return true;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }, [themeMode]);

  // Apply theme, preset, and typography settings to DOM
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
    root.style.setProperty("--chat-width", chatWidth === "full" ? "100%" : `${chatWidth}px`);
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
  }, [themeMode, themePreset, customThemes, contrast, glassOpacity, chatWidth, interfaceSize, monoSize, wordWrap]);

  const openThemeCreator = React.useCallback(
    (activePreset: string, presets: Array<{id: string; dark: any; light: any}>) => {
      const activeCustom = customThemes.find((theme) => theme.id === activePreset);
      const activeBuiltin = presets.find((preset) => preset.id === activePreset);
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
    },
    [customThemes, resolvedDark],
  );

  const createTheme = React.useCallback(() => {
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
  }, [themeName, themeCanvas, themeSurface, themeBrand, themeForeground]);

  const deleteCustomTheme = React.useCallback(
    (id: string) => {
      setCustomThemes((current) => current.filter((theme) => theme.id !== id));
      if (themePreset === id) setThemePreset("true-dark");
    },
    [themePreset],
  );

  const resetReadingDefaults = React.useCallback(() => {
    setChatWidth("900");
    setInterfaceSize(16);
    setMonoSize(13);
    setWordWrap(true);
  }, []);

  const readingIsCustom = chatWidth !== "900" || interfaceSize !== 16 || monoSize !== 13 || !wordWrap;

  return {
    themeMode,
    setThemeMode,
    themePreset,
    setThemePreset,
    customThemes,
    setCustomThemes,
    createThemeOpen,
    setCreateThemeOpen,
    themeName,
    setThemeName,
    themeCanvas,
    setThemeCanvas,
    themeSurface,
    setThemeSurface,
    themeBrand,
    setThemeBrand,
    themeForeground,
    setThemeForeground,
    contrast,
    setContrast,
    glassOpacity,
    setGlassOpacity,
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
    createTheme,
    deleteCustomTheme,
    resetReadingDefaults,
    readingIsCustom,
  };
}
