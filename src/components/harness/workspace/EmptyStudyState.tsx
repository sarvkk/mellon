"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { toast } from "sonner";
import { ACP_AGENTS, type LearningMode } from "@/lib/acp/protocol";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  RefreshCw,
  BookOpen,
  Code2,
  Flame,
  FolderPlus,
  ListTree,
  MessagesSquare,
  Brain,
  SlidersHorizontal,
  Package,
  BookOpenCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { AddProjectDialog } from "@/components/harness/sidebar/AddProjectDialog";
import type { WorkspaceShellContext } from "./workspace-types";

interface ModeIntentMeta {
  id: LearningMode;
  verb: string;
  object: string;
  hint: string;
  group: "intuition" | "pressure";
  icon: typeof BookOpen;
}

const MODE_INTENTS: ModeIntentMeta[] = [
  {
    id: "plan",
    verb: "Map out",
    object: "a study roadmap",
    hint: "Dependency-ordered milestones with active gates",
    group: "intuition",
    icon: ListTree,
  },
  {
    id: "explain",
    verb: "Understand",
    object: "from first principles",
    hint: "Socratic mental model, one question at a time",
    group: "intuition",
    icon: BookOpen,
  },
  {
    id: "code",
    verb: "Build",
    object: "a minimal runnable toy",
    hint: "Hands-on 5–20 line snippet or bug diagnosis",
    group: "intuition",
    icon: Code2,
  },
  {
    id: "feynman",
    verb: "Teach back",
    object: "in plain words",
    hint: "Expose jargon masking, causal gaps, and edge cases",
    group: "pressure",
    icon: MessagesSquare,
  },
  {
    id: "quiz",
    verb: "Drill",
    object: "active recall & transfer",
    hint: "Predict, spot flaws, and transfer to new domains",
    group: "pressure",
    icon: Brain,
  },
  {
    id: "crucible",
    verb: "Reinvent",
    object: "from day zero",
    hint: "Adversarial kill traces break v0 → vK before unmasking",
    group: "pressure",
    icon: Flame,
  },
];

const MODE_INTENT_BY_ID: Record<LearningMode, ModeIntentMeta> = {
  plan: MODE_INTENTS[0],
  explain: MODE_INTENTS[1],
  code: MODE_INTENTS[2],
  feynman: MODE_INTENTS[3],
  quiz: MODE_INTENTS[4],
  crucible: MODE_INTENTS[5],
};

const INTUITION_MODES = MODE_INTENTS.filter((m) => m.group === "intuition");
const PRESSURE_MODES = MODE_INTENTS.filter((m) => m.group === "pressure");

const modeIcons: Record<LearningMode, typeof BookOpen> = {
  plan: ListTree,
  code: Code2,
  quiz: Brain,
  feynman: MessagesSquare,
  explain: BookOpen,
  crucible: Flame,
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
    copyCommand,
    dueReviewConcepts = [],
    triagePlan,
    handleAddProject,
    handleAgentChange,
    handleRecheck,
    installedRuntimes,
    learnerProfile,
    learningMode,
    needsAuth,
    needsInstall,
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
  const activeIntent = MODE_INTENT_BY_ID[learningMode] ?? MODE_INTENT_BY_ID.explain;
  const ActiveIntentIcon = activeIntent.icon;

  const handleGrokBrowserLogin = async () => {
    if (signingInGrok) return;
    setSigningInGrok(true);
    try {
      const res = await fetch("/api/acp/grok-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login" }),
      });
      const data = (await res.json()) as { ok?: boolean; email?: string; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error || "Grok Build sign-in failed.");
        return;
      }
      toast.success(data.email ? `Signed in to Grok Build as ${data.email}` : "Signed in to Grok Build.");
      handleRecheck();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Grok Build sign-in failed.");
    } finally {
      setSigningInGrok(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 py-6 sm:py-[clamp(32px,12dvh,150px)]">
      <div data-learning-mode={learningMode} className="flex items-start gap-3">
        <img src="/brand/app-icon.png" alt="" className="mt-0.5 size-9 shrink-0 rounded-[10px] sm:size-10" />
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xl font-semibold tracking-tight text-ink sm:text-[26px]">
            <span>I want to</span>
            <Popover.Root open={modeMenuOpen} onOpenChange={setModeMenuOpen}>
              <Popover.Trigger
                aria-label={`Study mode: ${activeIntent.verb} (/${activeIntent.id})`}
                className="group inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-[18px] font-semibold leading-snug transition-colors outline-none focus-visible:ring-2 focus-visible:ring-line-strong sm:text-[23px]"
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
                  <Popover.Popup className="w-[min(92vw,540px)] rounded-xl border border-line bg-panel p-2 shadow-lg outline-none">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {[
                        { heading: "Build intuition", items: INTUITION_MODES },
                        { heading: "Test under pressure", items: PRESSURE_MODES },
                      ].map((group) => (
                        <div key={group.heading} className="space-y-0.5">
                          <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-wider text-dim">
                            {group.heading}
                          </div>
                          {group.items.map((item) => {
                            const Icon = item.icon;
                            const active = item.id === learningMode;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                data-learning-mode={item.id}
                                onClick={() => {
                                  setLearningMode(item.id);
                                  setModeMenuOpen(false);
                                }}
                                className={cn(
                                  "flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-line-strong",
                                  active ? "bg-panel-2" : "hover:bg-panel-2/70",
                                )}
                              >
                                <span
                                  aria-hidden
                                  className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md"
                                  style={{
                                    backgroundColor:
                                      "color-mix(in srgb, var(--mode-accent) 14%, transparent)",
                                  }}
                                >
                                  <Icon
                                    className="size-3.5"
                                    style={{ color: "var(--mode-accent)" }}
                                  />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="flex items-center gap-1.5">
                                    <span className="text-[12.5px] font-medium text-ink">
                                      {item.verb}
                                    </span>
                                    <span className="font-mono text-[10.5px] text-dim">
                                      /{item.id}
                                    </span>
                                  </span>
                                  <span className="mt-0.5 block text-[11px] leading-snug text-dim">
                                    {item.hint}
                                  </span>
                                </span>
                                {active && (
                                  <Check
                                    className="mt-1 size-3.5 shrink-0"
                                    style={{ color: "var(--mode-accent)" }}
                                    aria-hidden
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 flex items-center justify-between border-t border-line px-2.5 pt-2 text-[11px] text-dim">
                      <span>Type <code className="font-mono text-ink">/</code> in the box to switch inline</span>
                      <span>
                        <kbd className="rounded border border-line bg-panel-2 px-1 py-0.5 font-mono text-[10px] text-ink">
                          Alt+M
                        </kbd>{" "}
                        to cycle
                      </span>
                    </div>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
            <span>{activeProject ? `in ${activeProject.name}` : activeIntent.object}</span>
          </h2>
          {activeProject ? (
            <p className="mt-1 truncate font-mono text-xs text-dim" title={activeProject.path}>
              {activeProject.path}
            </p>
          ) : (
            <p className="mt-1 text-xs text-dim">
              {activeIntent.hint} · <span className="font-mono">/{activeIntent.id}</span>
            </p>
          )}
        </div>
      </div>

      {children}

      {dueReviewConcepts.length > 0 && (() => {
        const targets = triagePlan?.targets ?? [];
        const focusLabels = targets.length > 0 ? targets.map((t) => t.label) : dueReviewConcepts.slice(0, 5);
        const compressed = Boolean(triagePlan && triagePlan.eliminatedByFire > 0);
        return (
          <section
            aria-label="Due recall review"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/25 bg-brand-soft/45 px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Clock3 className="h-4 w-4 shrink-0 text-brand" aria-hidden />
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-ink">
                  {compressed
                    ? `${targets.length} frontier check${targets.length === 1 ? "" : "s"} refresh${targets.length === 1 ? "es" : ""} ${triagePlan!.compressedCount} due concepts`
                    : `${dueReviewConcepts.length} concept${dueReviewConcepts.length === 1 ? "" : "s"} due for active recall`}
                </p>
                <p className="truncate text-[11.5px] text-dim">
                  {focusLabels.slice(0, 3).join(" · ")}
                  {compressed
                    ? ` · ${triagePlan!.eliminatedByFire} prerequisite${triagePlan!.eliminatedByFire === 1 ? "" : "s"} covered via FIRe`
                    : focusLabels.length > 3
                      ? ` +${focusLabels.length - 3} more`
                      : ""}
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
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-[12px] font-medium text-brand-contrast transition-colors hover:bg-brand/90"
            >
              <span>{compressed ? "Start triage" : "Start review"}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          </section>
        );
      })()}

      {((needsInstall && installedRuntimes.length === 0) || needsAuth) && (
        <section className="rounded-lg border border-line bg-panel p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-[13px] font-semibold text-ink">
                {needsInstall
                  ? `${ACP_AGENTS[agentId].shortLabel} isn't installed yet`
                  : `${ACP_AGENTS[agentId].shortLabel} needs you to sign in`}
              </h3>
              <p className="text-[12.5px] text-dim">
                {needsInstall
                  ? "Install the CLI below, or switch to a runtime already detected on your machine."
                  : agentId === "grok"
                    ? "Sign in with your Grok Build / Cursor account in the browser, or set GROK_BUILD_API_KEY / CURSOR_API_KEY."
                    : "Run the login command once in your terminal, then click Recheck."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {needsAuth && agentId === "grok" && (
                <button
                  type="button"
                  onClick={handleGrokBrowserLogin}
                  disabled={signingInGrok}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-brand bg-brand px-2.5 py-1 text-[11px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  <span>{signingInGrok ? "Waiting for browser…" : "Sign in in browser"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRecheck}
                disabled={rechecking}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-canvas"
              >
                <RefreshCw className={`h-3 w-3 ${rechecking ? "animate-spin" : ""}`} />
                <span>Recheck</span>
              </button>
            </div>
          </div>

          <div className="mt-3 space-y-2 font-mono text-[11.5px]">
            {needsInstall && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-line bg-canvas px-3 py-2">
                <span className="truncate text-ink">{ACP_AGENTS[agentId].installHint}</span>
                <button
                  type="button"
                  onClick={() => copyCommand(ACP_AGENTS[agentId].installHint)}
                  className="shrink-0 text-dim transition-colors hover:text-ink"
                  aria-label="Copy install command"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 rounded-md border border-line bg-canvas px-3 py-2">
              <span className="truncate text-ink">{ACP_AGENTS[agentId].loginHint}</span>
              <button
                type="button"
                onClick={() => copyCommand(ACP_AGENTS[agentId].loginHint)}
                className="shrink-0 text-dim transition-colors hover:text-ink"
                aria-label="Copy login command"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {installedRuntimes.filter((r) => r.id !== agentId).length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 pt-1 text-[11.5px] text-dim">
              <span>Ready now:</span>
              {installedRuntimes
                .filter((r) => r.id !== agentId)
                .map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleAgentChange(r.id)}
                    className="rounded border border-line bg-panel-2 px-2 py-0.5 text-ink transition-colors hover:border-line-strong"
                  >
                    Use {ACP_AGENTS[r.id].shortLabel}
                  </button>
                ))}
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="starting-points">
        <div className="flex items-center justify-between gap-3 px-1 pb-2">
          <h3 id="starting-points" className="truncate text-xs font-medium text-dim">
            {activeProject
              ? `From ${activeProject.name}`
              : learnerProfile.focusTopics.length
                ? "Your focus topics"
                : "Starting points"}
          </h3>
          <div className="flex shrink-0 items-center gap-1">
            {setFlightSimOpen && activeProject && (
              <button
                type="button"
                onClick={() => setFlightSimOpen(true)}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-ink transition-colors hover:bg-panel-2"
              >
                <Flame className="size-3.5 text-brand" />
                Flight Sim
              </button>
            )}
            {setPacksOpen && (
              <button
                type="button"
                onClick={() => setPacksOpen(true)}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              >
                <Package className="size-3.5 text-brand" />
                Crucible packs
              </button>
            )}
            {setReaderOpen && (
              <button
                type="button"
                onClick={() => setReaderOpen(true)}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              >
                <BookOpenCheck className="size-3.5 text-brand" />
                Mnemonic reader
              </button>
            )}
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <SlidersHorizontal className="size-3.5" />
              {learnerProfile.onboardingCompleted ? "Learning profile" : "Take a tour"}
            </button>
          </div>
        </div>
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel/45">
          {starterItems.map((item) => {
            const Icon = modeIcons[item.mode];
            return (
              <button
                key={item.title}
                type="button"
                data-learning-mode={item.mode}
                onClick={() => runPrompt(item.prompt)}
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

      {!activeProject && projects.length === 0 && handleAddProject && (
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
              Studying a local codebase? Link a folder
            </span>
            <span className="block truncate text-[11.5px] text-dim">
              Auto-loads <code className="font-mono text-[11px] text-ink/80">AGENTS.md</code>,{" "}
              <code className="font-mono text-[11px] text-ink/80">CLAUDE.md</code>, and{" "}
              <code className="font-mono text-[11px] text-ink/80">.agents/skills</code> into every turn.
            </span>
          </span>
          <ArrowUpRight
            aria-hidden
            className="size-3.5 shrink-0 text-dim transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink motion-reduce:transform-none"
          />
        </button>
      )}

      {handleAddProject && (
        <AddProjectDialog
          open={addProjectOpen}
          onOpenChange={setAddProjectOpen}
          onAddProject={handleAddProject}
        />
      )}
    </div>
  );
}
