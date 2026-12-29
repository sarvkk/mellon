"use client";

import type { promotions } from "@/lib/learning-insights";

const stages = ["introduced", "practiced", "mastered"];

export function MasteryProgress({ changes }: { changes: ReturnType<typeof promotions> }) {
  return <div className="space-y-3">
    {changes.map(({id, label, from, to, review}) => {
      const fromIdx = stages.indexOf(from);
      const toIdx = stages.indexOf(to);
      return (
      <div key={id} className="space-y-1.5">
        <p className="font-medium [overflow-wrap:anywhere]">{label}</p>
        <p className="sr-only">{from} → {to}</p>
        <ol aria-hidden className="flex gap-2 text-xs">
          {stages.map((stage, i) => {
            const wasFilled = i <= fromIdx;
            const isFilled = i <= toIdx;
            const animClass =
              !wasFilled && isFilled
                ? "mastery-fill motion-reduce:animate-none"
                : wasFilled && !isFilled
                  ? "mastery-drain motion-reduce:animate-none"
                  : "";
            return (
              <li key={stage} className={stage === to ? "font-semibold text-brand" : "text-dim"}>
                <div className="mb-1 h-1 overflow-hidden rounded-full bg-panel-2">
                  <div className={`h-full origin-left bg-brand transition-transform duration-[180ms] ease-out motion-reduce:transition-none ${isFilled ? "scale-x-100" : "scale-x-0"} ${animClass}`} />
                </div>
                {stage}
              </li>
            );
          })}
        </ol>
        {review && <p className="text-xs text-dim">Review {review}</p>}
      </div>
      );
    })}
  </div>;
}
