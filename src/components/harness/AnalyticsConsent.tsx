"use client";

import * as React from "react";

export function AnalyticsConsent() {
  const [choice, setChoice] = React.useState<{
    enabled: boolean;
    disabled: boolean;
  }>();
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
      <p id="analytics-detail">
        Send a random installation ID, app starts and turn summaries (agent,
        mode, outcome and duration range) via Mellon to PostHog. Events can be
        linked across sessions. No prompts, answers or code.
      </p>
      <label className="flex items-center gap-2 text-ink">
        <input
          type="checkbox"
          aria-describedby="analytics-detail"
          checked={choice?.enabled ?? false}
          disabled={busy || !choice || (choice.disabled && !choice.enabled)}
          onChange={(event) => void sync(event.target.checked)}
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
