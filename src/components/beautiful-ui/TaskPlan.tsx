"use client";

import * as React from "react";
import { Check, Circle, Loader2, Pause, Plus } from "lucide-react";
import NumberFlow from "@number-flow/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { StudyPlanStep } from "@/lib/acp/protocol";

export function TaskPlan({
  title,
  initialSteps,
  onRunApprovedStep,
}: {
  title: string;
  initialSteps: StudyPlanStep[];
  onRunApprovedStep?: (stepTitle: string) => void;
}) {
  const [steps, setSteps] = React.useState<StudyPlanStep[]>(initialSteps);
  const [adding, setAdding] = React.useState(false);
  const [draftStep, setDraftStep] = React.useState("");

  React.useEffect(() => {
    setSteps(initialSteps);
  }, [initialSteps]);

  const completedCount = steps.filter((s) => s.status === "done").length;

  const approveStep = (step: StudyPlanStep) => {
    setSteps((prev) =>
      prev.map((s) => (s.id === step.id ? { ...s, status: "done", requiresApproval: false } : s)),
    );
    toast.success(`Approved: ${step.title}`);
    onRunApprovedStep?.(step.title);
  };

  const skipStep = (id: string) => {
    setSteps((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status: "todo", requiresApproval: false } : s)),
    );
  };

  const addCustomStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftStep.trim()) return;
    setSteps((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        title: draftStep.trim(),
        activeLabel: draftStep.trim(),
        status: "todo",
      },
    ]);
    setDraftStep("");
    setAdding(false);
  };

  return (
    <section className="overflow-hidden rounded-lg border border-line bg-panel">
      <header className="flex items-baseline justify-between gap-3 px-4 pt-3.5 pb-2.5">
        <h3 className="text-[13px] font-medium text-ink">{title}</h3>
        <span className="shrink-0 font-mono text-[11px] text-dim">
          <NumberFlow value={completedCount} /> / {steps.length}
        </span>
      </header>

      <ol className="divide-y divide-line border-t border-line">
        {steps.map((step) => (
          <li
            key={step.id}
            className={cn(
              "px-4 py-2.5",
              step.status === "waiting" && "bg-brand-soft/60",
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5 text-[13px]">
                {step.status === "done" && <Check className="h-3.5 w-3.5 shrink-0 text-ok" />}
                {step.status === "working" && (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand" />
                )}
                {step.status === "waiting" && <Pause className="h-3.5 w-3.5 shrink-0 text-brand" />}
                {step.status === "todo" && <Circle className="h-3.5 w-3.5 shrink-0 text-line-strong" />}
                <span
                  className={cn(
                    "truncate",
                    step.status === "done"
                      ? "text-dim line-through"
                      : step.status === "waiting"
                        ? "font-medium text-ink"
                        : "text-ink",
                  )}
                >
                  {step.title}
                </span>
              </div>
              {step.metric && (
                <span className="shrink-0 font-mono text-[11px] text-dim">{step.metric}</span>
              )}
            </div>

            {step.requiresApproval && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pl-6">
                <p className="text-[12px] text-dim">
                  {step.approvalPrompt || "Approve this learning checkpoint to continue?"}
                </p>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="accent"
                    onClick={() => approveStep(step)}
                    className="h-6 rounded-md px-2 text-[11px]"
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => skipStep(step.id)}
                    className="h-6 rounded-md px-2 text-[11px] text-dim hover:text-ink"
                  >
                    Skip
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>

      <div className="border-t border-line px-4 py-2">
        {adding ? (
          <form onSubmit={addCustomStep} className="flex items-center gap-2 py-0.5">
            <input
              value={draftStep}
              onChange={(e) => setDraftStep(e.target.value)}
              placeholder="Add a study step…"
              className="h-7 flex-1 rounded-md border border-line bg-canvas px-2 text-xs text-ink outline-none placeholder:text-dim focus:border-line-strong"
              autoFocus
            />
            <Button size="sm" type="submit" className="h-7 rounded-md px-2 text-xs">
              Add
            </Button>
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => setAdding(false)}
              className="h-7 rounded-md px-2 text-xs text-dim hover:text-ink"
            >
              Cancel
            </Button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1.5 text-xs text-dim transition-colors hover:text-ink"
          >
            <Plus className="h-3 w-3" />
            Add step
          </button>
        )}
      </div>
    </section>
  );
}
