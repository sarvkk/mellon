"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { ArrowUpLeft, Clock3, FlaskConical, RefreshCw, Route } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WorkspaceShellContext } from "./workspace-types";
import { Continuation } from "./Continuation";

const OfflineExercise = dynamic(() => import("./OfflineExercise").then(m => m.OfflineExercise), { ssr: false });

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
    handleRecheck,
    needsAuth,
    setupRequired,
    prepareStarter,
    rechecking,
    setOnboardingOpen,
    starterItems,
  } = ctx;

  const [exerciseOpen, setExerciseOpen] = React.useState(false);
  const [signingInGrok, setSigningInGrok] = React.useState(false);
  const [loginError, setLoginError] = React.useState("");
  const hasReturn = Boolean(ctx.continuation || dueReviewConcepts.length);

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
    <div className="mx-auto flex min-h-full w-full max-w-[680px] flex-col justify-center gap-5 py-8 sm:pb-[12dvh]">
      <header className="text-center">
        <h2 className="text-balance text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">
          What do you want to learn?
        </h2>
        {activeProject && (
          <p className="mt-2 truncate text-xs text-dim" title={activeProject.path}>{activeProject.name}</p>
        )}
      </header>
      {children}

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

      {hasReturn ? (
        <div className="divide-y divide-line">
          <Continuation ctx={ctx} compact />
          {dueReviewConcepts.length > 0 && (
            <section aria-label="Due recall review" className="flex flex-wrap items-center justify-between gap-2 px-2 py-2 text-xs text-dim">
              <span className="inline-flex items-center gap-2">
                <Clock3 className="size-4" aria-hidden />
                {dueReviewConcepts.length} due, {triagePlan.targets.length} {triagePlan.targets.length === 1 ? "question" : "questions"}
              </span>
              <button type="button" onClick={() => ctx.setMicroDrillOpen(true)}
                className="rounded-md px-2 py-1.5 font-medium text-ink hover:bg-panel-2">
                {triagePlan.paused ? "Resume review" : "Start review"}
              </button>
            </section>
          )}
        </div>
      ) : (
        <section aria-label="Example prompts" className="mx-auto flex w-fit max-w-full flex-col gap-0.5">
          {starterItems.map(item => (
            <button key={item.title} type="button" onClick={() => prepareStarter(item)}
              className="group flex items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] text-dim transition-colors hover:bg-panel-2 hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-line-strong">
              <ArrowUpLeft className="size-3.5 shrink-0 text-dim group-hover:text-brand" aria-hidden />
              {item.title}
            </button>
          ))}
        </section>
      )}

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-dim">
        <button type="button" onClick={() => setExerciseOpen(true)} className="inline-flex items-center gap-1.5 rounded-md px-1 py-2 hover:text-ink">
          <FlaskConical className="size-3.5" aria-hidden />Try an offline exercise
        </button>
        <button type="button" onClick={() => setOnboardingOpen(true)} className="inline-flex items-center gap-1.5 rounded-md px-1 py-2 hover:text-ink">
          <Route className="size-3.5" aria-hidden />Take a tour
        </button>
      </div>
      {exerciseOpen && <OfflineExercise onClose={() => setExerciseOpen(false)} />}
    </div>
  );
}
