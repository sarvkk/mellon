"use client";

import * as React from "react";
import { Clock3, RotateCcw, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";
import { ACP_AGENTS } from "@/lib/acp/protocol";

function formatRemaining(untilIso: string, nowMs: number): string {
  const diffMs = Date.parse(untilIso) - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return "due now";
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return `in ${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return remMins > 0 ? `in ${hours}h ${remMins}m` : `in ${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `in ${days}d ${remHours}h` : `in ${days}d`;
}

export function SnoozedDialog({
  open,
  onOpenChange,
  sessions,
  onWakeSession,
  onRescheduleSession,
  onDeleteSession,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessions: StudySessionSummary[];
  onWakeSession: (id: string) => void;
  onRescheduleSession?: (id: string, until: string) => void;
  onDeleteSession: (id: string) => void;
}) {
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [open]);

  const sorted = React.useMemo(
    () =>
      [...sessions].sort(
        (a, b) => Date.parse(a.snoozedUntil ?? "") - Date.parse(b.snoozedUntil ?? ""),
      ),
    [sessions],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="max-w-[520px] gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[520px]"
      >
        <DialogHeader className="border-b border-line px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2 text-[14px] font-semibold text-ink">
            <Clock3 className="h-4 w-4 text-brand" />
            <span>Snoozed tracks</span>
            {sorted.length > 0 && (
              <span className="font-mono text-[11px] font-normal tabular-nums text-dim">
                ({sorted.length})
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="text-[12px] text-dim">
            Tracks hidden until their timer expires. Wake any track now to bring it back.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto p-4">
          {sorted.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line bg-canvas/40 px-4 py-8 text-center">
              <Clock3 className="mx-auto h-5 w-5 text-dim/70" />
              <p className="mt-2 text-[13px] font-medium text-ink">No snoozed tracks</p>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Use a track&apos;s menu in the sidebar to snooze it for later.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {sorted.map((s) => {
                const until = s.snoozedUntil ?? "";
                const wakeAt = until
                  ? new Date(until).toLocaleString([], {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : "—";
                return (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-line bg-canvas/55 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <AgentAvatar agentId={s.agentId} size="xs" />
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-ink">{s.title}</p>
                        <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[10.5px] tabular-nums text-dim">
                          <span className="text-brand">{formatRemaining(until, nowMs)}</span>
                          <span>·</span>
                          <span>{wakeAt}</span>
                          <span>·</span>
                          <span>{ACP_AGENTS[s.agentId]?.shortLabel ?? s.agentId}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {onRescheduleSession && (
                        <div className="hidden items-center gap-0.5 sm:flex">
                          {[
                            ["1d", 1],
                            ["3d", 3],
                            ["7d", 7],
                          ].map(([label, days]) => (
                            <button
                              key={String(label)}
                              type="button"
                              title={`Reschedule review in ${label}`}
                              onClick={() =>
                                onRescheduleSession(
                                  s.id,
                                  new Date(Date.now() + Number(days) * 86_400_000).toISOString(),
                                )
                              }
                              className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] text-dim transition-colors hover:border-line-strong hover:text-ink"
                            >
                              +{label}
                            </button>
                          ))}
                        </div>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          onWakeSession(s.id);
                          if (sorted.length <= 1) onOpenChange(false);
                        }}
                        className="border-line bg-panel text-[11px] text-ink hover:bg-panel-2"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Wake
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => onDeleteSession(s.id)}
                        aria-label={`Delete ${s.title}`}
                        title="Delete track"
                        className="text-dim hover:bg-danger/10 hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
