"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { formatTokens } from "@/lib/acp/usage-analytics";
import { cn } from "@/lib/utils";
import {
  BookOpen,
  BookOpenCheck,
  Brain,
  Flame,
  History,
  MoreHorizontal,
  Package,
  PanelLeftOpen,
  ShieldAlert,
} from "lucide-react";
import {
  DesktopWindowControls,
  handleTitlebarDoubleClick,
  useDesktopPlatform,
  useMacTrafficLightInset,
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
    triagePlan,
    setAuditOpen,
    setFlightSimOpen,
    setMicroDrillOpen,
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

  const [mobileToolsOpen, setMobileToolsOpen] = React.useState(false);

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
  const dueTargetCount = triagePlan?.targets.length ?? 0;

  const { isDesktop } = useDesktopPlatform();
  const reserveTrafficLights = useMacTrafficLightInset();
  const hasTrailingActions =
    (hasTurns && Boolean(trackUsage) && contextPct > 0) ||
    (hasTurns && Boolean(setNotesOpen)) ||
    Boolean(setReaderOpen) ||
    Boolean(setMicroDrillOpen) ||
    snoozedCount > 0;

  return (
    <header
      onDoubleClick={handleTitlebarDoubleClick}
      className={cn(
        "flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4 sm:px-5",
        isDesktop && "app-drag-region",
        reserveTrafficLights && sidebarCollapsed && "pl-[92px] sm:pl-[92px]",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {sidebarCollapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            aria-label="Show sidebar"
            title="Show sidebar (⌘B)"
            className={cn(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-md text-dim transition-colors hover:bg-panel-2 hover:text-ink",
              !reserveTrafficLights && "-ml-2",
            )}
          >
            <PanelLeftOpen className="size-4" />
          </button>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-[13px] font-medium text-ink">{title}</h1>
          <p className="truncate text-[11px] text-dim">{subtitle}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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

        {setFlightSimOpen && activeProject && (
          <button
            type="button"
            onClick={() => setFlightSimOpen(true)}
            title="Real-Repo Flight Simulator (Sabotage / Reconstruct / Red-Team)"
            className="hidden h-7 items-center gap-1.5 rounded-md border border-brand/35 bg-brand-soft/45 px-2 text-[11px] font-medium text-ink transition-colors hover:bg-brand-soft sm:inline-flex"
          >
            <ShieldAlert className="h-3.5 w-3.5 text-brand" aria-hidden />
            <span className="hidden lg:inline">Flight Sim</span>
          </button>
        )}

        {setMicroDrillOpen && (
          <button
            type="button"
            onClick={() => setMicroDrillOpen(true)}
            title="60s Micro-Drill & Quick Capture (⌘⇧M)"
            className={cn(
              "hidden h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors sm:inline-flex",
              dueTargetCount > 0
                ? "border-brand/40 bg-brand-soft/60 font-medium text-ink hover:bg-brand-soft"
                : "border-line bg-panel text-dim hover:bg-panel-2 hover:text-ink",
            )}
          >
            <Brain className="h-3.5 w-3.5 text-brand" aria-hidden />
            <span className="hidden lg:inline">Drill</span>
            <span className="sr-only lg:hidden">60-second recall drill</span>
            {dueTargetCount > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-brand">
                {dueTargetCount}
              </span>
            )}
          </button>
        )}

        {setReaderOpen && (
          <button
            type="button"
            onClick={() => setReaderOpen(!readerOpen)}
            aria-label="Toggle split-pane mnemonic reader"
            aria-pressed={Boolean(readerOpen)}
            title="Split-pane Mnemonic Reader"
            className={cn(
              "hidden h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors sm:inline-flex",
              readerOpen
                ? "border-brand bg-brand-soft font-medium text-ink"
                : "border-line bg-panel text-dim hover:bg-panel-2 hover:text-ink",
            )}
          >
            <BookOpenCheck className="h-3.5 w-3.5" aria-hidden />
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
            <Package className="h-3.5 w-3.5" aria-hidden />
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
            <Flame className="h-3.5 w-3.5" aria-hidden />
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
            <BookOpen className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}

        {/* Mobile study tools popover so all workflows remain reachable on <640px */}
        {(setMicroDrillOpen || setReaderOpen || setPacksOpen || setAuditOpen) && (
          <Popover.Root open={mobileToolsOpen} onOpenChange={setMobileToolsOpen}>
            <Popover.Trigger
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition-colors sm:hidden",
                readerOpen || dueTargetCount > 0
                  ? "border-brand/40 bg-brand-soft/60 text-ink"
                  : "border-line bg-panel text-dim hover:bg-panel-2 hover:text-ink",
              )}
            >
              <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">Study tools</span>
              {dueTargetCount > 0 && (
                <span className="font-mono text-[10px] tabular-nums text-brand">
                  {dueTargetCount}
                </span>
              )}
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
                <Popover.Popup className="w-56 rounded-xl border border-line bg-panel p-1.5 text-ink shadow-lg outline-none">
                  {setFlightSimOpen && activeProject && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        setFlightSimOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-medium text-ink transition-colors hover:bg-panel-2"
                    >
                      <ShieldAlert className="h-3.5 w-3.5 text-brand" aria-hidden />
                      <span>Flight Simulator</span>
                    </button>
                  )}
                  {setMicroDrillOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        setMicroDrillOpen(true);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-ink transition-colors hover:bg-panel-2"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Brain className="h-3.5 w-3.5 text-brand" aria-hidden />
                        60s Drill &amp; Capture
                      </span>
                      {dueTargetCount > 0 && (
                        <span className="font-mono text-[10.5px] tabular-nums text-brand">
                          {dueTargetCount}
                        </span>
                      )}
                    </button>
                  )}
                  {setReaderOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        setReaderOpen(!readerOpen);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-ink transition-colors hover:bg-panel-2"
                    >
                      <span className="inline-flex items-center gap-2">
                        <BookOpenCheck className="h-3.5 w-3.5 text-brand" aria-hidden />
                        Mnemonic Reader
                      </span>
                      {readerOpen && (
                        <span className="font-mono text-[10px] text-brand">on</span>
                      )}
                    </button>
                  )}
                  {setPacksOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        setPacksOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-ink transition-colors hover:bg-panel-2"
                    >
                      <Package className="h-3.5 w-3.5 text-brand" aria-hidden />
                      Study &amp; Crucible Packs
                    </button>
                  )}
                  {setAuditOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        setAuditOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-ink transition-colors hover:bg-panel-2"
                    >
                      <History className="h-3.5 w-3.5 text-brand" aria-hidden />
                      AI History Audit
                    </button>
                  )}
                  {hasTurns && setScarCardOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        setScarCardOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-ink transition-colors hover:bg-panel-2"
                    >
                      <Flame className="h-3.5 w-3.5 text-brand" aria-hidden />
                      Scar-Tissue Card
                    </button>
                  )}
                  {hasTurns && setNotesOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileToolsOpen(false);
                        setNotesOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-ink transition-colors hover:bg-panel-2"
                    >
                      <BookOpen className="h-3.5 w-3.5 text-brand" aria-hidden />
                      Study Notes
                    </button>
                  )}
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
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
