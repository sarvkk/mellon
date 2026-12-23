"use client";

import * as React from "react";
import {ChevronDown, ChevronRight, Clock3, Archive, CheckCircle2, Pencil, CalendarClock} from "lucide-react";
import type {StudySessionSummary} from "@/components/beautiful-ui/SidebarNav";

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
    <div className="max-h-[34vh] shrink-0 space-y-1 overflow-y-auto border-t border-line px-2 py-2">
      {snoozedTracks.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={snoozedOpen}
            onClick={() => setSnoozedOpen((open) => !open)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            {snoozedOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <Clock3 className="h-3.5 w-3.5 text-brand" />
            <span className="flex-1">Snoozed</span>
            <span className="font-mono text-[10px] tabular-nums">{snoozedTracks.length}</span>
          </button>
          {snoozedOpen && (
            <div className="mt-0.5 space-y-0.5 pl-2">
              {snoozedTracks.map((s) => (
                <div key={s.id} className="group flex items-center rounded-md hover:bg-panel-2">
                  <button
                    type="button"
                    onClick={() => onRestoreSession(s.id)}
                    title="Wake track now"
                    className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[12px] text-dim hover:text-ink"
                  >
                    <span className="truncate">{s.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startCustomSnooze(s)}
                    className="mr-1 rounded p-1 text-dim opacity-0 hover:text-ink group-hover:opacity-100"
                    aria-label={`Change snooze timer for ${s.title}`}
                    title="Change snooze timer"
                  >
                    <CalendarClock className="h-3 w-3" />
                  </button>
                  <span className="mr-2 shrink-0 font-mono text-[9.5px] tabular-nums text-dim">
                    {new Date(s.snoozedUntil!).toLocaleString([], {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"})}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {archivedTracks.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={archivedOpen}
            onClick={() => setArchivedOpen((open) => !open)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            {archivedOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <Archive className="h-3.5 w-3.5" />
            <span className="flex-1">Archived</span>
            <span className="font-mono text-[10px] tabular-nums">{archivedTracks.length}</span>
          </button>
          {archivedOpen && (
            <div className="mt-0.5 space-y-0.5 pl-2">
              {archivedTracks.map((s) => (
                <div key={s.id} className="group flex items-center rounded-md hover:bg-panel-2">
                  <button
                    type="button"
                    onClick={() => onRestoreSession(s.id)}
                    title="Restore and open track"
                    className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[12px] text-dim hover:text-ink"
                  >
                    <span className="truncate">{s.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startRename(s)}
                    className="mr-1 rounded p-1 text-dim opacity-0 hover:text-ink group-hover:opacity-100"
                    aria-label={`Rename ${s.title}`}
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {settledTracks.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={settledOpen}
            onClick={() => setSettledOpen((open) => !open)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            {settledOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <CheckCircle2 className="h-3.5 w-3.5 text-ok" />
            <span className="flex-1">Settled</span>
            <span className="font-mono text-[10px] tabular-nums">{settledTracks.length}</span>
          </button>
          {settledOpen && (
            <div className="mt-0.5 space-y-0.5 pl-2">
              {settledTracks.map((s) => (
                <div key={s.id} className="group flex items-center rounded-md hover:bg-panel-2">
                  <button
                    type="button"
                    onClick={() => onRestoreSession(s.id)}
                    title="Reopen track"
                    className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[12px] text-dim hover:text-ink"
                  >
                    <span className="truncate">{s.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startRename(s)}
                    className="mr-1 rounded p-1 text-dim opacity-0 hover:text-ink group-hover:opacity-100"
                    aria-label={`Rename ${s.title}`}
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
