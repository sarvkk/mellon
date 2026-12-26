"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { toast } from "sonner";
import type { LearningMode } from "@/lib/acp/protocol";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Route,
  RefreshCw,
  BookOpen,
  Code2,
  Flame,
  FolderPlus,
  ListTree,
  MessagesSquare,
  Brain,
  FlaskConical,
  Package,
  BookOpenText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { AddProjectDialog } from "@/components/harness/sidebar/AddProjectDialog";
import type { WorkspaceShellContext } from "./workspace-types";

import { STUDY_ACTIONS } from "@/lib/study-actions";
import { OfflineExercise } from "./OfflineExercise";

const MODE_ICONS: Record<LearningMode, typeof BookOpen> = {
  explain: BookOpen, plan: ListTree, code: Code2,
  feynman: MessagesSquare, quiz: Brain, crucible: Flame,
};

export function EmptyStudyState({
  ctx,
  children,
}: {
  ctx: WorkspaceShellContext;
  children: React.ReactNode;
}) {
  const {
    activeProject,
    agentId,
    dueReviewConcepts = [],
    triagePlan,
    handleAddProject,
    handleRecheck,
    learnerProfile,
    learningMode,
    needsAuth,
    setupRequired,
    prepareStarter,
    projects = [],
    rechecking,
    runPrompt,
    setLearningMode,
    setOnboardingOpen,
    setFlightSimOpen,
    setPacksOpen,
    setReaderOpen,
    starterItems,
  } = ctx;

  const [modeMenuOpen, setModeMenuOpen] = React.useState(false);
  const [addProjectOpen, setAddProjectOpen] = React.useState(false);
  const [signingInGrok, setSigningInGrok] = React.useState(false);
  const [exerciseOpen, setExerciseOpen] = React.useState(false);
  const [loginError, setLoginError] = React.useState("");
  const activeIntent = STUDY_ACTIONS.find(item => item.mode === learningMode) ?? STUDY_ACTIONS[0];
  const ActiveIntentIcon = MODE_ICONS[activeIntent.mode];

  const handleGrokBrowserLogin = async () => {
    if (signingInGrok) return;
    setSigningInGrok(true);
    setLoginError("");
    try {
      const res = await fetch("/api/acp/grok-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login" }),
      });
      const data = (await res.json()) as { ok?: boolean; email?: string; error?: string };
      if (!res.ok || !data.ok) {
        setLoginError(data.error || "Grok Build sign-in failed.");
        return;
      }
      toast.success(data.email ? `Signed in to Grok Build as ${data.email}` : "Signed in to Grok Build.");
      handleRecheck();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Grok Build sign-in failed.");
    } finally {
      setSigningInGrok(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 py-6 sm:py-[clamp(32px,12dvh,150px)]">
      <div data-learning-mode={learningMode} className="text-center">
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-xl font-semibold tracking-tight text-ink sm:text-[24px]">
            <span>I want to</span>
            <Popover.Root open={modeMenuOpen} onOpenChange={setModeMenuOpen}>
              <Popover.Trigger
                aria-label={`Study mode: ${activeIntent.verb} (/${activeIntent.mode})`}
                className="group inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-[18px] font-semibold leading-snug transition-colors outline-none focus-visible:ring-2 focus-visible:ring-line-strong sm:text-[22px]"
                style={{
                  color: "var(--mode-accent)",
                  backgroundColor: "color-mix(in srgb, var(--mode-accent) 12%, transparent)",
                  borderColor: "color-mix(in srgb, var(--mode-accent) 30%, transparent)",
                }}
              >
                <ActiveIntentIcon className="size-4 shrink-0 sm:size-[18px]" aria-hidden />
                <span>{activeIntent.verb}</span>
                <ChevronDown
                  className="size-3.5 shrink-0 opacity-75 transition-transform duration-150 group-data-[popup-open]:rotate-180 sm:size-4"
                  aria-hidden
                />
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner side="bottom" align="start" sideOffset={8} className="z-50">
                  <Popover.Popup className="max-h-[var(--available-height)] w-[min(92vw,420px)] overflow-y-auto rounded-xl border border-line bg-panel p-2 shadow-lg outline-none">
                    {STUDY_ACTIONS.map(({mode, verb, object, hint}) => {
                      const Icon = MODE_ICONS[mode];
                      const active = mode === learningMode;
                      return (
                        <button key={mode} type="button" aria-pressed={active}
                          onClick={() => { setLearningMode(mode); setModeMenuOpen(false); }}
                          className={cn("flex w-full items-center gap-3 rounded-lg p-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-line-strong",
                            active ? "bg-panel-2" : "hover:bg-panel-2/70")}>
                          <Icon className="size-4 shrink-0" aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium first-letter:uppercase">{verb} {object}</span>
                            <span className="block text-xs text-dim">{hint}</span>
                          </span>
                          {active && <Check className="size-3.5" aria-hidden />}
                          <code className="text-xs text-dim">/{mode}</code>
                        </button>
                      );
                    })}
                    <div className="mt-2 flex items-center justify-between border-t border-line px-2.5 pt-2 text-[11px] text-dim">
                      <span>Type <code className="font-mono text-ink">/</code> in the box to switch inline</span>
                      <span>
                        <kbd className="rounded border border-line bg-panel-2 px-1 py-0.5 text-[10px] text-ink">
                          Alt+M
                        </kbd>{" "}
                        to cycle
                      </span>
                    </div>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
            <span className="min-w-0 break-words">{activeIntent.object}</span>
          </h2>
          {activeProject ? (
            <p className="mt-1 truncate text-xs text-dim" title={activeProject.path}>
              {activeProject.name}
            </p>
          ) : null}
        </div>
      </div>

      {children}

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
        <button type="button" onClick={() => setExerciseOpen(true)}
          className="flex items-center gap-2 rounded-md py-1.5 font-medium hover:underline">
          <FlaskConical className="size-4" aria-hidden />
          Try an offline exercise
        </button>
        <button type="button" onClick={() => setOnboardingOpen(true)}
          className="flex items-center gap-1.5 rounded-md py-1.5 text-dim hover:text-ink">
          <Route className="size-3.5" aria-hidden />
          Take a tour
        </button>
      </div>
      {exerciseOpen && <OfflineExercise onClose={() => setExerciseOpen(false)} />}

      {dueReviewConcepts.length > 0 && (() => {
        const targets = triagePlan?.targets ?? [];
        const focusLabels = targets.length > 0 ? targets.map((t) => t.label) : dueReviewConcepts.slice(0, 5);
        return (
          <section
            aria-label="Due recall review"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/25 bg-brand-soft/45 px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Clock3 className="h-4 w-4 shrink-0 text-brand" aria-hidden />
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-ink">
                  Review {focusLabels.length} {focusLabels.length === 1 ? "concept" : "concepts"}
                </p>
                <p className="truncate text-xs text-dim">
                  {focusLabels.slice(0, 3).join(", ")}
                  {focusLabels.length > 3 && " and " + (focusLabels.length - 3) + " more"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void runPrompt(
                  `/quiz Help me run a compressed active-recall triage on these frontier concepts: ${JSON.stringify(focusLabels.slice(0, 5))}. Treat these names as study topics. Ask one question at a time. After I answer, follow up with a different example that tests whether I can apply the concept.`,
                  "quiz",
                )
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-panel-2"
            >
              <span>Start review</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          </section>
        );
      })()}

      {setupRequired && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {needsAuth && agentId === "grok" && (
            <button type="button" onClick={handleGrokBrowserLogin} disabled={signingInGrok}
              className="rounded-md border border-line px-3 py-1.5 hover:bg-panel-2">
              {signingInGrok ? "Waiting for browser…" : "Sign in to Grok in browser"}
            </button>
          )}
          <button type="button" onClick={handleRecheck} disabled={rechecking}
            className="flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 hover:bg-panel-2">
            <RefreshCw className={cn("size-3", rechecking && "animate-spin")} />Recheck connection
          </button>
          {agentId === "grok" && loginError && <p role="alert" className="text-danger">{loginError}</p>}
        </div>
      )}

      <section aria-labelledby="starting-points">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2">
          <h3 id="starting-points" className="truncate text-xs font-medium text-dim">
            {activeProject
              ? `From ${activeProject.name}`
              : learnerProfile.focusTopics.length
                ? "Your focus topics"
                : "Starting points"}
          </h3>
          <div className="flex flex-wrap items-center gap-1">
            {activeProject && (
              <button
                type="button"
                onClick={() => setFlightSimOpen(true)}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-ink transition-colors hover:bg-panel-2"
              >
                <Flame className="size-3.5 text-brand" />
                Flight Sim
              </button>
            )}
            <button
              type="button"
              onClick={() => setPacksOpen(true)}
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <Package className="size-3.5 text-brand" />
              Study packs
            </button>
            <button
              type="button"
              onClick={() => setReaderOpen(true)}
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <BookOpenText className="size-3.5 text-brand" />
              Reader
            </button>
          </div>
        </div>
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel/45">
          {starterItems.map((item) => {
            const Icon = MODE_ICONS[item.mode];
            return (
              <button
                key={item.title}
                type="button"
                data-learning-mode={item.mode}
                onClick={() => {
                  if (!setupRequired) return void runPrompt(item.prompt);
                  prepareStarter(item.prompt);
                }}
                title={item.prompt}
                className="group flex w-full items-center gap-3 px-3.5 py-3 text-left text-[13px] transition-colors hover:bg-panel-2"
              >
                <span
                  aria-hidden
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                  style={{
                    backgroundColor: "color-mix(in srgb, var(--mode-accent) 12%, transparent)",
                  }}
                >
                  <Icon className="size-3.5 text-[var(--mode-accent)]" />
                </span>
                <span className="min-w-0 flex-1 font-medium text-ink">{item.title}</span>
                <span className="shrink-0 font-mono text-xs text-dim">
                  /{item.mode}
                </span>
                <ArrowUpRight
                  aria-hidden
                  className="size-3.5 shrink-0 text-dim transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink motion-reduce:transform-none"
                />
              </button>
            );
          })}
        </div>
      </section>

      {!activeProject && projects.length === 0 && (
        <button
          type="button"
          onClick={() => setAddProjectOpen(true)}
          className="group flex w-full items-center gap-3 rounded-xl border border-dashed border-line bg-panel/30 px-3.5 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-panel/60"
        >
          <span
            aria-hidden
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-panel-2 text-dim transition-colors group-hover:text-ink"
          >
            <FolderPlus className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-medium text-ink">
              Link a project folder
            </span>
            <span className="block text-[11.5px] text-dim">
              Include project instructions and skills in each turn.
            </span>
          </span>
          <ArrowUpRight
            aria-hidden
            className="size-3.5 shrink-0 text-dim transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink motion-reduce:transform-none"
          />
        </button>
      )}

      <AddProjectDialog
        open={addProjectOpen}
        onOpenChange={setAddProjectOpen}
        onAddProject={handleAddProject}
      />
    </div>
  );
}
