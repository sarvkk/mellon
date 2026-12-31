"use client";

import * as React from "react";
import { quotaWindows } from "@/lib/acp/quota-guard";
import type { LiveQuotaBar } from "@/lib/acp/usage-store";

export function CodexQuotaGuard({ streaming }: { streaming: boolean }) {
  const [bars, setBars] = React.useState<LiveQuotaBar[]>([]);
  const [now, setNow] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (document.hidden || pending) return;
      setNow(Date.now());
      if (streaming) return;
      pending = true;
      try {
        const response = await fetch("/api/acp/codex-quota", { signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted && Array.isArray(data)) setBars(data);
      } catch {
        // Keep last valid quota reading on transient fetch errors.
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [streaming]);

  const windows = quotaWindows(bars, now);
  if (!windows.length) return null;
  return (
    <div role="status" className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-2 text-xs tabular-nums text-dim">
      <span>{windows.some((item) => item.low) ? "Low Codex quota" : "Codex"}</span>
      {windows.map(({ id, label, leftPct, reset, low }) => (
        <span key={id} className={low ? "font-medium text-danger" : undefined}>
          {label} · {leftPct}% left · resets in {reset}
        </span>
      ))}
    </div>
  );
}
