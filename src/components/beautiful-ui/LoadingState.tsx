"use client";

import * as React from "react";
import NumberFlow from "@number-flow/react";

const DELAYS = [0, 160, 320];

export function LoadingState({
  label = "Working",
  elapsedSeconds,
  createdAt,
}: {
  label?: string;
  elapsedSeconds: number;
  createdAt?: string;
}) {
  const originRef = React.useRef<number>(
    (() => {
      const parsed = createdAt ? Date.parse(createdAt) : NaN;
      return Number.isFinite(parsed) ? parsed : Date.now() - elapsedSeconds * 1000;
    })(),
  );
  const [liveElapsed, setLiveElapsed] = React.useState(() =>
    Math.max(elapsedSeconds, (Date.now() - originRef.current) / 1000),
  );

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveElapsed(Math.max(0, (Date.now() - originRef.current) / 1000));
    }, 100);
    return () => window.clearInterval(timer);
  }, []);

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
        <NumberFlow value={Number(liveElapsed.toFixed(1))} format={{ minimumFractionDigits: 1 }} />s
      </span>
    </div>
  );
}
