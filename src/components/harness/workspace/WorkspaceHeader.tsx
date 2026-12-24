"use client";

import * as React from "react";
import { formatTokens } from "@/lib/acp/usage-analytics";
import { cn } from "@/lib/utils";
import { BookOpen, BookOpenCheck, Flame, Package, PanelLeftOpen } from "lucide-react";
import {
  DesktopWindowControls,
  handleTitlebarDoubleClick,
  useDesktopPlatform,
} from "./DesktopWindowControls";
import type { WorkspaceShellContext } from "./workspace-types";

export const WorkspaceHeader = React.memo(function WorkspaceHeader({
  ctx,
}: {
  ctx: WorkspaceShellContext;
}) {
  const {
    activeProject,
    activeSessionId,
    learnerProfile,
    learningMode,
    sessions,
    readerOpen,
    setNotesOpen,
    setPacksOpen,
    setReaderOpen,
    setScarCardOpen,
    setSidebarCollapsed,
    setSnoozedOpen,
    setUsageOpen,
    sidebarCollapsed,
    trackUsage,
    turns,
  } = ctx;

  const hasTurns = turns.length > 0;
  const activeTrack = sessions.find((s) => s.id === activeSessionId);
  const title = hasTurns
    ? (activeTrack?.title ?? "New study track")
    : activeProject
      ? activeProject.name
      : "New study track";
  const subtitle = [
    hasTurns && activeProject ? activeProject.name : null,
    learnerProfile.name ? `Learning as ${learnerProfile.name}` : "Active learning",
    `/${learningMode}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const snoozedCount = React.useMemo(() => {
    const now = Date.now();
    let count = 0;
    for (const s of sessions) {
      if (s.snoozedUntil && Date.parse(s.snoozedUntil) > now && !s.archived && !s.settled) {
        count += 1;
      }
    }
    return count;
  }, [sessions]);

  const contextPct =
    trackUsage && trackUsage.contextLimit > 0 && trackUsage.contextUsed > 0
      ? Math.min(100, Math.round((trackUsage.contextUsed / trackUsage.contextLimit) * 100))
      : 0;

  const { isDesktop, isMacDesktop } = useDesktopPlatform();
  const hasTrailingActions =
    (hasTurns && Boolean(trackUsage) && contextPct > 0) ||
    (hasTurns && Boolean(setNotesOpen)) ||
    Boolean(setReaderOpen) ||
    snoozedCount > 0;

  return (
    <header
      onDoubleClick={handleTitlebarDoubleClick}
      className={cn(
        "flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4 sm:px-5",
        isDesktop && "app-drag-region",
        isMacDesktop && sidebarCollapsed && "pl-[76px] sm:pl-[76px]",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {sidebarCollapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            aria-label="Show sidebar"
            title="Show sidebar (⌘B)"
            className="-ml-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            <PanelLeftOpen className="h-3.5 w-3.5" />
          </button>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-[13px] font-medium text-ink">{title}</h1>
          <p className="truncate text-[11px] text-dim">{subtitle}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {hasTurns && trackUsage && contextPct > 0 && (
          <button
            type="button"
            onClick={() => setUsageOpen?.(true)}
            title={`Context window: ${formatTokens(trackUsage.contextUsed)} / ${formatTokens(trackUsage.contextLimit)} (${contextPct}%)`}
            className="hidden items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink md:inline-flex"
          >
            <span className="h-1.5 w-8 overflow-hidden rounded-full bg-panel-2" aria-hidden>
              <span
                className={
                  contextPct >= 80
                    ? "block h-full rounded-full bg-danger"
                    : contextPct >= 55
                      ? "block h-full rounded-full bg-brand"
                      : "block h-full rounded-full bg-ok"
                }
                style={{ width: `${Math.max(6, contextPct)}%` }}
              />
            </span>
            <span className="font-mono tabular-nums">{contextPct}%</span>
          </button>
        )}

        {setReaderOpen && (
          <button
            type="button"
            onClick={() => setReaderOpen(!readerOpen)}
            aria-label="Toggle split-pane mnemonic reader"
            title="Split-pane Mnemonic Reader"
            className={cn(
              "hidden h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors sm:inline-flex",
              readerOpen
                ? "border-brand bg-brand-soft font-medium text-ink"
                : "border-line bg-panel text-dim hover:bg-panel-2 hover:text-ink",
            )}
          >
            <BookOpenCheck className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Reader</span>
          </button>
        )}

        {setPacksOpen && (
          <button
            type="button"
            onClick={() => setPacksOpen(true)}
            aria-label="Open study packs"
            title="Study & Crucible Packs"
            className="hidden h-7 w-7 items-center justify-center rounded-md border border-line bg-panel text-dim transition-colors hover:bg-panel-2 hover:text-ink sm:inline-flex"
          >
            <Package className="h-3.5 w-3.5" />
          </button>
        )}

        {hasTurns && setScarCardOpen && (
          <button
            type="button"
            onClick={() => setScarCardOpen(true)}
            aria-label="Export Crucible Scar-Tissue Card"
            title="Export Crucible Scar-Tissue Card"
            className="hidden h-7 w-7 items-center justify-center rounded-md border border-line bg-panel text-dim transition-colors hover:bg-panel-2 hover:text-ink sm:inline-flex"
          >
            <Flame className="h-3.5 w-3.5" />
          </button>
        )}

        {hasTurns && setNotesOpen && (
          <button
            type="button"
            onClick={() => setNotesOpen(true)}
            aria-label="Open study notes"
            title="Study notes"
            className="hidden h-7 w-7 items-center justify-center rounded-md border border-line bg-panel text-dim transition-colors hover:bg-panel-2 hover:text-ink sm:inline-flex"
          >
            <BookOpen className="h-3.5 w-3.5" />
          </button>
        )}

        {snoozedCount > 0 && (
          <button
            type="button"
            onClick={() => setSnoozedOpen(true)}
            title="View snoozed tracks"
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            <span>Snoozed</span>
            <span className="font-mono tabular-nums text-ink">{snoozedCount}</span>
          </button>
        )}

        <DesktopWindowControls hasLeadingActions={hasTrailingActions} />
      </div>
    </header>
  );
});
