"use client";

import * as React from "react";
import { ChevronRight, Pencil, CalendarClock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";

interface StoredTracksSectionsProps {
  snoozedTracks: StudySessionSummary[];
  archivedTracks: StudySessionSummary[];
  settledTracks: StudySessionSummary[];
  snoozedOpen: boolean;
  setSnoozedOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  archivedOpen: boolean;
  setArchivedOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  settledOpen: boolean;
  setSettledOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  onRestoreSession: (id: string) => void;
  startRename: (session: StudySessionSummary) => void;
  startCustomSnooze: (session: StudySessionSummary) => void;
}

function StoredSection({
  label,
  count,
  open,
  onToggle,
  children,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1 text-left text-[11.5px] font-medium text-dim/90 transition-colors hover:bg-ink/[0.045] hover:text-ink"
      >
        <span className="flex-1 truncate">{label}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-dim/75">
          <span>{count}</span>
          <ChevronRight
            className={cn(
              "h-3 w-3 text-dim/65 transition-transform duration-150 motion-reduce:transition-none",
              open && "rotate-90",
            )}
          />
        </span>
      </button>
      {open && <div className="mt-0.5 space-y-0.5 pl-1.5">{children}</div>}
    </div>
  );
}

/**
 * Extracted from SidebarNav.tsx: snoozed/archived/settled collapsible sections.
 */
export function StoredTracksSections({
  snoozedTracks,
  archivedTracks,
  settledTracks,
  snoozedOpen,
  setSnoozedOpen,
  archivedOpen,
  setArchivedOpen,
  settledOpen,
  setSettledOpen,
  onRestoreSession,
  startRename,
  startCustomSnooze,
}: StoredTracksSectionsProps) {
  if (snoozedTracks.length === 0 && archivedTracks.length === 0 && settledTracks.length === 0) {
    return null;
  }

  return (
    <div className="max-h-[34vh] shrink-0 space-y-0.5 overflow-y-auto border-t border-line/70 px-2 py-1.5">
      {snoozedTracks.length > 0 && (
        <StoredSection
          label="Snoozed"
          count={snoozedTracks.length}
          open={snoozedOpen}
          onToggle={() => setSnoozedOpen((open) => !open)}
        >
          {snoozedTracks.map((s) => (
            <div key={s.id} className="group flex items-center rounded-md transition-colors hover:bg-ink/[0.045]">
              <button
                type="button"
                onClick={() => onRestoreSession(s.id)}
                title="Wake track now"
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[12.5px] text-dim transition-colors hover:text-ink"
              >
                <span className="truncate">{s.title}</span>
              </button>
              <button
                type="button"
                onClick={() => startCustomSnooze(s)}
                className="mr-1 rounded p-1 text-dim opacity-0 transition-opacity hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                aria-label={`Change snooze timer for ${s.title}`}
                title="Change snooze timer"
              >
                <CalendarClock className="h-3 w-3" />
              </button>
              <span className="mr-2 shrink-0 text-[11px] tabular-nums text-dim/75">
                {new Date(s.snoozedUntil!).toLocaleString([], {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </span>
            </div>
          ))}
        </StoredSection>
      )}

      {archivedTracks.length > 0 && (
        <StoredSection
          label="Archived"
          count={archivedTracks.length}
          open={archivedOpen}
          onToggle={() => setArchivedOpen((open) => !open)}
        >
          {archivedTracks.map((s) => (
            <div key={s.id} className="group flex items-center rounded-md transition-colors hover:bg-ink/[0.045]">
              <button
                type="button"
                onClick={() => onRestoreSession(s.id)}
                title="Restore and open track"
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[12.5px] text-dim transition-colors hover:text-ink"
              >
                <span className="truncate">{s.title}</span>
              </button>
              <button
                type="button"
                onClick={() => startRename(s)}
                className="mr-1 rounded p-1 text-dim opacity-0 transition-opacity hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                aria-label={`Rename ${s.title}`}
              >
                <Pencil className="h-3 w-3" />
              </button>
            </div>
          ))}
        </StoredSection>
      )}

      {settledTracks.length > 0 && (
        <StoredSection
          label="Settled"
          count={settledTracks.length}
          open={settledOpen}
          onToggle={() => setSettledOpen((open) => !open)}
        >
          {settledTracks.map((s) => (
            <div key={s.id} className="group flex items-center rounded-md transition-colors hover:bg-ink/[0.045]">
              <button
                type="button"
                onClick={() => onRestoreSession(s.id)}
                title="Reopen track"
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[12.5px] text-dim transition-colors hover:text-ink"
              >
                <span className="truncate">{s.title}</span>
              </button>
              <button
                type="button"
                onClick={() => startRename(s)}
                className="mr-1 rounded p-1 text-dim opacity-0 transition-opacity hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                aria-label={`Rename ${s.title}`}
              >
                <Pencil className="h-3 w-3" />
              </button>
            </div>
          ))}
        </StoredSection>
      )}
    </div>
  );
}
