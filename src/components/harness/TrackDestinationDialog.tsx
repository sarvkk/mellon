"use client";

import * as React from "react";
import { MessageSquare, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ACP_AGENTS } from "@/lib/acp/protocol";
import type { ProjectSummary } from "@/lib/projects";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";

export type TrackDestinationChoice =
  | { kind: "new"; title: string }
  | { kind: "existing"; trackId: string };

function DestinationForm({
  open,
  onOpenChange,
  title = "Choose destination track",
  description,
  recipient,
  sessions,
  projects = [],
  activeProjectName,
  activeSessionId,
  suggestedTrackId,
  defaultChoice,
  defaultNewTitle,
  confirmLabel = "Send to tutor",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  recipient: string;
  sessions: readonly StudySessionSummary[];
  projects?: readonly ProjectSummary[];
  activeProjectName?: string;
  activeSessionId: string;
  suggestedTrackId?: string;
  defaultChoice: TrackDestinationChoice;
  defaultNewTitle: string;
  confirmLabel?: string;
  onConfirm: (choice: TrackDestinationChoice) => void;
}) {
  const availableTracks = React.useMemo(
    () => sessions.filter((s) => !s.archived && !s.settled),
    [sessions],
  );
  const projectNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) map.set(p.id, p.name);
    return map;
  }, [projects]);
  const [mode, setMode] = React.useState<"new" | "existing">(defaultChoice.kind);
  const [newTitle, setNewTitle] = React.useState(
    defaultChoice.kind === "new" ? defaultChoice.title : defaultNewTitle,
  );
  const [selectedTrackId, setSelectedTrackId] = React.useState<string>(() => {
    if (defaultChoice.kind === "existing") return defaultChoice.trackId;
    if (suggestedTrackId && availableTracks.some((t) => t.id === suggestedTrackId)) {
      return suggestedTrackId;
    }
    if (activeSessionId && availableTracks.some((t) => t.id === activeSessionId)) {
      return activeSessionId;
    }
    return availableTracks[0]?.id ?? "";
  });

  const selectedTrack = availableTracks.find((t) => t.id === selectedTrackId);
  const resolvedProvider =
    mode === "existing" && selectedTrack
      ? ACP_AGENTS[selectedTrack.agentId]?.label ?? selectedTrack.agentId
      : recipient;
  const resolvedProject =
    mode === "existing" && selectedTrack
      ? (selectedTrack.projectId ? projectNameById.get(selectedTrack.projectId) : undefined) ?? "Personal"
      : activeProjectName ?? "Personal";

  const handleConfirm = () => {
    if (mode === "new") {
      onConfirm({ kind: "new", title: newTitle.trim() || defaultNewTitle });
    } else if (selectedTrack) {
      onConfirm({ kind: "existing", trackId: selectedTrackId });
    } else {
      return;
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="gap-4 border-line bg-panel text-sm text-ink sm:max-w-md"
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="text-[14.5px] font-semibold text-ink">{title}</DialogTitle>
          <DialogDescription className="text-xs text-dim">
            {description ?? "Choose which track should receive this prompt."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setMode("new")}
            aria-pressed={mode === "new"}
            className={cn(
              "flex w-full items-start gap-2.5 rounded-lg border p-3 text-left transition-colors",
              mode === "new"
                ? "border-brand bg-brand-soft/40"
                : "border-line bg-canvas/60 hover:bg-panel-2/60",
            )}
          >
            <Plus className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="text-xs font-medium text-ink">New track</div>
              <Input
                value={newTitle}
                onChange={(e) => {
                  setMode("new");
                  setNewTitle(e.target.value);
                }}
                onClick={(e) => e.stopPropagation()}
                aria-label="New track title"
                placeholder={defaultNewTitle}
                className="h-7 border-line bg-panel text-xs text-ink"
              />
            </div>
          </button>

          {availableTracks.length > 0 && (
            <div
              className={cn(
                "rounded-lg border p-3 transition-colors",
                mode === "existing"
                  ? "border-brand bg-brand-soft/40"
                  : "border-line bg-canvas/60",
              )}
            >
              <button
                type="button"
                onClick={() => setMode("existing")}
                aria-pressed={mode === "existing"}
                className="flex w-full items-center gap-2 text-left text-xs font-medium text-ink"
              >
                <MessageSquare className="size-3.5 shrink-0 text-dim" aria-hidden />
                <span>Existing track</span>
              </button>
              <div className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-0.5">
                {availableTracks.map((track) => {
                  const isSuggested = track.id === suggestedTrackId;
                  const isActive = track.id === activeSessionId;
                  const selected = mode === "existing" && selectedTrackId === track.id;
                  const trackProvider = ACP_AGENTS[track.agentId]?.label ?? track.agentId;
                  const trackProject = track.projectId ? projectNameById.get(track.projectId) : undefined;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => {
                        setMode("existing");
                        setSelectedTrackId(track.id);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                        selected
                          ? "bg-ink/[0.1] font-medium text-ink"
                          : "text-ink/85 hover:bg-ink/[0.05]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{track.title}</div>
                        <div className="truncate text-[10px] font-normal text-dim">
                          {trackProvider}{trackProject ? ` · ${trackProject}` : ""}
                        </div>
                      </div>
                      <span className="flex shrink-0 items-center gap-1 text-[10px] text-dim">
                        {isSuggested && (
                          <span className="rounded border border-brand/40 bg-brand-soft px-1.5 py-0.5 text-ink">
                            Source
                          </span>
                        )}
                        {isActive && (
                          <span className="rounded border border-line bg-panel-2 px-1.5 py-0.5">
                            Active
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <p className="rounded-md border border-line bg-canvas/60 px-2.5 py-1.5 text-[11px] text-dim">
          Destination: <span className="font-medium text-ink">{resolvedProvider}</span> ·{" "}
          <span className="text-ink/90">{resolvedProject}</span>
        </p>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" size="sm" variant="accent" disabled={mode === "existing" && !selectedTrack} onClick={handleConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function TrackDestinationDialog(props: React.ComponentProps<typeof DestinationForm>) {
  // A fresh form per opening keeps edits stable across workspace updates.
  return props.open ? <DestinationForm {...props} /> : null;
}
