"use client";

import NumberFlow from "@number-flow/react";

const DELAYS = [0, 160, 320];

export function LoadingState({
  label = "Working",
  elapsedSeconds,
}: {
  label?: string;
  elapsedSeconds: number;
}) {
  return (
    <div className="inline-flex items-center gap-2 text-xs text-dim">
      <span className="inline-flex items-center gap-1" aria-hidden>
        {DELAYS.map((delay) => (
          <span
            key={delay}
            className="dot-pulse inline-block h-1 w-1 rounded-full bg-brand"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </span>
      <span>{label}</span>
      <span className="font-mono text-[11px] tabular-nums">
        <NumberFlow value={Number(elapsedSeconds.toFixed(1))} format={{ minimumFractionDigits: 1 }} />s
      </span>
    </div>
  );
}
