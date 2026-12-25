"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Check, Monitor, Moon, Plus, Sun, Trash2 } from "lucide-react";
import { Switch } from "@base-ui/react/switch";
import { cn } from "@/lib/utils";
import {
  ThemeLiveSpecimen,
  ThemePreviewSwatch,
  ThemeSwatchDots,
  type SpecimenViewMode,
  type ThemeSwatchPalette,
} from "./ThemePreviewSwatch";
import { CustomFontPicker } from "./CustomFontPicker";
import { themeDetails } from "@/lib/theme-presets";
import type { CustomTheme, SettingsPanelContext } from "./settings-types";

function customPalette(theme: CustomTheme): ThemeSwatchPalette {
  const { canvas, surface, sidebar, foreground: fg, brand } = theme;
  const defaults = themeDetails(canvas, surface, fg, brand);
  return {
    canvas, surface, sidebar, fg, brand,
    line: theme.line ?? defaults.line,
    muted: theme.muted ?? defaults.muted,
    message: theme.message ?? defaults.message,
  };
}

export default function AppearancePanel({ ctx }: { ctx: SettingsPanelContext }) {
  const {
    CHAT_WIDTH_OPTIONS,
    THEME_PRESETS,
    chatLayout,
    setChatLayout,
    chatWidth,
    contrast,
    cornerRadius,
    createTheme,
    createThemeOpen,
    customReadingFont,
    customThemes,
    deleteCustomTheme,
    density,
    glassOpacity,
    interfaceSize,
    monoSize,
    openThemeCreator,
    readingFont,
    reduceMotion,
    setChatWidth,
    setContrast,
    setCornerRadius,
    setCreateThemeOpen,
    setCustomReadingFont,
    setDensity,
    setGlassOpacity,
    setInterfaceSize,
    setMonoSize,
    setReadingFont,
    setReduceMotion,
    setShowMinimap,
    setThemeBrand,
    setThemeCanvas,
    setThemeForeground,
    setThemeMode,
    setThemeName,
    setThemePreset,
    setThemeSidebar,
    setThemeSurface,
    setWordWrap,
    showMinimap,
    themeBrand,
    details,
    setDetail,
    themeCanvas,
    themeForeground,
    themeMode,
    themeName,
    themePreset,
    themeSidebar,
    themeSurface,
    wordWrap,
  } = ctx;

  const [hoveredThemeId, setHoveredThemeId] = React.useState<string | null>(null);
  const [specimenMode, setSpecimenMode] = React.useState<SpecimenViewMode>("split");

  const activePreviewId = hoveredThemeId ?? themePreset;
  const previewPreset = THEME_PRESETS.find((p) => p.id === activePreviewId);
  const previewCustom = !previewPreset
    ? customThemes.find((t) => t.id === activePreviewId)
    : undefined;
  const fallbackPreset = THEME_PRESETS[0];

  const specimenLabel = previewPreset?.label ?? previewCustom?.label ?? fallbackPreset.label;
  const specimenDark: ThemeSwatchPalette = previewPreset
    ? previewPreset.dark
    : previewCustom
      ? customPalette(previewCustom)
      : fallbackPreset.dark;
  const specimenLight: ThemeSwatchPalette | undefined = previewPreset
    ? previewPreset.light
    : previewCustom
      ? undefined
      : fallbackPreset.light;

  return (
    <>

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
                        aria-pressed={themeMode === id}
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
                  <div className="mb-3">
                    <h3 className="text-[12.5px] font-medium text-ink">Theme</h3>
                    <p className="mt-0.5 text-[11.5px] text-dim">
                      Hover any palette to preview reading contrast before switching.
                    </p>
                  </div>

                  <div className="mb-3">
                    <ThemeLiveSpecimen
                      label={specimenLabel}
                      isPreviewing={Boolean(hoveredThemeId && hoveredThemeId !== themePreset)}
                      darkPalette={specimenDark}
                      lightPalette={specimenLight}
                      viewMode={specimenMode}
                      onViewModeChange={setSpecimenMode}
                    />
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
                            ["Sidebar", themeSidebar, setThemeSidebar],
                            ["Accent", themeBrand, setThemeBrand],
                            ["Text", themeForeground, setThemeForeground],
                            ["Secondary text", details.muted, (v: string) => setDetail("muted", v)],
                            ["Borders", details.line, (v: string) => setDetail("line", v)],
                            ["Your messages", details.message, (v: string) => setDetail("message", v)],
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
                        <div className="grid rounded-md border border-line bg-panel p-2 sm:col-span-2">
                          <ThemePreviewSwatch
                            palette={{
                              canvas: themeCanvas,
                              surface: themeSurface,
                              sidebar: themeSidebar,
                              ...details,
                              fg: themeForeground,
                              brand: themeBrand,
                            }}
                          />
                        </div>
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

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {THEME_PRESETS.map((preset) => {
                      const active = themePreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setThemePreset(preset.id)}
                          onMouseEnter={() => setHoveredThemeId(preset.id)}
                          onMouseLeave={() => setHoveredThemeId(null)}
                          onFocus={() => setHoveredThemeId(preset.id)}
                          onBlur={() => setHoveredThemeId(null)}
                          className={cn(
                            "group flex h-9 items-center gap-2 rounded-lg border px-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-line-strong",
                            active
                              ? "border-brand bg-brand-soft"
                              : "border-line bg-canvas/60 hover:border-line-strong hover:bg-panel-2/60",
                          )}
                        >
                          <ThemeSwatchDots
                            darkPalette={preset.dark}
                            lightPalette={preset.light}
                          />
                          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">
                            {preset.label}
                          </span>
                          {active && (
                            <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand" />
                          )}
                        </button>
                      );
                    })}

                    {customThemes.map((theme) => {
                      const active = themePreset === theme.id;
                      const swatch = customPalette(theme);
                      return (
                        <div
                          key={theme.id}
                          onMouseEnter={() => setHoveredThemeId(theme.id)}
                          onMouseLeave={() => setHoveredThemeId(null)}
                          className={cn(
                            "group relative flex h-9 items-center rounded-lg border transition-colors",
                            active
                              ? "border-brand bg-brand-soft"
                              : "border-line bg-canvas/60 hover:border-line-strong hover:bg-panel-2/60",
                          )}
                        >
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => setThemePreset(theme.id)}
                            onFocus={() => setHoveredThemeId(theme.id)}
                            onBlur={() => setHoveredThemeId(null)}
                            className="flex h-full min-w-0 flex-1 items-center gap-2 px-2.5 pr-7 text-left outline-none focus-visible:ring-2 focus-visible:ring-line-strong"
                          >
                            <ThemeSwatchDots darkPalette={swatch} />
                            <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">
                              {theme.label}
                            </span>
                            {active && (
                              <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteCustomTheme(theme.id)}
                            className="absolute right-1 rounded p-1 text-dim opacity-0 transition-opacity hover:bg-panel hover:text-danger group-hover:opacity-100 focus-visible:opacity-100"
                            aria-label={`Delete ${theme.label} theme`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={openThemeCreator}
                      aria-expanded={createThemeOpen}
                      className={cn(
                        "flex h-9 items-center justify-center gap-1.5 rounded-lg border border-dashed px-2.5 text-[12px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-line-strong",
                        createThemeOpen
                          ? "border-brand bg-brand-soft text-brand"
                          : "border-line bg-canvas/40 text-dim hover:border-line-strong hover:bg-panel-2/60 hover:text-ink",
                      )}
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{createThemeOpen ? "Close" : "Custom"}</span>
                    </button>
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
                          aria-label="Border contrast"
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
                          Control backdrop density for dialogs and drawers.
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
                          aria-label="Overlay opacity"
                          value={glassOpacity}
                          onChange={(event) => setGlassOpacity(Number(event.target.value))}
                          className="h-1 flex-1 accent-[var(--brand)]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 py-3">
                      <div>
                        <p className="text-[12.5px] font-medium text-ink">Corner radius</p>
                        <p className="mt-0.5 text-[11.5px] text-dim">
                          Use the preset default or lock cards and buttons to a sharper or softer edge.
                        </p>
                      </div>
                      <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
                        {(
                          [
                            { id: "preset", label: "Preset" },
                            { id: "sharp", label: "Sharp" },
                            { id: "balanced", label: "Balanced" },
                            { id: "rounded", label: "Rounded" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={cornerRadius === opt.id}
                            onClick={() => setCornerRadius(opt.id)}
                            className={cn(
                              "rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                              cornerRadius === opt.id
                                ? "bg-panel-2 font-medium text-ink"
                                : "text-dim hover:text-ink",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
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
                  <fieldset>
                    <legend className="mb-2 text-[12.5px] font-medium text-ink">Conversation layout</legend>
                    <p className="mb-2 text-[11.5px] text-dim">
                      Notebook is a full-width tinted prompt. Rail keeps the left accent bar.
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(["bubbles", "notebook", "rail", "transcript"] as const).map((layout) => (
                        <button
                          key={layout}
                          type="button"
                          aria-pressed={chatLayout === layout}
                          onClick={() => setChatLayout(layout)}
                          className={cn(
                            "min-w-0 rounded-lg border p-2 text-left text-[11.5px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-brand",
                            chatLayout === layout
                              ? "border-brand bg-brand-soft text-ink"
                              : "border-line text-dim hover:border-brand/60 hover:text-ink",
                          )}
                        >
                          <span aria-hidden className="flex h-20 flex-col justify-center gap-2.5 rounded-md bg-canvas px-2.5">
                            <span className={cn(
                              "block",
                              layout === "bubbles" && "ml-auto w-2/3 rounded-md rounded-tr-sm bg-brand/25 p-1.5",
                              layout === "notebook" && "rounded-sm border border-line bg-brand-soft p-1.5",
                              layout === "rail" && "rounded-sm border-l-2 border-brand bg-brand-soft p-1.5",
                              layout === "transcript" && "border-b border-line pb-2",
                            )}>
                              {layout !== "bubbles" && <span className="mb-1 block h-1 w-4 rounded bg-brand" />}
                              <span className="block h-1 w-4/5 rounded bg-ink/45" />
                            </span>
                            <span className="space-y-1">
                              <span className="block h-1 w-6 rounded bg-ink/70" />
                              <span className="block h-1 rounded bg-ink/30" />
                              <span className="block h-1 w-2/3 rounded bg-ink/30" />
                            </span>
                          </span>
                          <span className="mt-1.5 flex flex-wrap items-center justify-between capitalize">
                            {layout}
                            {chatLayout === layout && <Check aria-hidden className="size-3.5 text-brand" />}
                          </span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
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

                  <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[12.5px] font-medium text-ink">Reading density</p>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Adjust line height and vertical breathing room in study turns.
                      </p>
                    </div>
                    <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
                      {(
                        [
                          { id: "compact", label: "Compact" },
                          { id: "comfortable", label: "Comfortable" },
                          { id: "spacious", label: "Spacious" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={density === opt.id}
                          onClick={() => setDensity(opt.id)}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                            density === opt.id
                              ? "bg-panel-2 font-medium text-ink"
                              : "text-dim hover:text-ink",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="text-[12.5px] font-medium text-ink">Reading font</p>
                        <p className="mt-0.5 text-[11.5px] text-dim">
                          Pick a built-in typeface, browse installed system fonts, or upload a .woff2 / .ttf file.
                        </p>
                      </div>
                      <div className="inline-flex flex-wrap rounded-lg border border-line bg-panel p-0.5">
                        {(
                          [
                            { id: "sans", label: "Geist" },
                            { id: "system", label: "System UI" },
                            { id: "serif", label: "Georgia" },
                            { id: "charter", label: "Charter" },
                            { id: "mono", label: "Mono" },
                            { id: "custom", label: "Custom" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={readingFont === opt.id}
                            onClick={() => setReadingFont(opt.id)}
                            className={cn(
                              "rounded-md px-2 py-1 text-[11.5px] transition-colors",
                              readingFont === opt.id
                                ? "bg-panel-2 font-medium text-ink"
                                : "text-dim hover:text-ink",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {readingFont === "custom" && (
                      <CustomFontPicker
                        value={customReadingFont}
                        onChange={setCustomReadingFont}
                      />
                    )}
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

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[12.5px] font-medium text-ink">Turn minimap</p>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Show the quick-jump rail along the left edge of multi-turn tracks.
                      </p>
                    </div>
                    <Switch.Root
                      checked={showMinimap}
                      onCheckedChange={setShowMinimap}
                      aria-label="Show turn minimap"
                      className={cn(
                        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                        showMinimap ? "border-brand bg-brand" : "border-line bg-panel-2",
                      )}
                    >
                      <Switch.Thumb
                        className={cn(
                          "pointer-events-none block h-3.5 w-3.5 rounded-full bg-brand-contrast transition-transform",
                          showMinimap ? "translate-x-[18px]" : "translate-x-[2px]",
                        )}
                      />
                    </Switch.Root>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[12.5px] font-medium text-ink">Reduce motion</p>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Disable UI transitions and streaming pulse animations inside Mellon.
                      </p>
                    </div>
                    <Switch.Root
                      checked={reduceMotion}
                      onCheckedChange={setReduceMotion}
                      aria-label="Reduce motion"
                      className={cn(
                        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                        reduceMotion ? "border-brand bg-brand" : "border-line bg-panel-2",
                      )}
                    >
                      <Switch.Thumb
                        className={cn(
                          "pointer-events-none block h-3.5 w-3.5 rounded-full bg-brand-contrast transition-transform",
                          reduceMotion ? "translate-x-[18px]" : "translate-x-[2px]",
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
                      {chatWidth === "full" ? "Full width" : `${chatWidth}px`} · {interfaceSize}px / {monoSize}px · {density}
                    </span>
                  </div>
                  <div className="reading-prose">
                    <p className="text-[13px] text-ink">
                      Before jumping to the solution, predict what happens when a session cancels
                      mid-stream.
                    </p>
                  </div>
                  <pre className="mt-2.5 overflow-x-auto rounded-md border border-line bg-panel p-2.5 font-mono text-dim">
                    <code>
                      {`{"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"trk_01","reason":"user_abort"}}`}
                    </code>
                  </pre>
                </div>
                </section>
              </div>
    </>
  );
}
