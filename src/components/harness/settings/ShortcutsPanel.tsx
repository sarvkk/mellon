"use client";

import * as React from "react";
import {ACP_AGENTS, ACP_AGENT_IDS} from "@/lib/acp/protocol";
import {BUILTIN_SHORTCUTS, type CustomShortcut, type CustomShortcutKind, LEARNING_MODES_ORDER, formatCombo, getEffectiveCombo} from "@/lib/keybinds";
import {Button} from "@/components/ui/button";
import {Plus, RotateCcw, Trash2} from "lucide-react";

import {cn} from "@/lib/utils";
import type {SettingsPanelContext} from "./settings-types";

export default function ShortcutsPanel({ ctx }: { ctx: SettingsPanelContext }) {
  const { keybinds, newShortcutCombo, newShortcutKind, newShortcutLabel, newShortcutPayload, onKeybindsChange, recordingTarget, setNewShortcutCombo, setNewShortcutKind, setNewShortcutLabel, setNewShortcutPayload, setRecordingTarget } = ctx;

  return (
    <>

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
    </>
  );
}
