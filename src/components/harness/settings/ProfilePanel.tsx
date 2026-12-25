"use client";

import * as React from "react";
import { Check, Copy, Pencil, Plus, RotateCcw, Route, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  FOCUS_TOPIC_PRESETS,
  compileLearnerSystemPrompt,
  type FrictionLevel,
  type LearnerLevel,
  type LearnerProfile,
  type ResponseStyle,
} from "@/lib/learner-profile";
import type { LearningMode } from "@/lib/acp/protocol";
import { cn } from "@/lib/utils";
import type { SettingsPanelContext } from "./settings-types";

const LEVEL_OPTIONS: Array<{ id: LearnerLevel; label: string; hint: string }> = [
  { id: "beginner", label: "Beginner", hint: "Intuition first, minimal jargon" },
  { id: "practitioner", label: "Practitioner", hint: "Tradeoffs, patterns, real code" },
  { id: "research", label: "Research", hint: "Formalisms, invariants, papers" },
];

const FRICTION_OPTIONS: Array<{ id: FrictionLevel; label: string; hint: string }> = [
  { id: "gentle", label: "Gentle", hint: "Light check-ins, quick hints" },
  { id: "balanced", label: "Balanced", hint: "One prediction before explaining" },
  { id: "strict", label: "Strict", hint: "Socratic — earn every step" },
];

const MODE_OPTIONS: Array<{ id: LearningMode; label: string; hint: string }> = [
  { id: "explain", label: "/explain", hint: "Mental models" },
  { id: "plan", label: "/plan", hint: "Roadmaps" },
  { id: "feynman", label: "/feynman", hint: "Teach-back" },
  { id: "quiz", label: "/quiz", hint: "Recall drills" },
  { id: "code", label: "/code", hint: "Minimal builds" },
  { id: "crucible", label: "/crucible", hint: "Reinvention" },
];

export default function ProfilePanel({ ctx }: { ctx: SettingsPanelContext }) {
  const { onOpenChange, onReplayWalkthrough } = ctx;
  const learnerProfile = ctx.learnerProfile as LearnerProfile;
  const onLearnerProfileChange = ctx.onLearnerProfileChange as (next: LearnerProfile) => void;

  const [customTopic, setCustomTopic] = React.useState("");
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);
  const [editingOverride, setEditingOverride] = React.useState(false);

  const isCustomPrompt = Boolean(learnerProfile.customSystemPrompt?.trim());
  const isPromptEditable = isCustomPrompt || editingOverride;
  const effectivePrompt: string = isCustomPrompt
    ? (learnerProfile.customSystemPrompt ?? "")
    : compileLearnerSystemPrompt(learnerProfile);

  const activeLevelHint =
    LEVEL_OPTIONS.find((o) => o.id === learnerProfile.level)?.hint ?? "";
  const activeFrictionHint =
    FRICTION_OPTIONS.find((o) => o.id === learnerProfile.frictionLevel)?.hint ?? "";

  const addCustomTopic = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customTopic.trim();
    if (!trimmed) return;
    if (learnerProfile.focusTopics.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setCustomTopic("");
      return;
    }
    onLearnerProfileChange({
      ...learnerProfile,
      focusTopics: [...learnerProfile.focusTopics, trimmed].slice(0, 10),
    });
    setCustomTopic("");
  };

  const removeTopic = (topic: string) => {
    onLearnerProfileChange({
      ...learnerProfile,
      focusTopics: learnerProfile.focusTopics.filter((t) => t !== topic),
    });
  };

  const copyPrompt = () => {
    navigator.clipboard?.writeText(effectivePrompt).then(
      () => {
        setCopiedPrompt(true);
        toast.success("Tutoring prompt copied.");
        window.setTimeout(() => setCopiedPrompt(false), 1400);
      },
      () => toast.error("Could not copy prompt."),
    );
  };

  return (
    <div className="space-y-5">
      {/* Identity */}
      <section className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-[11.5px] font-medium text-dim">Name (optional)</span>
          <input
            type="text"
            value={learnerProfile.name}
            onChange={(e) =>
              onLearnerProfileChange({ ...learnerProfile, name: e.target.value })
            }
            placeholder="e.g. Alex"
            className="h-8 w-full rounded-md border border-line bg-canvas px-2.5 text-xs text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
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
            className="h-8 w-full rounded-md border border-line bg-canvas px-2.5 text-xs text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
          />
        </label>
      </section>

      {/* Tutoring Calibration — compact settings rows matching Appearance */}
      <section className="space-y-2.5 border-t border-line pt-4">
        <h3 className="text-[12.5px] font-medium text-ink">Tutoring calibration</h3>
        <div className="divide-y divide-line rounded-lg border border-line bg-canvas/55 px-4">
          {/* Background level */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-ink">Background level</p>
              <p className="mt-0.5 text-[11px] text-dim">{activeLevelHint}</p>
            </div>
            <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
              {LEVEL_OPTIONS.map((opt) => {
                const active = learnerProfile.level === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onLearnerProfileChange({ ...learnerProfile, level: opt.id })}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                      active
                        ? "bg-brand-soft font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Productive friction */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-ink">Productive friction</p>
              <p className="mt-0.5 text-[11px] text-dim">{activeFrictionHint}</p>
            </div>
            <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
              {FRICTION_OPTIONS.map((opt) => {
                const active = learnerProfile.frictionLevel === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onLearnerProfileChange({ ...learnerProfile, frictionLevel: opt.id })
                    }
                    className={cn(
                      "rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                      active
                        ? "bg-brand-soft font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Default mode */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-ink">Default mode</p>
              <p className="mt-0.5 text-[11px] text-dim">Starting slash mode for new tracks.</p>
            </div>
            <div className="inline-flex flex-wrap rounded-lg border border-line bg-panel p-0.5">
              {MODE_OPTIONS.map((mode) => {
                const active = learnerProfile.defaultMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={active}
                    title={mode.hint}
                    onClick={() =>
                      onLearnerProfileChange({ ...learnerProfile, defaultMode: mode.id })
                    }
                    className={cn(
                      "rounded-md px-2 py-1 font-mono text-[11px] transition-colors",
                      active
                        ? "bg-brand-soft font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Response style */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-ink">Response style</p>
              <p className="mt-0.5 text-[11px] text-dim">
                Tight mental models vs deeper walkthroughs.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
              {(["concise", "thorough"] as ResponseStyle[]).map((style) => (
                <button
                  key={style}
                  type="button"
                  aria-pressed={learnerProfile.responseStyle === style}
                  onClick={() =>
                    onLearnerProfileChange({ ...learnerProfile, responseStyle: style })
                  }
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[11.5px] capitalize transition-colors",
                    learnerProfile.responseStyle === style
                      ? "bg-brand-soft font-medium text-ink"
                      : "text-dim hover:text-ink",
                  )}
                >
                  {style}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Focus Topics */}
      <section className="space-y-2 border-t border-line pt-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[12.5px] font-medium text-ink">Focus topics</h3>
          <span className="font-mono text-[11px] tabular-nums text-dim">
            {learnerProfile.focusTopics.length}/10
          </span>
        </div>

        <form onSubmit={addCustomTopic} className="flex items-center gap-2">
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="Add topic (e.g. AI inference engines, Rust async)…"
            maxLength={60}
            className="h-8 flex-1 rounded-md border border-line bg-canvas px-2.5 text-xs text-ink outline-none placeholder:text-dim focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
          />
          <Button type="submit" size="sm" variant="outline" disabled={!customTopic.trim()}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Add
          </Button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {learnerProfile.focusTopics.map((topic) => (
            <span
              key={topic}
              className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-panel-2 px-2 py-0.5 text-[11px] font-medium text-ink"
            >
              <span>{topic}</span>
              <button
                type="button"
                onClick={() => removeTopic(topic)}
                aria-label={`Remove ${topic}`}
                className="rounded p-0.5 text-dim transition-colors hover:bg-panel hover:text-ink"
              >
                <X className="h-2.5 w-2.5" aria-hidden />
              </button>
            </span>
          ))}
          {FOCUS_TOPIC_PRESETS.filter((t) => !learnerProfile.focusTopics.includes(t)).map(
            (topic) => (
              <button
                key={topic}
                type="button"
                onClick={() =>
                  onLearnerProfileChange({
                    ...learnerProfile,
                    focusTopics: [...learnerProfile.focusTopics, topic].slice(0, 10),
                  })
                }
                className="inline-flex items-center gap-1 rounded-md border border-dashed border-line bg-canvas/50 px-2 py-0.5 text-[11px] text-dim transition-colors hover:border-line-strong hover:text-ink"
              >
                <Plus className="h-2.5 w-2.5" aria-hidden />
                {topic}
              </button>
            ),
          )}
        </div>
      </section>

      {/* Standing Instructions (composes cleanly with calibration) */}
      <section className="space-y-1.5 border-t border-line pt-4">
        <label htmlFor="custom-instructions" className="block text-[12.5px] font-medium text-ink">
          Additional instructions
        </label>
        <p className="text-[11px] text-dim">
          Appended to your compiled tutoring prompt without overriding the calibration settings above.
        </p>
        <textarea
          id="custom-instructions"
          rows={2}
          value={learnerProfile.customInstructions}
          onChange={(e) =>
            onLearnerProfileChange({ ...learnerProfile, customInstructions: e.target.value })
          }
          placeholder="e.g. Always require memory/bandwidth math before naming optimizations."
          className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs leading-relaxed text-ink outline-none placeholder:text-dim focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
        />
      </section>

      {/* Active Tutoring System Prompt — read-only preview until explicit override */}
      <section className="space-y-2 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label htmlFor="tutoring-prompt" className="text-[12.5px] font-medium text-ink">
              Active tutoring system prompt
            </label>
            <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[10px] text-dim">
              {isCustomPrompt ? "Custom override" : "Auto-generated"}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={copyPrompt}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              {copiedPrompt ? (
                <Check className="h-3 w-3 text-ok" aria-hidden />
              ) : (
                <Copy className="h-3 w-3" aria-hidden />
              )}
              <span>{copiedPrompt ? "Copied" : "Copy"}</span>
            </button>
            {isPromptEditable ? (
              <button
                type="button"
                onClick={() => {
                  setEditingOverride(false);
                  if (isCustomPrompt) {
                    onLearnerProfileChange({ ...learnerProfile, customSystemPrompt: "" });
                  }
                }}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-brand transition-colors hover:bg-brand-soft"
              >
                <RotateCcw className="h-3 w-3" aria-hidden />
                <span>{isCustomPrompt ? "Reset to auto" : "Done"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setEditingOverride(true)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              >
                <Pencil className="h-3 w-3" aria-hidden />
                <span>Override</span>
              </button>
            )}
          </div>
        </div>
        {isPromptEditable && (
          <p className="text-[11px] text-dim">
            Editing this replaces the auto-generated prompt and pauses calibration fields above until reset.
          </p>
        )}
        <textarea
          id="tutoring-prompt"
          rows={5}
          readOnly={!isPromptEditable}
          value={effectivePrompt}
          onChange={(e) => {
            if (!isPromptEditable) return;
            onLearnerProfileChange({
              ...learnerProfile,
              customSystemPrompt: e.target.value,
            });
          }}
          className={cn(
            "w-full rounded-lg border border-line p-3 font-mono text-[11px] leading-relaxed outline-none",
            isPromptEditable
              ? "bg-canvas text-ink focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
              : "bg-canvas/55 text-dim cursor-default",
          )}
        />
      </section>

      {onReplayWalkthrough && (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
          <div className="flex items-center gap-2 text-[12px] text-dim">
            <Route className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
            <span>Need a refresher on Mellon’s workflow?</span>
          </div>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              onOpenChange(false);
              onReplayWalkthrough();
            }}
            className="text-dim hover:text-ink"
          >
            Replay tour
          </Button>
        </div>
      )}
    </div>
  );
}
