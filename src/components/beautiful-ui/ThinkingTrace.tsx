"use client";

import * as React from "react";
import { ChevronDown, Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ThinkingStep } from "@/lib/acp/protocol";

export const ThinkingTrace = React.memo(function ThinkingTrace({
  steps,
  elapsedSeconds,
  isStreaming,
}: {
  steps: ThinkingStep[];
  elapsedSeconds: number;
  isStreaming: boolean;
}) {
  const [open, setOpen] = React.useState(false);

  if (!steps.length) return null;
  const latest = steps[steps.length - 1];

  return (
    <div>
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition-colors motion-reduce:transition-none",
            isStreaming
              ? "border-brand/25 bg-brand-soft/60 text-ink"
              : "border-line bg-panel-2/50 text-dim hover:text-ink",
          )}
        >
          {isStreaming && (
            <Loader2 className="h-3 w-3 animate-spin text-brand motion-reduce:animate-none" />
          )}
          <span>{isStreaming ? "Thinking" : `Thought for ${elapsedSeconds.toFixed(1)}s`}</span>
          <span className="font-mono text-[10.5px] tabular-nums">
            {steps.length} {steps.length === 1 ? "step" : "steps"}
          </span>
          <ChevronDown
            className={cn(
              "h-3 w-3 transition-transform motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </button>
        {isStreaming && !open && (
          <span className="min-w-0 flex-1 truncate text-[11px] text-dim">{latest?.label}</span>
        )}
      </div>

      {open && (
        <ul className="mt-2 ml-1.5 space-y-2 border-l border-line pl-3">
          {steps.map((step) => (
            <li key={step.id} className="flex items-start gap-2 text-[13px] leading-relaxed">
              {step.status === "done" ? (
                <Check className="mt-1 h-3 w-3 shrink-0 text-ok" />
              ) : (
                <Loader2 className="mt-1 h-3 w-3 shrink-0 animate-spin text-brand motion-reduce:animate-none" />
              )}
              <div className="min-w-0 flex-1">
                <span className="whitespace-pre-wrap break-words text-dim">{step.label}</span>
                {step.detail && (
                  <span className="ml-2 font-mono text-[11px] text-dim">{step.detail}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
