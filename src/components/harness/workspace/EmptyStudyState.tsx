"use client";

import * as React from "react";
import { ACP_AGENTS } from "@/lib/acp/protocol";
import {
  ArrowUpRight,
  Copy,
  RefreshCw,
  BookOpen,
  Code2,
  ListTree,
  MessagesSquare,
  Brain,
  SlidersHorizontal,
} from "lucide-react";
import type { WorkspaceShellContext } from "./workspace-types";

const modeIcons = { plan: ListTree, code: Code2, quiz: Brain, feynman: MessagesSquare, explain: BookOpen };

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
    handleAgentChange,
    handleRecheck,
    installedRuntimes,
    learnerProfile,
    needsAuth,
    needsInstall,
    rechecking,
    runPrompt,
    setOnboardingOpen,
    starterItems,
  } = ctx;

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 py-6 sm:py-[clamp(32px,12dvh,150px)]">
      <div className="flex items-center gap-3">
        <img src="/brand/app-icon.png" alt="" className="size-9 shrink-0 rounded-[10px] sm:size-10" />
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight text-ink [overflow-wrap:anywhere] sm:text-[26px]">
            {activeProject ? `What should we study in ${activeProject.name}?` : "What should we learn today?"}
          </h2>
          {activeProject && (
            <p className="mt-1 truncate font-mono text-xs text-dim" title={activeProject.path}>
              {activeProject.path}
            </p>
          )}
        </div>
      </div>
      {children}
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
                  : "Run the login command once in your terminal, then click Recheck."}
              </p>
            </div>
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
          <button
            type="button"
            onClick={() => setOnboardingOpen(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-dim hover:bg-panel-2 hover:text-ink"
          >
            <SlidersHorizontal className="size-3.5" />
            {learnerProfile.onboardingCompleted ? "Learning profile" : "Take a tour"}
          </button>
        </div>
        <div className="divide-y divide-line border-y border-line">
          {starterItems.map((item) => {
            const Icon = modeIcons[item.mode];
            return (
              <button
                key={item.title}
                type="button"
                data-learning-mode={item.mode}
                onClick={() => runPrompt(item.prompt)}
                title={item.prompt}
                className="group flex w-full items-center gap-3 px-2 py-3 text-left text-[13px] transition-colors hover:bg-panel-2"
              >
                <Icon aria-hidden className="size-4 shrink-0 text-[var(--mode-accent)]" />
                <span className="min-w-0 flex-1 font-medium text-ink">{item.title}</span>
                <span className="font-mono text-xs text-dim">/{item.mode}</span>
                <ArrowUpRight aria-hidden className="size-3.5 text-dim group-hover:text-ink" />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
