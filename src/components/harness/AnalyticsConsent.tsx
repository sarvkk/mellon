"use client";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import * as React from "react";

export const analyticsNoticeKey = "mellon:analytics-notice:v1";

export function AnalyticsNotice({ returning }: { returning: boolean }) {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (!returning) return;
    try {
      if (localStorage.getItem(analyticsNoticeKey)) return;
      setOpen(true);
    } catch { /* Settings still explains the choice. */ }
  }, [returning]);
  if (!open) return null;
  return (
    <div role="status" className="flex flex-wrap items-start gap-3 border-b border-line bg-panel px-4 py-2 text-sm text-ink">
      <p className="min-w-0 flex-auto">
        App analytics are optional and off by default. If you opt in, Mellon sends a
        random installation ID, app starts and turn summaries to PostHog. Settings →
        Tools & Info has the full disclosure.
      </p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          try { localStorage.setItem(analyticsNoticeKey, "seen"); } catch { /* Ignore quota errors. */ }
          setOpen(false);
        }}
      >
        Dismiss
      </Button>
    </div>
  );
}

export function AnalyticsConsent() {
  const [choice, setChoice] = React.useState<{
    enabled: boolean;
    disabled: boolean;
  }>();
  const detailId = React.useId();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);
  const sync = React.useCallback(async (enabled?: boolean) => {
    if (enabled !== undefined) setBusy(true);
    try {
      const res = await fetch(
        "/api/telemetry",
        enabled === undefined
          ? { cache: "no-store" }
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ enabled }),
            },
      );
      if (!res.ok) throw new Error();
      setChoice(await res.json());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }, []);
  React.useEffect(() => {
    const timer = window.setTimeout(() => void sync(), 0);
    return () => window.clearTimeout(timer);
  }, [sync]);
  return (
    <div className="space-y-1 text-xs text-dim">
      <p id={detailId}>
        Send a random installation ID, app starts and turn summaries (agent,
        mode, outcome and duration range) via Mellon to PostHog. Events can be
        linked across sessions. No prompts, answers or code.
      </p>
      <label className="flex items-center gap-2 text-ink">
        <Checkbox
          aria-describedby={detailId}
          checked={choice?.enabled ?? false}
          disabled={busy || !choice || (choice.disabled && !choice.enabled)}
          onCheckedChange={(checked) => void sync(checked)}
        />
        Share app analytics{choice?.disabled && " (disabled by environment)"}
      </label>
      {error && (
        <p role="alert">
          Could not confirm the setting. Check Settings before continuing.
        </p>
      )}
    </div>
  );
}
