"use client";

import * as React from "react";
import { ChartColumn, FolderPlus, ListFilter, PanelLeftClose, Search, Settings, Share2, SquarePen, X } from "lucide-react";
import { formatCombo, getEffectiveCombo, type KeybindConfig, type BuiltinShortcutAction } from "@/lib/keybinds";
import { cn } from "@/lib/utils";
import { ACP_AGENTS, type AcpAgentId, type UsageSnapshot } from "@/lib/acp/protocol";
import type { ProjectSummary } from "@/lib/projects";
import { formatTokens } from "@/lib/acp/usage-analytics";
import { AddProjectDialog } from "@/components/harness/sidebar/AddProjectDialog";
import { ProjectSwitcher } from "@/components/harness/sidebar/ProjectSwitcher";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { TrackSearchFilter } from "@/components/harness/sidebar/TrackSearchFilter";
import { TrackTree } from "@/components/harness/sidebar/TrackTree";
import { RenameDialog, SnoozeDialog } from "@/components/harness/sidebar/SidebarDialogs";
import { StoredTracksSections } from "@/components/harness/sidebar/StoredTracksSections";
import { useSidebarState } from "@/components/harness/sidebar/useSidebarState";
import {
  handleTitlebarDoubleClick,
  useDesktopPlatform,
  useMacTrafficLightInset,
} from "@/components/harness/workspace/DesktopWindowControls";

// Platform is stable for the lifetime of a window. Hydrate with the server label.
const subscribePlatform = () => () => {};

export interface StudySessionSummary {
  id: string;
  title: string;
  agentId: AcpAgentId;
  updatedAt: string;
  pinned?: boolean;
  archived?: boolean;
  settled?: boolean;
  snoozedUntil?: string;
  projectId?: string;
  forkedFrom?: string;
}

export interface UnsavedDraft {
  id: string;
  text: string;
  agentId: AcpAgentId;
  updatedAt: string;
}

export function SidebarNav({
  trackContexts = [], keybinds, filterOpen, setFilterOpen,
  onTogglePin,
  sessions,
  agentIdsByTrack,
  activeSessionId,
  projects = [],
  activeProjectId = null,
  onSelectProject,
  onAddProject,
  focusTopics = [],
  onChooseTopic,
  onRemoveProject,
  drafts = [],
  draftsByTrack = {},
  activeDraftId = null,
  onSelectDraft,
  onDeleteDraft,
  onSelectSession,
  onPrefetchSession,
  onNewSession,
  onArchiveSession,
  onSettleSession,
  onRestoreSession,
  onRenameSession,
  onMoveSessionToProject,
  onSnoozeSession,
  onDeleteSession,
  trackUsage,
  onOpenUsage,
  onOpenCommandPalette,
  onOpenSettings,
  onOpenKnowledgeGraph,
  knowledgeNodeCount = 0,
  collapsed: controlledCollapsed,
  onCollapsedChange,
}: {
  keybinds: KeybindConfig;
  trackContexts?: import("@/lib/track-context").TrackContext[];
  filterOpen: boolean;
  setFilterOpen: (open: boolean) => void;
  onTogglePin: (id: string) => void;
  sessions: StudySessionSummary[];
  agentIdsByTrack?: Record<string, AcpAgentId[]>;
  activeSessionId: string;
  projects?: ProjectSummary[];
  activeProjectId?: string | null;
  onSelectProject?: (id: string | null) => void;
  focusTopics?: string[];
  onChooseTopic?: (topic: string) => void;
  onAddProject?: (dirPath: string) => Promise<void>;
  onRemoveProject?: (id: string) => void;
  drafts?: UnsavedDraft[];
  draftsByTrack?: Record<string, string>;
  activeDraftId?: string | null;
  onSelectDraft?: (id: string) => void;
  onDeleteDraft?: (id: string) => void;
  onSelectSession: (id: string) => void;
  onPrefetchSession?: (id: string) => void;
  onNewSession: () => void;
  onArchiveSession: (id: string) => void;
  onSettleSession: (id: string) => void;
  onRestoreSession: (id: string) => void;
  onRenameSession: (id: string, title: string) => void;
  onMoveSessionToProject?: (id: string, projectId: string | undefined) => void;
  onSnoozeSession: (id: string, until: string) => void;
  onDeleteSession: (id: string) => void;
  trackUsage: UsageSnapshot;
  onOpenUsage: () => void;
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
  onOpenKnowledgeGraph?: () => void;
  knowledgeNodeCount?: number;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
}) {
  const [uncontrolledCollapsed, setUncontrolledCollapsed] = React.useState(false);
  const collapsed = controlledCollapsed !== undefined ? controlledCollapsed : uncontrolledCollapsed;
  const setCollapsed = React.useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === "function" ? next(collapsed) : next;
      if (controlledCollapsed === undefined) setUncontrolledCollapsed(resolved);
      onCollapsedChange?.(resolved);
    },
    [collapsed, controlledCollapsed, onCollapsedChange],
  );

  const sidebarState = useSidebarState({
    onCollapse: () => setCollapsed(true),
  });
  const {
    sidebarWidth,
    isResizing,
    willCollapse,
    trackQuery,
    setTrackQuery,
    archivedOpen,
    setArchivedOpen,
    settledOpen,
    setSettledOpen,
    snoozedOpen,
    setSnoozedOpen,
    renamingId,
    setRenamingId,
    renameValue,
    setRenameValue,
    startRename,
    snoozingSession,
    setSnoozingSession,
    snoozeMode,
    setSnoozeMode,
    snoozeAmount,
    setSnoozeAmount,
    snoozeUnit,
    setSnoozeUnit,
    snoozeDateTime,
    setSnoozeDateTime,
    startCustomSnooze,
    resolvedSnoozeDate,
  } = sidebarState;
  const mac = React.useSyncExternalStore(
    subscribePlatform, () => /Mac|iPhone|iPad/.test(navigator.platform), () => false,
  );
  const { isDesktop } = useDesktopPlatform();
  const reserveTrafficLights = useMacTrafficLightInset();
  const shortcut = (id: BuiltinShortcutAction) => {
    const combo = getEffectiveCombo(keybinds, id);
    if (!combo) return "";
    return formatCombo(combo).replace("⌘/Ctrl", mac ? "⌘" : "Ctrl").replace("Alt", mac ? "⌥" : "Alt").replaceAll(" + ", " ");
  };
  const [view, setView] = React.useState<"All" | "Unfinished" | "Recent">("All");
  const contextById = React.useMemo(() => new Map(trackContexts.map(t => [t.trackId, t])), [trackContexts]);
  const [cursor, setCursor] = React.useState(0);
  const [addProjectOpen, setAddProjectOpen] = React.useState(false);
  const filterToggle = React.useRef<HTMLButtonElement>(null);
  const closeFilter = () => {
    setFilterOpen(false);
    setView("All");
    setTrackQuery("");
    setCursor(0);
    filterToggle.current?.focus();
  };
  const createTrack = () => {
    if (filterOpen) closeFilter();
    onNewSession();
  };
  const selectTrack = (id: string) => {
    if (filterOpen) closeFilter();
    onSelectSession(id);
  };
  const activeTracks = sessions.filter((s) => !s.archived && !s.settled && !s.snoozedUntil);
  const archivedTracks = sessions.filter((s) => s.archived);
  const settledTracks = sessions.filter((s) => s.settled && !s.archived);
  const snoozedTracks = sessions.filter(
    (s) => s.snoozedUntil && Date.parse(s.snoozedUntil) > Date.now() && !s.archived && !s.settled,
  );

  const submitRename = () => {
    const title = renameValue.trim();
    if (renamingId && title) onRenameSession(renamingId, title);
    setRenamingId(null);
    setRenameValue("");
  };

  const submitCustomSnooze = () => {
    if (!snoozingSession || !resolvedSnoozeDate) return;
    onSnoozeSession(snoozingSession.id, resolvedSnoozeDate.toISOString());
    setSnoozingSession(null);
  };

  if (collapsed) return null;

  return (
    <>
      <aside
        style={{ width: `${sidebarWidth}px` }}
        className={cn(
          "relative flex h-full shrink-0 flex-col border-r border-line bg-sidebar",
          !isResizing && "transition-[width,opacity] duration-150",
          willCollapse && "opacity-55",
        )}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          tabIndex={0}
          aria-valuenow={sidebarWidth}
          aria-valuemin={sidebarState.minimumWidth}
          aria-valuemax={sidebarState.maximumWidth}
          onKeyDown={sidebarState.resizeWithKeyboard}
          title="Drag to resize or pull left to collapse (double-click to reset)"
          onPointerDown={(e) => sidebarState.startResize(e)}
          onDoubleClick={sidebarState.resetSidebarWidth}
          className={cn(
            "absolute top-0 -right-[3px] bottom-0 z-20 w-[6px] cursor-col-resize transition-colors",
            willCollapse ? "bg-danger/70" : isResizing ? "bg-brand/60" : "hover:bg-brand/35",
          )}
        />
        <div
          onDoubleClick={handleTitlebarDoubleClick}
          className={cn(
            "flex h-12 shrink-0 items-center justify-between px-3",
            isDesktop && "app-drag-region",
            reserveTrafficLights && "pl-[92px]",
          )}
        >
          {!reserveTrafficLights && (
            <button
              type="button"
              onClick={createTrack}
              className="flex min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-sidebar-hover"
              title="Open a new track"
            >
              <img src="/brand/mark-light.svg" alt="" className="h-5 w-5 shrink-0 dark:hidden" />
              <img src="/brand/mark-dark.svg" alt="" className="hidden h-5 w-5 shrink-0 dark:block" />
              <span className="truncate text-[14px] font-[680] tracking-[-0.055em] text-ink">mellon</span>
            </button>
          )}
          <div className={cn("flex items-center", !reserveTrafficLights && "ml-auto")}>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="rounded-md p-1.5 text-dim transition-colors hover:bg-sidebar-hover hover:text-ink"
              aria-label="Collapse sidebar"
              title={`Collapse sidebar ${shortcut("toggleSidebar")}`}
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mx-2 mb-2 flex h-10 shrink-0 items-center gap-0.5 border-b border-line pb-2">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title={`Search (${shortcut("commandPalette")})`}
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-[13px] text-dim transition-colors hover:bg-sidebar-hover hover:text-ink"
          >
            <Search className="size-4 shrink-0" />
            <span className="truncate">Search</span>
          </button>
          <button
            type="button"
            ref={filterToggle}
            aria-label="Filter tracks"
            aria-expanded={filterOpen}
            title={`Filter tracks by title, project, agent or draft (${shortcut("filterTracks")})`}
            onClick={() => (filterOpen ? closeFilter() : setFilterOpen(true))}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-dim transition-colors hover:bg-sidebar-hover hover:text-ink aria-expanded:bg-brand-soft aria-expanded:text-brand"
          >
            <ListFilter className="size-4" />
          </button>
          {onAddProject && (
            <TooltipProvider delay={250}>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={() => setAddProjectOpen(true)}
                      aria-label="Link local project folder"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-dim transition-colors hover:bg-sidebar-hover hover:text-ink"
                    >
                      <FolderPlus className="size-4" />
                    </button>
                  }
                />
                <TooltipContent side="bottom" align="end" className="max-w-[230px] flex-col items-start gap-0.5 py-2 leading-snug">
                  <span className="font-medium">Link a local folder</span>
                  <span className="text-[11px] opacity-80">
                    Auto-loads AGENTS.md, CLAUDE.md, and .agents/skills into study tracks.
                  </span>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
          <button
            type="button"
            onClick={createTrack}
            data-tour="track"
            aria-label="New track"
            title={`New track (${shortcut("newTrack")})`}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-dim transition-colors hover:bg-sidebar-hover hover:text-ink"
          >
            <SquarePen className="size-4" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col px-2 py-2">
          {drafts.length > 0 && (
            <div className="mb-3 max-h-[24%] shrink-0 space-y-1.5 overflow-y-auto">
              {drafts.map((draft) => {
                const isActiveDraft = activeDraftId === draft.id && !activeSessionId;
                return (
                  <div
                    key={draft.id}
                    className={cn(
                      "group relative rounded-md border px-2.5 py-2 transition-colors",
                      isActiveDraft
                        ? "border-brand/40 bg-sidebar-accent"
                        : "border-line bg-panel hover:border-line-strong hover:bg-sidebar-hover/70",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectDraft?.(draft.id)}
                      className="block w-full text-left"
                    >
                      <div className="flex items-center gap-1.5 pr-5 text-[11px] text-dim">
                        <SquarePen className="h-3 w-3 shrink-0 text-brand" />
                        <span className="font-medium text-dim">Unsaved draft</span>
                        {ACP_AGENTS[draft.agentId]?.shortLabel && (
                          <span className="truncate font-mono text-[10px] text-dim">
                            · {ACP_AGENTS[draft.agentId].shortLabel}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 break-words text-[13px] font-medium leading-snug text-ink">
                        {draft.text}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteDraft?.(draft.id);
                      }}
                      className="absolute right-1.5 top-1.5 rounded p-0.5 text-dim opacity-0 transition-opacity hover:bg-panel hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                      aria-label="Discard draft"
                      title="Discard draft"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {onChooseTopic && focusTopics.length > 0 && (
            <details className="mb-2 max-h-[24%] shrink-0 overflow-y-auto text-xs text-dim">
              <summary className="cursor-pointer rounded-md px-2 py-1.5 font-medium hover:bg-sidebar-hover hover:text-ink">
                Focus topics
              </summary>
              {focusTopics.map(topic => (
                <button type="button" key={topic} title={topic} onClick={() => onChooseTopic(topic)}
                  className="block w-full truncate rounded-md py-1.5 pl-5 pr-2 text-left hover:bg-sidebar-hover hover:text-ink">
                  {topic}
                </button>
              ))}
            </details>
          )}
          {projects.length > 0 && (
            <div className="mb-2 max-h-[32%] shrink-0 overflow-y-auto">
              <ProjectSwitcher
                projects={projects}
                activeProjectId={activeProjectId}
                activeTracks={activeTracks}
                onSelectProject={onSelectProject}
                onOpenAddProject={onAddProject ? () => setAddProjectOpen(true) : undefined}
                onRemoveProject={onRemoveProject}
              />
            </div>
          )}

          {(() => {
            const activeProjObj = projects.find((p) => p.id === activeProjectId) ?? null;
            const baseTracks = activeProjObj
              ? activeTracks.filter((t) => t.projectId === activeProjObj.id)
              : activeTracks;
            const q = trackQuery.trim().toLowerCase();
            const terms = q.split(/\s+/);
            const names = new Map(projects.map(p => [p.id, p.name]));
            const visibleTracks = baseTracks.filter(t => {
              const context = contextById.get(t.id);
              if (view === "Unfinished" && !context?.unfinished) return false;
              if (!q) return true;
              const fields = [t.title, ACP_AGENTS[t.agentId]?.shortLabel, names.get(t.projectId ?? ""),
                context?.search, draftsByTrack[t.id], t.pinned ? "pinned" : ""].join(" ").toLowerCase();
              return terms.every(term => fields.includes(term));
            });
            if (view === "Recent") {
              visibleTracks.sort((a,b) => (contextById.get(b.id)?.at ?? 0) - (contextById.get(a.id)?.at ?? 0));
              visibleTracks.splice(10);
            }
            const index = Math.min(cursor, visibleTracks.length - 1);
            return (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex h-7 shrink-0 items-center gap-1 px-1">
                  <p className="mr-auto truncate pl-1 text-xs font-medium text-dim">
                    {activeProjObj ? activeProjObj.name : "Tracks"}
                  </p>
                  {activeProjObj && (
                    <button type="button" onClick={() => onSelectProject?.(null)}
                      className="shrink-0 text-[11px] text-dim hover:text-ink">Show all</button>
                  )}
                </div>
                {filterOpen && (
                  <>
                  <div className="flex gap-1 py-1">
                    {(["All", "Unfinished", "Recent"] as const).map(label => (
                      <button key={label} type="button" aria-pressed={view === label}
                        className="rounded-md px-1.5 py-1 text-xs text-dim hover:bg-sidebar-hover aria-pressed:bg-sidebar-accent aria-pressed:text-ink"
                        onClick={() => { setView(label); setCursor(0); }}>{label}</button>
                    ))}
                  </div>
                  <TrackSearchFilter value={trackQuery} resultCount={visibleTracks.length}
                    onClose={closeFilter}
                    onChange={value => { setTrackQuery(value); setCursor(0); }}
                    onStep={step => {
                      const count = visibleTracks.length;
                      if (count) setCursor((index + step + count) % count);
                    }}
                    onPick={() => { if (visibleTracks[index]) selectTrack(visibleTracks[index].id); }}
                  />
                  </>
                )}
                <TrackTree
                  tracks={visibleTracks}
                  agentIdsByTrack={agentIdsByTrack}
                  highlightedIndex={filterOpen ? index : -1}
                  onTogglePin={onTogglePin}
                  activeSessionId={activeSessionId}
                  projects={projects}
                  draftsByTrack={draftsByTrack}
                  showProjectName={!activeProjObj}
                  emptyLabel={
                    q || view !== "All"
                      ? "No tracks match this filter"
                      : activeProjObj
                        ? "No tracks in this project yet"
                        : "No tracks yet"
                  }
                  onSelectSession={selectTrack}
                  onPrefetchSession={onPrefetchSession}
                  onStartRename={startRename}
                  onStartCustomSnooze={startCustomSnooze}
                  onArchiveSession={onArchiveSession}
                  onSettleSession={onSettleSession}
                  onSnoozeSession={onSnoozeSession}
                  onMoveSessionToProject={onMoveSessionToProject}
                  onDeleteSession={onDeleteSession}
                />
              </div>
            );
          })()}
        </div>

        <StoredTracksSections
          snoozedTracks={snoozedTracks}
          archivedTracks={archivedTracks}
          settledTracks={settledTracks}
          snoozedOpen={snoozedOpen}
          setSnoozedOpen={setSnoozedOpen}
          archivedOpen={archivedOpen}
          setArchivedOpen={setArchivedOpen}
          settledOpen={settledOpen}
          setSettledOpen={setSettledOpen}
          onRestoreSession={onRestoreSession}
          startRename={startRename}
          startCustomSnooze={startCustomSnooze}
        />

        <div className="border-t border-line p-1.5">
          <div className="flex items-center justify-center gap-1">
            {onOpenKnowledgeGraph && (
              <button
                type="button"
                onClick={onOpenKnowledgeGraph}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-md px-1.5 text-dim transition-colors hover:bg-sidebar-hover hover:text-ink"
                title={`Knowledge Graph${knowledgeNodeCount > 0 ? ` · ${knowledgeNodeCount} concepts` : ""}`}
              >
                <Share2 className="h-[18px] w-[18px] text-brand" strokeWidth={1.75} aria-hidden />
                <span className="sr-only">Open knowledge graph</span>
                {knowledgeNodeCount > 0 && (
                  <span className="font-mono text-[10px] tabular-nums text-dim">
                    {knowledgeNodeCount > 99 ? "99+" : knowledgeNodeCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenUsage}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-dim transition-colors hover:bg-sidebar-hover hover:text-ink"
              aria-label="Open token usage"
              title={`Usage · ${formatTokens(trackUsage.totalTokens)} tokens${shortcut("openUsage") ? ` (${shortcut("openUsage")})` : ""}`}
            >
              <ChartColumn className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="order-first mr-auto inline-flex h-8 items-center gap-2 px-2 text-[13px] rounded-md text-dim transition-colors hover:bg-sidebar-hover hover:text-ink"
              aria-label="Open settings"
              title={shortcut("openSettings") ? `Settings (${shortcut("openSettings")})` : "Settings"}
            >
              <Settings className="h-4 w-4" /> Settings
            </button>
          </div>
        </div>
      </aside>

      <RenameDialog
        renamingId={renamingId}
        renameValue={renameValue}
        setRenameValue={setRenameValue}
        onClose={() => {
          setRenamingId(null);
          setRenameValue("");
        }}
        onSubmit={submitRename}
      />

      <SnoozeDialog
        snoozingSession={snoozingSession}
        snoozeMode={snoozeMode}
        setSnoozeMode={setSnoozeMode}
        snoozeAmount={snoozeAmount}
        setSnoozeAmount={setSnoozeAmount}
        snoozeUnit={snoozeUnit}
        setSnoozeUnit={setSnoozeUnit}
        snoozeDateTime={snoozeDateTime}
        setSnoozeDateTime={setSnoozeDateTime}
        resolvedSnoozeDate={resolvedSnoozeDate}
        onClose={() => setSnoozingSession(null)}
        onSubmit={submitCustomSnooze}
      />

      <AddProjectDialog
        open={addProjectOpen}
        onOpenChange={setAddProjectOpen}
        onAddProject={onAddProject ?? (async () => undefined)}
      />
    </>
  );
}
