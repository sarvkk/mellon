"use client";

import * as React from "react";
import { ChevronDown, Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ThinkingStep } from "@/lib/acp/protocol";

export function ThinkingTrace({
  steps,
  elapsedSeconds,
  isStreaming,
}: {
  steps: ThinkingStep[];
  elapsedSeconds: number;
  isStreaming: boolean;
}) {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    setOpen(isStreaming);
  }, [isStreaming]);

  if (!steps.length) return null;

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 text-xs text-dim transition-colors hover:text-ink"
      >
        <ChevronDown
          className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")}
        />
        <span>
          {isStreaming ? "Thinking" : `Thought for ${elapsedSeconds.toFixed(1)}s`}
        </span>
        <span className="font-mono text-[11px] text-dim">
          {steps.length} {steps.length === 1 ? "step" : "steps"}
        </span>
      </button>

      {open && (
        <ul className="mt-2 ml-1.5 space-y-2 border-l border-line pl-3">
          {steps.map((step) => (
            <li key={step.id} className="flex items-start gap-2 text-[13px] leading-relaxed">
              {step.status === "done" ? (
                <Check className="mt-1 h-3 w-3 shrink-0 text-ok" />
              ) : (
                <Loader2 className="mt-1 h-3 w-3 shrink-0 animate-spin text-brand" />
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
}
