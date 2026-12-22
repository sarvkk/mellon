"use client";

import * as React from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  Network,
  Sparkles,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  ACP_AGENTS,
  type AcpAgentId,
  type AcpBinaryStatus,
  type LearningMode,
} from "@/lib/acp/protocol";
import {
  FOCUS_TOPIC_PRESETS,
  compileLearnerSystemPrompt,
  type FrictionLevel,
  type LearnerLevel,
  type LearnerProfile,
  type ResponseStyle,
} from "@/lib/learner-profile";

interface OnboardingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profile: LearnerProfile;
  agentId: AcpAgentId;
  agentStatuses: AcpBinaryStatus[];
  onComplete: (nextProfile: LearnerProfile) => void;
  onOpenRuntimeSettings?: () => void;
}

const LEVEL_OPTIONS: Array<{ id: LearnerLevel; label: string; hint: string }> = [
  { id: "beginner", label: "Beginner", hint: "Define jargon first, build intuition step by step" },
  { id: "practitioner", label: "Practitioner", hint: "Working code fluency, invariants, and tradeoffs" },
  { id: "research", label: "Deep / Research", hint: "Specs, papers, edge cases, and formal models" },
];

const FRICTION_OPTIONS: Array<{ id: FrictionLevel; label: string; hint: string }> = [
  { id: "gentle", label: "Gentle", hint: "One quick check-in, then hints right away" },
  { id: "balanced", label: "Balanced", hint: "1–2 predictions before revealing the answer" },
  { id: "strict", label: "Strict", hint: "Always ask me to attempt or predict first" },
];

const MODE_OPTIONS: Array<{ id: LearningMode; label: string; hint: string }> = [
  { id: "explain", label: "/explain", hint: "Socratic mental model" },
  { id: "plan", label: "/plan", hint: "Milestone study roadmap" },
  { id: "feynman", label: "/feynman", hint: "Plain-language teach-back" },
  { id: "quiz", label: "/quiz", hint: "Active recall & transfer" },
  { id: "code", label: "/code", hint: "Minimal runnable snippets" },
];

const STYLE_OPTIONS: Array<{ id: ResponseStyle; label: string; hint: string }> = [
  { id: "concise", label: "Concise", hint: "Tight, direct turns without filler" },
  { id: "thorough", label: "Thorough", hint: "Worked examples and edge cases" },
];

export function OnboardingModal({
  open,
  onOpenChange,
  profile,
  agentId,
  agentStatuses,
  onComplete,
  onOpenRuntimeSettings,
}: OnboardingModalProps) {
  const [step, setStep] = React.useState(0);
  const [draft, setDraft] = React.useState<LearnerProfile>(profile);
  const [customTopic, setCustomTopic] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setStep(0);
      setDraft(profile);
      setCustomTopic("");
    }
  }, [open, profile]);

  const installedCount = agentStatuses.filter((a) => a.installed).length;
  const activeInstalled = agentStatuses.some((a) => a.id === agentId && a.installed);
  const compiledPreview = React.useMemo(() => compileLearnerSystemPrompt(draft), [draft]);

  const toggleTopic = (topic: string) => {
    setDraft((prev) => {
      const exists = prev.focusTopics.includes(topic);
      return {
        ...prev,
        focusTopics: exists
          ? prev.focusTopics.filter((t) => t !== topic)
          : [...prev.focusTopics, topic].slice(0, 8),
      };
    });
  };

  const addCustomTopic = () => {
    const cleaned = customTopic.trim();
    if (!cleaned) return;
    if (!draft.focusTopics.includes(cleaned)) {
      setDraft((prev) => ({
        ...prev,
        focusTopics: [...prev.focusTopics, cleaned].slice(0, 8),
      }));
    }
    setCustomTopic("");
  };

  const finish = () => {
    onComplete({
      ...draft,
      onboardingCompleted: true,
      updatedAt: new Date().toISOString(),
    });
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !profile.onboardingCompleted) {
          onComplete({
            ...draft,
            onboardingCompleted: true,
            updatedAt: new Date().toISOString(),
          });
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        showCloseButton
        className="max-w-[660px] gap-0 rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[660px]"
      >
        <DialogHeader className="border-b border-line px-5 py-4">
          <div className="flex items-center justify-between pr-7">
            <DialogTitle className="text-[15px] font-semibold">
              {step === 0
                ? "Welcome to Mellon"
                : step === 1
                  ? "What are you here to learn?"
                  : step === 2
                    ? "How should Mellon tutor you?"
                    : "Your personalized tutoring prompt"}
            </DialogTitle>
            <span className="font-mono text-[10.5px] text-dim">{step + 1} / 4</span>
          </div>
          <DialogDescription className="text-[12.5px] text-dim">
            {step === 0
              ? "A 30-second tour of how Mellon turns AI sessions into lasting understanding."
              : step === 1
                ? "Set your priorities and background — you can edit these anytime in Settings."
                : step === 2
                  ? "Dial in productive friction and your preferred starting mode."
                  : "Review or tweak the system prompt injected into every study track."}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-[340px] px-5 py-5">
          {step === 0 && (
            <div className="space-y-4">
              <div className="grid gap-2.5 sm:grid-cols-3">
                <div className="rounded-lg border border-line bg-canvas/70 p-3.5">
                  <Sparkles className="h-4 w-4 text-brand" />
                  <h3 className="mt-2 text-[13px] font-medium text-ink">Productive friction</h3>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-dim">
                    Instead of dumping full answers, Mellon asks you to predict, explain, or test an
                    invariant first so ideas actually stick.
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-canvas/70 p-3.5">
                  <Compass className="h-4 w-4 text-brand" />
                  <h3 className="mt-2 text-[13px] font-medium text-ink">5 study modes</h3>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-dim">
                    Use <code className="font-mono text-ink">/explain</code>,{" "}
                    <code className="font-mono text-ink">/plan</code>,{" "}
                    <code className="font-mono text-ink">/feynman</code>,{" "}
                    <code className="font-mono text-ink">/quiz</code>, or{" "}
                    <code className="font-mono text-ink">/code</code> to shape every turn.
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-canvas/70 p-3.5">
                  <Network className="h-4 w-4 text-brand" />
                  <h3 className="mt-2 text-[13px] font-medium text-ink">Knowledge Graph</h3>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-dim">
                    Concepts you explore, practice, and prove in quizzes build a 2D/3D graph per
                    track and across everything you&apos;ve studied.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-line bg-panel-2/50 px-3.5 py-3 text-[12px] text-dim">
                <span className="font-medium text-ink">Learning first, plumbing later:</span>{" "}
                New tracks open straight into your topic — runtime, model, and effort controls stay
                tucked away until you&apos;re inside a conversation (or in Settings).
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-[11.5px] font-medium text-dim">
                    Your name (optional)
                  </label>
                  <Input
                    value={draft.name}
                    onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Alex"
                    className="h-8 border-line bg-canvas text-xs text-ink"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11.5px] font-medium text-dim">
                    Preferred analogy domain
                  </label>
                  <Input
                    value={draft.analogyDomain}
                    onChange={(e) => setDraft((p) => ({ ...p, analogyDomain: e.target.value }))}
                    placeholder="e.g. distributed systems, physics, TypeScript"
                    className="h-8 border-line bg-canvas text-xs text-ink"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11.5px] font-medium text-dim">
                  Current depth / background
                </label>
                <div className="grid gap-2 sm:grid-cols-3">
                  {LEVEL_OPTIONS.map((opt) => {
                    const active = draft.level === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, level: opt.id }))}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-left transition-colors",
                          active
                            ? "border-brand bg-brand-soft"
                            : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
                        )}
                      >
                        <div className="text-[12.5px] font-medium text-ink">{opt.label}</div>
                        <div className="mt-0.5 text-[11px] text-dim">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11.5px] font-medium text-dim">
                  Topics you want to prioritize
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {FOCUS_TOPIC_PRESETS.map((topic) => {
                    const active = draft.focusTopics.includes(topic);
                    return (
                      <button
                        key={topic}
                        type="button"
                        onClick={() => toggleTopic(topic)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors",
                          active
                            ? "border-brand bg-brand-soft font-medium text-ink"
                            : "border-line bg-canvas text-dim hover:border-line-strong hover:text-ink",
                        )}
                      >
                        {active && <Check className="h-3 w-3 text-brand" />}
                        {topic}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2 flex gap-2">
                  <Input
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCustomTopic();
                      }
                    }}
                    placeholder="Add a custom focus topic (e.g. Rust async, Linear Algebra)…"
                    className="h-8 border-line bg-canvas text-xs text-ink"
                  />
                  <Button type="button" size="sm" variant="outline" onClick={addCustomTopic}>
                    Add
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11.5px] font-medium text-dim">
                  Productive friction level
                </label>
                <div className="grid gap-2 sm:grid-cols-3">
                  {FRICTION_OPTIONS.map((opt) => {
                    const active = draft.frictionLevel === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, frictionLevel: opt.id }))}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-left transition-colors",
                          active
                            ? "border-brand bg-brand-soft"
                            : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
                        )}
                      >
                        <div className="text-[12.5px] font-medium text-ink">{opt.label}</div>
                        <div className="mt-0.5 text-[11px] text-dim">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11.5px] font-medium text-dim">Default learning mode</label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {MODE_OPTIONS.map((opt) => {
                    const active = draft.defaultMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, defaultMode: opt.id }))}
                        className={cn(
                          "rounded-lg border px-2.5 py-2 text-left transition-colors",
                          active
                            ? "border-brand bg-brand-soft"
                            : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
                        )}
                      >
                        <div className="font-mono text-[12px] font-medium text-brand">{opt.label}</div>
                        <div className="mt-0.5 text-[10.5px] text-dim">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11.5px] font-medium text-dim">Response style</label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {STYLE_OPTIONS.map((opt) => {
                    const active = draft.responseStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, responseStyle: opt.id }))}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-left transition-colors",
                          active
                            ? "border-brand bg-brand-soft"
                            : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
                        )}
                      >
                        <div className="text-[12.5px] font-medium text-ink">{opt.label}</div>
                        <div className="mt-0.5 text-[11px] text-dim">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11.5px] font-medium text-dim">
                  Personal system prompt (editable anytime in Settings → Learner Profile)
                </label>
                {draft.customSystemPrompt && (
                  <button
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, customSystemPrompt: "" }))}
                    className="text-[11px] text-brand hover:underline"
                  >
                    Reset to generated
                  </button>
                )}
              </div>
              <Textarea
                rows={7}
                value={draft.customSystemPrompt?.trim() ? draft.customSystemPrompt : compiledPreview}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, customSystemPrompt: e.target.value }))
                }
                className="border-line bg-canvas font-mono text-[12px] leading-relaxed text-ink"
              />

              <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-canvas/70 px-3 py-2.5 text-[11.5px]">
                <div className="flex items-center gap-2 text-dim">
                  <BookOpen className="h-3.5 w-3.5 text-brand" />
                  {activeInstalled || installedCount > 0 ? (
                    <span>
                      Auto-ready with{" "}
                      <span className="font-medium text-ink">
                        {ACP_AGENTS[agentId].shortLabel}
                      </span>{" "}
                      ({installedCount} runtime{installedCount === 1 ? "" : "s"} detected)
                    </span>
                  ) : (
                    <span>No local ACP CLI detected yet — you can connect Ollama or an API key in Settings.</span>
                  )}
                </div>
                {onOpenRuntimeSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      finish();
                      onOpenRuntimeSettings();
                    }}
                    className="shrink-0 text-brand hover:underline"
                  >
                    Configure
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex-row items-center justify-between border-t border-line bg-panel-2/40 px-5 py-3 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => (step === 0 ? finish() : setStep((s) => s - 1))}
            className="text-xs text-dim hover:text-ink"
          >
            {step === 0 ? (
              "Skip tour"
            ) : (
              <>
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </>
            )}
          </Button>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <Button type="button" size="sm" variant="accent" onClick={() => setStep((s) => s + 1)}>
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button type="button" size="sm" variant="accent" onClick={finish}>
                Start learning
                <Check className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
