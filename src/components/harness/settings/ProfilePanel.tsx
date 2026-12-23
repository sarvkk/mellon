"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { FOCUS_TOPIC_PRESETS, type FrictionLevel, type LearnerLevel, type LearnerProfile, type ResponseStyle, compileLearnerSystemPrompt } from "@/lib/learner-profile";
import { LearningMode } from "@/lib/acp/protocol";
import { cn } from "@/lib/utils";
import type { SettingsPanelContext } from "./settings-types";

export default function ProfilePanel({ ctx }: { ctx: SettingsPanelContext }) {
  const { onOpenChange, onReplayWalkthrough } = ctx;
  const learnerProfile = ctx.learnerProfile as LearnerProfile;
  const onLearnerProfileChange = ctx.onLearnerProfileChange as (next: LearnerProfile) => void;

  return (
    <>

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
                    <label htmlFor="tutoring-prompt" className="text-[11.5px] font-medium text-dim">
                      Active tutoring system prompt
                    </label>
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
                    id="tutoring-prompt"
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
    </>
  );
}
