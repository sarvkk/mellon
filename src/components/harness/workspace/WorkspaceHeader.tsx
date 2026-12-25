"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { formatTokens } from "@/lib/acp/usage-analytics";
import { cn } from "@/lib/utils";
import {
  BookOpen,
  BookOpenText,
  Brain,
  Clock3,
  Flame,
  History,
  LayoutGrid,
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

const MENU_ROW_CLASS =
  "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink transition-colors hover:bg-panel-2 focus-visible:bg-panel-2 focus-visible:outline-none";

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

  const [toolsOpen, setToolsOpen] = React.useState(false);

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

  const hasPracticeTools =
    Boolean(setMicroDrillOpen) ||
    Boolean(setFlightSimOpen && activeProject) ||
    Boolean(setPacksOpen);
  const hasDesktopSecondaryTools =
    Boolean(hasTurns && setNotesOpen) ||
    Boolean(hasTurns && setScarCardOpen) ||
    Boolean(setAuditOpen) ||
    snoozedCount > 0;
  const hasSecondaryTools = Boolean(setReaderOpen) || hasDesktopSecondaryTools;
  const hasToolsMenu = hasPracticeTools || hasSecondaryTools;

  const hasTrailingActions =
    (hasTurns && Boolean(trackUsage) && contextPct > 0) ||
    Boolean(setReaderOpen) ||
    hasToolsMenu;

  return (
    <header
      onDoubleClick={handleTitlebarDoubleClick}
      className={cn(
        "flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-4 sm:px-5",
        isDesktop && "app-drag-region",
        reserveTrafficLights && sidebarCollapsed && "pl-[92px] sm:pl-[92px]",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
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
        <div className="min-w-0 max-w-full">
          <h1 className="truncate text-[13px] font-medium text-ink">{title}</h1>
          <p className="truncate text-[11px] text-dim">{subtitle}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {hasTurns && trackUsage && contextPct > 0 && (
          <button
            type="button"
            onClick={() => setUsageOpen?.(true)}
            title={`Context window: ${formatTokens(trackUsage.contextUsed)} / ${formatTokens(trackUsage.contextLimit)} (${contextPct}%)`}
            className="hidden h-7 items-center gap-1.5 rounded-md px-2 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink md:inline-flex"
          >
            <span className="hidden h-1.5 w-7 overflow-hidden rounded-full bg-panel-2 lg:block" aria-hidden>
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
            aria-pressed={Boolean(readerOpen)}
            title="Split-pane Mnemonic Reader"
            className={cn(
              "hidden h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11.5px] transition-colors sm:inline-flex",
              readerOpen
                ? "border-brand/50 bg-brand-soft font-medium text-ink"
                : "border-line bg-panel text-dim hover:bg-panel-2 hover:text-ink",
            )}
          >
            <BookOpenText className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="hidden md:inline">Reader</span>
          </button>
        )}

        {hasToolsMenu && (
          <Popover.Root open={toolsOpen} onOpenChange={setToolsOpen}>
            <Popover.Trigger
              title={dueTargetCount > 0 ? `Study tools (${dueTargetCount} due)` : "Study tools (Drill, Flight Sim, Packs, Notes)"}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11.5px] transition-colors",
                toolsOpen
                  ? "border-line-strong bg-panel-2 text-ink"
                  : "border-line bg-panel text-dim hover:bg-panel-2 hover:text-ink",
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="sr-only">Study </span>
              <span className="sr-only sm:not-sr-only">Tools</span>
              {dueTargetCount > 0 && (
                <span className="rounded-full bg-brand-soft px-1.5 py-px font-mono text-[10px] font-medium tabular-nums text-brand">
                  {dueTargetCount}
                </span>
              )}
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
                <Popover.Popup className="w-64 rounded-xl border border-line bg-panel p-1.5 text-ink shadow-lg outline-none">
                  {hasPracticeTools && (
                    <div className="space-y-0.5">
                      <p className="px-2.5 pt-1 pb-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-dim">
                        Practice
                      </p>
                      {setMicroDrillOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setToolsOpen(false);
                            setMicroDrillOpen(true);
                          }}
                          className={MENU_ROW_CLASS}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <Brain className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                            <span className="truncate">60s Drill &amp; Capture</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {dueTargetCount > 0 && (
                              <span className="rounded-full bg-brand-soft px-1.5 py-px font-mono text-[10px] font-medium tabular-nums text-brand">
                                {dueTargetCount}
                              </span>
                            )}
                            <kbd className="font-mono text-[10px] text-dim">⌘⇧M</kbd>
                          </span>
                        </button>
                      )}
                      {setFlightSimOpen && activeProject && (
                        <button
                          type="button"
                          onClick={() => {
                            setToolsOpen(false);
                            setFlightSimOpen(true);
                          }}
                          className={MENU_ROW_CLASS}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                            <span className="truncate">Flight Simulator</span>
                          </span>
                          <span className="truncate font-mono text-[10px] text-dim">
                            {activeProject.name}
                          </span>
                        </button>
                      )}
                      {setPacksOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setToolsOpen(false);
                            setPacksOpen(true);
                          }}
                          className={MENU_ROW_CLASS}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <Package className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                            <span className="truncate">Study &amp; Crucible Packs</span>
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {hasPracticeTools && hasSecondaryTools && (
                    <div
                      className={cn(
                        "my-1.5 border-t border-line",
                        !hasDesktopSecondaryTools && "sm:hidden",
                      )}
                    />
                  )}

                  {hasSecondaryTools && (
                    <div className={cn("space-y-0.5", !hasDesktopSecondaryTools && "sm:hidden")}>
                      <p className="px-2.5 pt-0.5 pb-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-dim">
                        Track &amp; Review
                      </p>
                      {setReaderOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setToolsOpen(false);
                            setReaderOpen(!readerOpen);
                          }}
                          className={cn(MENU_ROW_CLASS, "sm:hidden")}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <BookOpenText className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                            <span className="truncate">Mnemonic Reader</span>
                          </span>
                          {readerOpen && (
                            <span className="font-mono text-[10px] text-brand">on</span>
                          )}
                        </button>
                      )}
                      {hasTurns && setNotesOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setToolsOpen(false);
                            setNotesOpen(true);
                          }}
                          className={MENU_ROW_CLASS}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <BookOpen className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                            <span className="truncate">Study Notes</span>
                          </span>
                        </button>
                      )}
                      {hasTurns && setScarCardOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setToolsOpen(false);
                            setScarCardOpen(true);
                          }}
                          className={MENU_ROW_CLASS}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <Flame className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                            <span className="truncate">Scar-Tissue Card</span>
                          </span>
                        </button>
                      )}
                      {setAuditOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setToolsOpen(false);
                            setAuditOpen(true);
                          }}
                          className={MENU_ROW_CLASS}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <History className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                            <span className="truncate">AI History Audit</span>
                          </span>
                        </button>
                      )}
                      {snoozedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setToolsOpen(false);
                            setSnoozedOpen(true);
                          }}
                          className={MENU_ROW_CLASS}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <Clock3 className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                            <span className="truncate">Snoozed Tracks</span>
                          </span>
                          <span className="font-mono text-[10.5px] tabular-nums text-dim">
                            {snoozedCount}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        )}

        <DesktopWindowControls hasLeadingActions={hasTrailingActions} />
      </div>
    </header>
  );
});
