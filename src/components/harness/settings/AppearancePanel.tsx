"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Check, Monitor, Moon, Pencil, Plus, Sun, Trash2 } from "lucide-react";
import { SettingsSwitch } from "./SettingsSwitch";
import { cn } from "@/lib/utils";
import {
  ThemeLiveSpecimen,
  ThemePreviewSwatch,
  type SpecimenViewMode,
  type ThemeSwatchPalette,
} from "./ThemePreviewSwatch";
import { CustomFontPicker } from "./CustomFontPicker";
import { accentForeground, contrastRatio, THEME_PRESETS, themeDetails } from "@/lib/theme-presets";
import { CHAT_WIDTH_OPTIONS } from "./settings-constants";
import type { CustomTheme, SettingsPanelContext } from "./settings-types";

function customPalette(theme: CustomTheme): ThemeSwatchPalette {
  const { canvas, surface, sidebar, foreground: fg, brand } = theme;
  const defaults = themeDetails(canvas, surface, fg, brand);
  return {
    canvas, surface, sidebar, fg, brand, brandContrast: accentForeground(brand),
    line: theme.line ?? defaults.line,
    muted: theme.muted ?? defaults.muted,
    message: theme.message ?? defaults.message,
  };
}

export default function AppearancePanel({ ctx }: { ctx: SettingsPanelContext }) {
  const {
    chatLayout,
    setChatLayout,
    chatWidth,
    closeThemeEditor,
    contrast,
    cornerRadius,
    createTheme,
    createThemeOpen,
    customReadingFont,
    customThemes,
    deleteCustomTheme,
    density,
    editCustomTheme,
    editingThemeId,
    glassOpacity,
    interfaceSize,
    monoSize,
    openThemeCreator,
    readingFont,
    resolvedDark,
    reduceMotion,
    setChatWidth,
    setContrast,
    setCornerRadius,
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
  const [specimenMode, setSpecimenMode] = React.useState<SpecimenViewMode | null>(null);
  const [narrowViewport, setNarrowViewport] = React.useState(false);
  React.useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const sync = () => setNarrowViewport(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const defaultPreview: SpecimenViewMode = narrowViewport
    ? resolvedDark ? "dark" : "light"
    : "split";
  const draft: ThemeSwatchPalette = {
    canvas: themeCanvas, surface: themeSurface, sidebar: themeSidebar, fg: themeForeground,
    brand: themeBrand, brandContrast: accentForeground(themeBrand), ...details,
  };
  const palettes = [
    ...THEME_PRESETS,
    ...customThemes.map(theme => ({
      id: theme.id, label: theme.label, dark: customPalette(theme), light: undefined,
    })),
  ];
  const activePreviewId = hoveredThemeId ?? themePreset;
  const preview = palettes.find(p => p.id === activePreviewId) ?? THEME_PRESETS[0];
  const fixedPalette = customThemes.some(theme => theme.id === themePreset);

  return (
    <>

              <div className="space-y-6">
                <section className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="text-[12.5px] font-medium text-ink">Color mode</h3>
                    <p className="mt-0.5 text-[11.5px] text-dim">
                      {fixedPalette
                        ? "Custom colors stay fixed. This setting applies to built-in themes."
                        : "Follow your system or choose a light or dark palette."}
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
                            ? "bg-brand-soft font-medium text-brand"
                            : "text-dim hover:text-ink",
                        )}
                      >
                        <Icon className="h-3 w-3" />
                        {label}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="@container border-t border-line pt-5">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-[12.5px] font-medium text-ink">Theme</h3>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        {createThemeOpen
                          ? editingThemeId
                            ? "Adjust the colors below to update this theme."
                            : "Adjust the colors below to preview your theme."
                          : "Hover or focus a theme to preview it. Select it to apply."}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={openThemeCreator}
                      aria-expanded={createThemeOpen}
                      className="text-xs aria-expanded:bg-brand-soft aria-expanded:text-brand"
                    >
                      {!createThemeOpen && <Plus aria-hidden className="size-3.5" />}
                      {createThemeOpen ? "Close editor" : "Custom"}
                    </Button>
                  </div>

                  <div className="mb-3">
                    <ThemeLiveSpecimen
                      label={createThemeOpen ? themeName.trim() || "Custom" : preview.label}
                      isPreviewing={createThemeOpen || activePreviewId !== themePreset}
                      darkPalette={createThemeOpen ? draft : preview.dark}
                      lightPalette={createThemeOpen ? undefined : preview.light}
                      viewMode={specimenMode ?? defaultPreview}
                      onViewModeChange={setSpecimenMode}
                    />
                  </div>

                  {createThemeOpen && (
                    <div className="mb-4 rounded-lg border border-line bg-canvas p-3.5">
                      <div className="grid gap-3 @xl:grid-cols-2">
                        <label className="space-y-1 @xl:col-span-2">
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
                          <ThemeColor key={label} label={label} value={value} onChange={setter} />
                        ))}
                        <ContrastFeedback palette={draft} />
                      </div>
                      <div className="mt-3 flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={closeThemeEditor}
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
                          {editingThemeId ? "Save changes" : "Save theme"}
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
                    {palettes.map(({ id, label, light, dark }) => {
                      const active = themePreset === id;
                      const palette = resolvedDark || !light ? dark : light;
                      return (
                        <div key={id} className="relative min-w-0">
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setThemePreset(id);
                              closeThemeEditor();
                            }}
                            onMouseEnter={() => setHoveredThemeId(id)}
                            onMouseLeave={() => setHoveredThemeId(null)}
                            onFocus={() => setHoveredThemeId(id)}
                            onBlur={() => setHoveredThemeId(null)}
                            className={cn(
                              "flex w-full flex-col gap-1.5 rounded-lg border p-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-panel focus-visible:outline-none",
                              active
                                ? "border-brand bg-brand-soft"
                                : "border-line bg-canvas/60 hover:border-line-strong hover:bg-panel-2",
                            )}
                          >
                            <ThemePreviewSwatch palette={palette} />
                            <span className={cn("flex w-full items-center gap-1 px-1 pb-0.5 text-xs font-medium", !light && "pr-12")}>
                              <span className="min-w-0 flex-1 truncate">{label}</span>
                              {active && <Check aria-hidden className="size-3.5 shrink-0 text-brand" />}
                            </span>
                          </button>
                          {!light && (
                            <div className="absolute right-1 bottom-1 flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => editCustomTheme(id)}
                                className={cn(
                                  "rounded p-1 text-dim transition-colors hover:bg-panel hover:text-ink",
                                  editingThemeId === id && "bg-panel text-brand",
                                )}
                                aria-label={`Edit ${label} theme`}
                                title={`Edit ${label} theme`}
                              >
                                <Pencil className="size-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteCustomTheme(id)}
                                className="rounded p-1 text-dim transition-colors hover:bg-panel hover:text-danger"
                                aria-label={`Delete ${label} theme`}
                                title={`Delete ${label} theme`}
                              >
                                <Trash2 className="size-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>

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
                                ? "bg-brand-soft font-medium text-brand"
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
                            "min-w-0 rounded-lg border p-2 text-left text-[11.5px] font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand",
                            chatLayout === layout
                              ? "border-brand bg-brand-soft text-ink"
                              : "border-line text-dim hover:border-brand/60 hover:text-ink",
                          )}
                        >
                          <span aria-hidden className="flex h-20 flex-col justify-center gap-2.5 rounded-md bg-canvas px-2.5">
                            <span className={cn(
                              "block",
                              layout === "bubbles" && "ml-auto w-2/3 rounded-md rounded-tr-sm bg-message p-1.5",
                              layout === "notebook" && "rounded-sm border border-line bg-message p-1.5",
                              layout === "rail" && "rounded-sm border-l-2 border-brand bg-message p-1.5",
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
                              ? "bg-brand-soft font-medium text-brand"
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
                              ? "bg-brand-soft font-medium text-brand"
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
                              ? "bg-brand-soft font-medium text-brand"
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
                              ? "bg-brand-soft font-medium text-brand"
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
                                ? "bg-brand-soft font-medium text-brand"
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
                    <SettingsSwitch
                      checked={wordWrap}
                      onCheckedChange={setWordWrap}
                      ariaLabel="Wrap code lines"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[12.5px] font-medium text-ink">Turn minimap</p>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Show the quick-jump rail along the left edge of multi-turn tracks.
                      </p>
                    </div>
                    <SettingsSwitch
                      checked={showMinimap}
                      onCheckedChange={setShowMinimap}
                      ariaLabel="Show turn minimap"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[12.5px] font-medium text-ink">Reduce motion</p>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Disable UI transitions and streaming pulse animations inside Mellon.
                      </p>
                    </div>
                    <SettingsSwitch
                      checked={reduceMotion}
                      onCheckedChange={setReduceMotion}
                      ariaLabel="Reduce motion"
                    />
                  </div>
                </div>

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

function ContrastFeedback({ palette }: { palette: ThemeSwatchPalette }) {
  const { canvas, surface, sidebar, fg, brand, muted, message } = palette;
  const checks = [
    { label: "Text", color: fg, surfaces: [canvas, surface, sidebar, message] },
    { label: "Secondary text", color: muted, surfaces: [canvas, surface, sidebar] },
    { label: "Accent", color: brand, surfaces: [canvas, surface, sidebar, message] },
  ];
  return (
    <div role="status" className="space-y-1 text-xs text-dim @xl:col-span-2">
      <p>Lowest contrast across surfaces. Aim for 4.5:1 or higher.</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
        {checks.map(({ label, color, surfaces }) => {
          const ratio = Math.min(...surfaces.map(bg => contrastRatio(color, bg)));
          return (
            <span key={label} className={ratio < 4.5 ? "font-medium text-warning" : "text-ok"}>
              {label} {ratio.toFixed(2)}:1{ratio < 4.5 && " · Low"}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function ThemeColor({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  const [draft, setDraft] = React.useState<string | null>(null);
  const hex = draft?.trim().replace(/^#/, "") ?? "";
  const short = /^[a-f0-9]{3}$/i.test(hex);
  const valid = /^[a-f0-9]{6}$/i.test(hex);
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-line bg-panel px-2.5 py-1.5">
      <span className="text-[11.5px] text-dim">{label}</span>
      <div className="flex items-center gap-2">
        <Input
          aria-label={label + " hex"}
          aria-invalid={draft !== null && !short && !valid}
          className="h-7 w-20 rounded-md px-1.5 font-mono text-xs md:text-xs"
          spellCheck={false}
          value={draft ?? value}
          onFocus={event => event.currentTarget.select()}
          onChange={event => {
            const text = event.target.value;
            setDraft(text);
            if (/^#?[a-f0-9]{6}$/i.test(text.trim())) onChange("#" + text.trim().slice(-6));
          }}
          onBlur={() => {
            if (short) onChange("#" + [...hex].map(c => c + c).join(""));
            setDraft(null);
          }}
          onKeyDown={event => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        <input type="color" aria-label={label + " color picker"} value={value}
          onChange={event => onChange(event.target.value)}
          className="h-6 w-6 cursor-pointer rounded border border-line bg-transparent p-0" />
      </div>
    </div>
  );
}
