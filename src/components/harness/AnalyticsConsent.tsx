"use client";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { X } from "lucide-react";
import * as React from "react";

export const analyticsNoticeKey = "mellon:analytics-notice:v1";

function rememberNotice() {
  try { localStorage.setItem(analyticsNoticeKey, "seen"); } catch { /* Settings still explains the choice. */ }
}

export function AnalyticsNotice({
  returning,
  onOpenSettings,
}: {
  returning: boolean;
  onOpenSettings: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (!returning) return;
    try {
      if (localStorage.getItem(analyticsNoticeKey)) return;
      setOpen(true);
    } catch { /* Settings still explains the choice. */ }
  }, [returning]);
  if (!open) return null;
  const dismiss = () => {
    rememberNotice();
    setOpen(false);
  };
  return (
    <div className="shrink-0 px-4 pt-3">
      <section
        role="status"
        aria-label="App analytics notice"
        className="mx-auto flex w-full max-w-[720px] items-start gap-2 rounded-xl border border-line bg-panel px-3 py-2"
      >
        <div className="min-w-0 flex-1 py-0.5">
          <p className="text-sm font-medium text-ink">App analytics are optional</p>
          <p className="text-xs text-dim">
            Off by default. Opting in helps us improve Mellon. It sends a random installation ID, app starts and turn summaries to PostHog.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="mt-0.5"
          onClick={() => {
            dismiss();
            onOpenSettings();
          }}
        >
          Review
        </Button>
        <button
          type="button"
          aria-label="Dismiss analytics notice"
          onClick={dismiss}
          className="rounded-md p-2 text-dim hover:bg-panel-2 hover:text-ink"
        >
          <X className="size-4" />
        </button>
      </section>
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
    <section className="space-y-2 text-sm">
      <div>
        <h3 className="text-[12.5px] font-medium text-ink">App analytics</h3>
        <p id={detailId} className="mt-1 text-xs text-dim">
          Optional and off by default. Turning this on helps us see which agents and study modes people use, so we can improve Mellon. It sends a random installation ID, app starts and turn summaries (agent, mode, outcome and duration range) to PostHog. Events can be linked across sessions. Prompts, answers and code stay on this device.
        </p>
      </div>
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
        <p role="alert" className="text-xs text-danger">
          Could not confirm the setting. Check Settings before continuing.
        </p>
      )}
    </section>
  );
}
