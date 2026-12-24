"use client";

import * as React from "react";
import {
  BookOpen,
  Check,
  CheckSquare,
  Code2,
  Copy,
  Flame,
  ListTree,
  MessagesSquare,
  Plus,
  RotateCcw,
  Route,
  X,
} from "lucide-react";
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

const MODE_OPTIONS: Array<{
  id: LearningMode;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "explain", label: "/explain", hint: "Mental models", icon: BookOpen },
  { id: "plan", label: "/plan", hint: "Roadmaps", icon: ListTree },
  { id: "feynman", label: "/feynman", hint: "Teach-back", icon: MessagesSquare },
  { id: "quiz", label: "/quiz", hint: "Recall drills", icon: CheckSquare },
  { id: "code", label: "/code", hint: "Minimal builds", icon: Code2 },
  { id: "crucible", label: "/crucible", hint: "Reinvention", icon: Flame },
];

export default function ProfilePanel({ ctx }: { ctx: SettingsPanelContext }) {
  const { onOpenChange, onReplayWalkthrough } = ctx;
  const learnerProfile = ctx.learnerProfile as LearnerProfile;
  const onLearnerProfileChange = ctx.onLearnerProfileChange as (next: LearnerProfile) => void;

  const [customTopic, setCustomTopic] = React.useState("");
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);

  const isCustomPrompt = Boolean(learnerProfile.customSystemPrompt?.trim());
  const effectivePrompt: string = isCustomPrompt
    ? (learnerProfile.customSystemPrompt ?? "")
    : compileLearnerSystemPrompt(learnerProfile);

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
    <div className="space-y-6">
      {/* Identity & Context */}
      <section className="space-y-3">
        <div>
          <h3 className="text-[12.5px] font-medium text-ink">Learner profile</h3>
          <p className="mt-0.5 text-[11.5px] text-dim">
            Shapes examples, analogies, and how every agent adapts explanations to you.
          </p>
        </div>
        <div className="grid gap-3 rounded-lg border border-line bg-canvas/55 p-3.5 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[11.5px] font-medium text-dim">Name (optional)</span>
            <input
              type="text"
              value={learnerProfile.name}
              onChange={(e) =>
                onLearnerProfileChange({ ...learnerProfile, name: e.target.value })
              }
              placeholder="e.g. Alex"
              className="h-8 w-full rounded-md border border-line bg-panel px-2.5 text-xs text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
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
              className="h-8 w-full rounded-md border border-line bg-panel px-2.5 text-xs text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
            />
          </label>
        </div>
      </section>

      {/* Tutoring Calibration */}
      <section className="space-y-4 border-t border-line pt-5">
        <div>
          <h3 className="text-[12.5px] font-medium text-ink">Tutoring calibration</h3>
          <p className="mt-0.5 text-[11.5px] text-dim">
            Control depth, productive friction, and how new study tracks start.
          </p>
        </div>

        {/* Background Level */}
        <div className="space-y-1.5">
          <span className="text-[11.5px] font-medium text-dim">Background level</span>
          <div className="grid gap-2 sm:grid-cols-3">
            {LEVEL_OPTIONS.map((opt) => {
              const active = learnerProfile.level === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onLearnerProfileChange({ ...learnerProfile, level: opt.id })}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-left transition-colors",
                    active
                      ? "border-brand bg-brand-soft text-ink"
                      : "border-line bg-canvas/60 text-dim hover:border-line-strong hover:text-ink",
                  )}
                >
                  <div className="text-[12.5px] font-medium text-ink">{opt.label}</div>
                  <div className="mt-0.5 text-[11px] text-dim">{opt.hint}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Productive Friction */}
        <div className="space-y-1.5">
          <span className="text-[11.5px] font-medium text-dim">Productive friction</span>
          <div className="grid gap-2 sm:grid-cols-3">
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
                    "rounded-lg border px-3 py-2 text-left transition-colors",
                    active
                      ? "border-brand bg-brand-soft text-ink"
                      : "border-line bg-canvas/60 text-dim hover:border-line-strong hover:text-ink",
                  )}
                >
                  <div className="text-[12.5px] font-medium text-ink">{opt.label}</div>
                  <div className="mt-0.5 text-[11px] text-dim">{opt.hint}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Default Mode + Response Style */}
        <div className="divide-y divide-line rounded-lg border border-line bg-canvas/55 px-4">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="text-[12.5px] font-medium text-ink">Default mode</p>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Starting slash mode for new study tracks.
              </p>
            </div>
            <div className="inline-flex flex-wrap rounded-lg border border-line bg-panel p-0.5">
              {MODE_OPTIONS.map((mode) => {
                const Icon = mode.icon;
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
                      "inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] transition-colors",
                      active
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    <Icon className="h-3 w-3" aria-hidden />
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="text-[12.5px] font-medium text-ink">Response style</p>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Tight bulleted mental models vs deeper walkthroughs.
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
                      ? "bg-panel-2 font-medium text-ink"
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
      <section className="space-y-2.5 border-t border-line pt-5">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h3 className="text-[12.5px] font-medium text-ink">Focus topics</h3>
            <p className="mt-0.5 text-[11.5px] text-dim">
              Shown as starting points on new tracks (up to 10 topics).
            </p>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-dim">
            {learnerProfile.focusTopics.length}/10
          </span>
        </div>

        <form onSubmit={addCustomTopic} className="flex items-center gap-2">
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="Add your own topic (e.g. AI inference engines, Rust async)…"
            maxLength={60}
            className="h-8 flex-1 rounded-md border border-line bg-canvas px-2.5 text-xs text-ink outline-none placeholder:text-dim focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
          />
          <Button type="submit" size="sm" variant="outline" disabled={!customTopic.trim()}>
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </form>

        {learnerProfile.focusTopics.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {learnerProfile.focusTopics.map((topic) => (
              <span
                key={topic}
                className="inline-flex items-center gap-1 rounded-full border border-brand/40 bg-brand-soft px-2.5 py-0.5 text-[11.5px] font-medium text-ink"
              >
                <span>{topic}</span>
                <button
                  type="button"
                  onClick={() => removeTopic(topic)}
                  aria-label={`Remove ${topic}`}
                  className="rounded-full p-0.5 text-dim transition-colors hover:bg-panel hover:text-ink"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 pt-1">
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
                className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2.5 py-0.5 text-[11px] text-dim transition-colors hover:border-line-strong hover:text-ink"
              >
                <Plus className="h-2.5 w-2.5" aria-hidden />
                {topic}
              </button>
            ),
          )}
        </div>
      </section>

      {/* Active Tutoring System Prompt */}
      <section className="space-y-2 border-t border-line pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label htmlFor="tutoring-prompt" className="text-[12.5px] font-medium text-ink">
              Active tutoring system prompt
            </label>
            <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[10.5px] text-dim">
              {isCustomPrompt ? "Custom override" : "Auto-generated"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={copyPrompt}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              {copiedPrompt ? (
                <Check className="h-3 w-3 text-ok" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedPrompt ? "Copied" : "Copy"}</span>
            </button>
            {isCustomPrompt && (
              <button
                type="button"
                onClick={() =>
                  onLearnerProfileChange({ ...learnerProfile, customSystemPrompt: "" })
                }
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-brand transition-colors hover:bg-brand-soft"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
        <textarea
          id="tutoring-prompt"
          rows={5}
          value={effectivePrompt}
          onChange={(e) =>
            onLearnerProfileChange({
              ...learnerProfile,
              customSystemPrompt: e.target.value,
            })
          }
          className="w-full rounded-lg border border-line bg-canvas p-3 font-mono text-[11.5px] leading-relaxed text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
        />
      </section>

      {onReplayWalkthrough && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-canvas/60 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Route className="h-4 w-4 shrink-0 text-brand" aria-hidden />
            <div>
              <div className="text-[12.5px] font-medium text-ink">Guided walkthrough</div>
              <div className="text-[11px] text-dim">
                Replay the Mellon onboarding tour and re-calibrate your profile.
              </div>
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
  );
}
