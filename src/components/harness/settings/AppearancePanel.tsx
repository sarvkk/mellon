"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Check, Monitor, Moon, Plus, Sun, Trash2 } from "lucide-react";
import { Switch } from "@base-ui/react/switch";
import { cn } from "@/lib/utils";
import { ThemePreviewSwatch, type ThemeSwatchPalette } from "./ThemePreviewSwatch";
import type { SettingsPanelContext } from "./settings-types";

export default function AppearancePanel({ ctx }: { ctx: SettingsPanelContext }) {
  const { CHAT_WIDTH_OPTIONS, THEME_PRESETS, chatWidth, contrast, createTheme, createThemeOpen, customThemes, deleteCustomTheme, glassOpacity, interfaceSize, monoSize, openThemeCreator, resolvedDark, setChatWidth, setContrast, setCreateThemeOpen, setGlassOpacity, setInterfaceSize, setMonoSize, setThemeBrand, setThemeCanvas, setThemeForeground, setThemeMode, setThemeName, setThemePreset, setThemeSurface, setWordWrap, themeBrand, themeCanvas, themeForeground, themeMode, themeName, themePreset, themeSurface, wordWrap } = ctx;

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
                      {chatWidth === "full" ? "Full width" : `${chatWidth}px`} · {interfaceSize}px / {monoSize}px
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
    </>
  );
}
