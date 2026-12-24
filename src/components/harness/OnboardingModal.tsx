"use client";

import * as React from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Cpu,
  GitBranch,
  Plus,
  RotateCcw,
  Target,
  Terminal,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

const STEPS = [
  {
    id: 0,
    nav: "Overview",
    title: "Welcome to Mellon",
    description: "How Mellon turns AI sessions into lasting understanding.",
  },
  {
    id: 1,
    nav: "Profile",
    title: "Learning profile",
    description: "Set your background, analogy domain, and focus topics.",
  },
  {
    id: 2,
    nav: "Tutoring",
    title: "Tutoring style",
    description: "Dial in productive friction, default slash mode, and response depth.",
  },
  {
    id: 3,
    nav: "Prompt",
    title: "System prompt",
    description: "Review or customize the tutoring prompt injected into every study track.",
  },
] as const;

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
  { id: "crucible", label: "/crucible", hint: "Adversarial reinvention" },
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
  // Returning learners land directly on Profile instead of re-reading the tour.
  const [step, setStep] = React.useState<number>(() => (profile.onboardingCompleted ? 1 : 0));
  const [draft, setDraft] = React.useState<LearnerProfile>(profile);
  const [customTopic, setCustomTopic] = React.useState("");
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);

  const installedCount = agentStatuses.filter((a) => a.installed).length;
  const activeInstalled = agentStatuses.some((a) => a.id === agentId && a.installed);
  const compiledPreview = React.useMemo(() => compileLearnerSystemPrompt(draft), [draft]);
  const isCustomPrompt = Boolean(draft.customSystemPrompt?.trim());
  const effectivePrompt = isCustomPrompt ? (draft.customSystemPrompt ?? "") : compiledPreview;
  const currentStep = STEPS[step] ?? STEPS[0];

  const toggleTopic = (topic: string) => {
    setDraft((prev) => {
      const exists = prev.focusTopics.includes(topic);
      return {
        ...prev,
        focusTopics: exists
          ? prev.focusTopics.filter((t) => t !== topic)
          : [...prev.focusTopics, topic].slice(0, 10),
      };
    });
  };

  const addCustomTopic = () => {
    const cleaned = customTopic.trim();
    if (!cleaned) return;
    if (!draft.focusTopics.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      setDraft((prev) => ({
        ...prev,
        focusTopics: [...prev.focusTopics, cleaned].slice(0, 10),
      }));
    }
    setCustomTopic("");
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
        className="flex max-h-[min(780px,90vh)] w-[calc(100vw-2rem)] max-w-[780px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[780px]"
      >
        {/* Header + Clickable Section Tabs */}
        <DialogHeader className="shrink-0 gap-3 border-b border-line bg-panel-2/35 px-6 pt-5 pb-3.5">
          <div className="pr-8">
            <DialogTitle className="text-[16px] font-semibold tracking-tight text-ink">
              {currentStep.title}
            </DialogTitle>
            <DialogDescription className="mt-1 text-[12.5px] text-dim">
              {currentStep.description}
            </DialogDescription>
          </div>

          <nav aria-label="Learning profile steps" className="flex flex-wrap items-center gap-1.5">
            {STEPS.map((s) => {
              const active = step === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(s.id)}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] transition-colors",
                    active
                      ? "border-brand/50 bg-brand-soft font-medium text-ink"
                      : "border-transparent bg-transparent text-dim hover:bg-panel-2 hover:text-ink",
                  )}
                >
                  <span className="font-mono text-[10.5px] text-dim">{s.id + 1}</span>
                  <span>{s.nav}</span>
                </button>
              );
            })}
          </nav>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="min-h-[360px] flex-1 overflow-y-auto px-6 py-5">
          {step === 0 && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-line bg-canvas/70 p-4">
                  <div className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-panel text-brand">
                    <Target className="h-3.5 w-3.5" />
                  </div>
                  <h3 className="mt-3 text-[13.5px] font-medium text-ink">Productive friction</h3>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-dim">
                    Instead of dumping full answers, Mellon asks you to predict, explain, or test an
                    invariant first so ideas actually stick.
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-canvas/70 p-4">
                  <div className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-panel text-brand">
                    <Terminal className="h-3.5 w-3.5" />
                  </div>
                  <h3 className="mt-3 text-[13.5px] font-medium text-ink">6 study modes</h3>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-dim">
                    Use <code className="font-mono text-ink">/explain</code>,{" "}
                    <code className="font-mono text-ink">/plan</code>,{" "}
                    <code className="font-mono text-ink">/feynman</code>,{" "}
                    <code className="font-mono text-ink">/quiz</code>,{" "}
                    <code className="font-mono text-ink">/code</code>, or{" "}
                    <code className="font-mono text-ink">/crucible</code> to shape every turn.
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-canvas/70 p-4">
                  <div className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-panel text-brand">
                    <GitBranch className="h-3.5 w-3.5" />
                  </div>
                  <h3 className="mt-3 text-[13.5px] font-medium text-ink">Knowledge Graph</h3>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-dim">
                    Concepts you explore, practice, and prove in quizzes build a 2D/3D graph per
                    track and across everything you&apos;ve studied.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-line bg-panel-2/45 px-4 py-3 text-[12.5px] leading-relaxed text-dim">
                <span className="font-medium text-ink">Learning first, plumbing later:</span>{" "}
                New tracks open straight into your topic — runtime, model, and effort controls stay
                tucked away until you&apos;re inside a conversation (or in Settings).
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium text-dim">
                    Your name (optional)
                  </label>
                  <Input
                    value={draft.name}
                    onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Alex"
                    className="h-9 border-line bg-canvas text-[13px] text-ink"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium text-dim">
                    Preferred analogy domain
                  </label>
                  <Input
                    value={draft.analogyDomain}
                    onChange={(e) => setDraft((p) => ({ ...p, analogyDomain: e.target.value }))}
                    placeholder="e.g. distributed systems, physics, TypeScript"
                    className="h-9 border-line bg-canvas text-[13px] text-ink"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[12px] font-medium text-dim">
                  Current depth / background
                </label>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {LEVEL_OPTIONS.map((opt) => {
                    const active = draft.level === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDraft((p) => ({ ...p, level: opt.id }))}
                        className={cn(
                          "rounded-lg border px-3.5 py-2.5 text-left transition-colors",
                          active
                            ? "border-brand bg-brand-soft"
                            : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
                        )}
                      >
                        <div className="text-[13px] font-medium text-ink">{opt.label}</div>
                        <div className="mt-0.5 text-[11.5px] leading-snug text-dim">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label className="text-[12px] font-medium text-dim">
                    Focus topics
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-dim">
                    {draft.focusTopics.length}/10
                  </span>
                </div>

                {draft.focusTopics.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {draft.focusTopics.map((topic) => (
                      <span
                        key={topic}
                        className="inline-flex items-center gap-1 rounded-full border border-brand/45 bg-brand-soft px-2.5 py-1 text-[12px] font-medium text-ink"
                      >
                        <span>{topic}</span>
                        <button
                          type="button"
                          onClick={() => toggleTopic(topic)}
                          aria-label={`Remove ${topic}`}
                          className="rounded-full p-0.5 text-dim transition-colors hover:bg-panel hover:text-ink"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <Input
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCustomTopic();
                      }
                    }}
                    placeholder="Add a custom focus topic (e.g. AI inference engines, Rust async)…"
                    className="h-9 border-line bg-canvas text-[12.5px] text-ink"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={addCustomTopic}
                    disabled={!customTopic.trim()}
                    className="h-9 px-3"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </Button>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {FOCUS_TOPIC_PRESETS.filter((t) => !draft.focusTopics.includes(t)).map((topic) => (
                    <button
                      key={topic}
                      type="button"
                      onClick={() => toggleTopic(topic)}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11.5px] text-dim transition-colors hover:border-line-strong hover:text-ink"
                    >
                      <Plus className="h-2.5 w-2.5" aria-hidden />
                      {topic}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="space-y-2">
                <label className="text-[12px] font-medium text-dim">
                  Productive friction level
                </label>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {FRICTION_OPTIONS.map((opt) => {
                    const active = draft.frictionLevel === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDraft((p) => ({ ...p, frictionLevel: opt.id }))}
                        className={cn(
                          "rounded-lg border px-3.5 py-2.5 text-left transition-colors",
                          active
                            ? "border-brand bg-brand-soft"
                            : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
                        )}
                      >
                        <div className="text-[13px] font-medium text-ink">{opt.label}</div>
                        <div className="mt-0.5 text-[11.5px] leading-snug text-dim">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[12px] font-medium text-dim">Default learning mode</label>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {MODE_OPTIONS.map((opt) => {
                    const active = draft.defaultMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDraft((p) => ({ ...p, defaultMode: opt.id }))}
                        className={cn(
                          "rounded-lg border px-3 py-2.5 text-left transition-colors",
                          active
                            ? "border-brand bg-brand-soft"
                            : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
                        )}
                      >
                        <div className="font-mono text-[12.5px] font-medium text-brand">
                          {opt.label}
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-dim">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[12px] font-medium text-dim">Response style</label>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {STYLE_OPTIONS.map((opt) => {
                    const active = draft.responseStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDraft((p) => ({ ...p, responseStyle: opt.id }))}
                        className={cn(
                          "rounded-lg border px-3.5 py-2.5 text-left transition-colors",
                          active
                            ? "border-brand bg-brand-soft"
                            : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
                        )}
                      >
                        <div className="text-[13px] font-medium text-ink">{opt.label}</div>
                        <div className="mt-0.5 text-[11.5px] text-dim">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="text-[12px] font-medium text-dim">
                    Personal tutoring system prompt
                  </label>
                  <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[10.5px] text-dim">
                    {isCustomPrompt ? "Custom override" : "Auto-generated"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={copyPrompt}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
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
                      onClick={() => setDraft((p) => ({ ...p, customSystemPrompt: "" }))}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] text-brand transition-colors hover:bg-brand-soft"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>

              <Textarea
                rows={8}
                value={effectivePrompt}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, customSystemPrompt: e.target.value }))
                }
                className="border-line bg-canvas font-mono text-[12px] leading-relaxed text-ink"
              />

              <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-canvas/70 px-3.5 py-2.5 text-[12px]">
                <div className="flex items-center gap-2 text-dim">
                  <Cpu className="h-3.5 w-3.5 shrink-0 text-brand" />
                  {activeInstalled || installedCount > 0 ? (
                    <span>
                      Ready with{" "}
                      <span className="font-medium text-ink">
                        {ACP_AGENTS[agentId].shortLabel}
                      </span>{" "}
                      ({installedCount} runtime{installedCount === 1 ? "" : "s"} detected)
                    </span>
                  ) : (
                    <span>
                      No local ACP CLI detected yet — connect Ollama or an API key in Settings.
                    </span>
                  )}
                </div>
                {onOpenRuntimeSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      finish();
                      onOpenRuntimeSettings();
                    }}
                    className="shrink-0 font-medium text-brand hover:underline"
                  >
                    Configure
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Flush Footer (no negative margin bleed) */}
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-line bg-panel-2/40 px-6 py-3.5">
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
            {profile.onboardingCompleted && step < 3 && (
              <Button type="button" size="sm" variant="outline" onClick={finish}>
                Save changes
              </Button>
            )}
            {step < 3 ? (
              <Button type="button" size="sm" variant="accent" onClick={() => setStep((s) => s + 1)}>
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button type="button" size="sm" variant="accent" onClick={finish}>
                {profile.onboardingCompleted ? "Save profile" : "Start learning"}
                <Check className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
