"use client";

import * as React from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ApprovalQuestion } from "@/lib/acp/protocol";

export function ApprovalCard({
  questions,
  onComplete,
}: {
  questions: ApprovalQuestion[];
  onComplete: (answers: Record<string, string>) => void;
}) {
  const [stepIdx, setStepIdx] = React.useState(0);
  const [answers, setAnswers] = React.useState<Record<string, string>>({});
  const [submitted, setSubmitted] = React.useState(false);

  const current = questions[stepIdx];
  if (!current || submitted) return null;

  const selected = answers[current.id];

  const handleNext = () => {
    if (stepIdx < questions.length - 1) {
      setStepIdx((i) => i + 1);
    } else {
      setSubmitted(true);
      onComplete(answers);
    }
  };

  return (
    <section className="rounded-lg border border-line bg-panel">
      <div className="flex items-baseline justify-between gap-3 px-4 pt-3.5">
        <h2 className="text-xs font-medium text-dim">Study setup</h2>
        <span className="font-mono text-[11px] text-dim">
          {stepIdx + 1} / {questions.length}
        </span>
      </div>

      <div className="px-4 pt-2 pb-3.5">
        <p className="text-[14px] font-medium text-ink">{current.prompt}</p>

        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {current.options.map((opt) => {
            const active = selected === opt.label;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAnswers((prev) => ({ ...prev, [current.id]: opt.label }))}
                className={cn(
                  "rounded-md border px-3 py-2 text-left transition-colors",
                  active
                    ? "border-brand bg-brand-soft"
                    : "border-line bg-transparent hover:border-line-strong hover:bg-panel-2",
                )}
              >
                <div className={cn("text-[13px] font-medium", active ? "text-ink" : "text-ink")}>
                  {opt.label}
                </div>
                {opt.hint && <div className="mt-0.5 text-[11px] text-dim">{opt.hint}</div>}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-end gap-1.5">
          <Button size="sm" variant="ghost" onClick={handleNext} className="text-xs text-dim hover:text-ink">
            Skip
          </Button>
          <Button
            size="sm"
            variant="accent"
            onClick={handleNext}
            disabled={!selected}
            className="h-7 rounded-md text-xs"
          >
            {stepIdx === questions.length - 1 ? "Apply" : "Continue"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </section>
  );
}
