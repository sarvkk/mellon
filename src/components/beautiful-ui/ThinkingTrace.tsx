"use client";

import * as React from "react";
import { Check, Loader2 } from "lucide-react";

import type { ThinkingStep } from "@/lib/acp/protocol";

export const ThinkingTrace = React.memo(function ThinkingTrace({
  steps,
  isStreaming,
}: {
  steps: ThinkingStep[];
  isStreaming: boolean;
}) {
  if (!steps.length) return null;
  return (
    <ul
      aria-label="Thinking steps, newest first"
      className="mt-2 ml-1.5 max-h-[40vh] space-y-3 overflow-y-auto border-l border-line pr-2 pl-3"
    >
      {steps.toReversed().map((step) => (
        <li
          key={step.id}
          className="flex items-start gap-2 text-[13px] leading-relaxed"
        >
          {!isStreaming || step.status === "done" ? (
            <Check className="mt-1 h-3 w-3 shrink-0 text-ok" />
          ) : (
            <Loader2 className="mt-1 h-3 w-3 shrink-0 animate-spin text-brand motion-reduce:animate-none" />
          )}
          <div className="min-w-0 flex-1">
            <span className="whitespace-pre-wrap [overflow-wrap:anywhere] text-dim">
              {step.label}
            </span>
            {step.detail && (
              <span className="ml-2 font-mono text-[11px] text-dim">
                {step.detail}
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
});
