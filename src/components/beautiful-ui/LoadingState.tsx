"use client";

import * as React from "react";
import NumberFlow from "@number-flow/react";

export function LoadingState({
  label = "Working",
  waitingForText = false,
  elapsedSeconds,
  createdAt,
}: {
  label?: string;
  waitingForText?: boolean;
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
    <span className="inline-flex shrink-0 items-center gap-2 text-xs text-dim">
      <span>{waitingForText && liveElapsed >= 12 ? "Still waiting for first text" : label}</span>
      <span className="font-mono text-[11px] tabular-nums">
        <NumberFlow value={Number(liveElapsed.toFixed(1))} format={{ minimumFractionDigits: 1 }} />s
      </span>
    </span>
  );
}
