"use client";

import * as React from "react";
import { PanelLeftClose, Search, Settings, Gauge, Network, SquarePen, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ACP_AGENTS, type AcpAgentId, type UsageSnapshot } from "@/lib/acp/protocol";
import type { ProjectSummary } from "@/lib/projects";
import { formatTokens } from "@/components/harness/UsageDialog";
import { ProjectSwitcher } from "@/components/harness/sidebar/ProjectSwitcher";
import { TrackSearchFilter } from "@/components/harness/sidebar/TrackSearchFilter";
import { TrackTree } from "@/components/harness/sidebar/TrackTree";
import { RenameDialog, SnoozeDialog } from "@/components/harness/sidebar/SidebarDialogs";
import { StoredTracksSections } from "@/components/harness/sidebar/StoredTracksSections";
import { useSidebarState } from "@/components/harness/sidebar/useSidebarState";

export interface StudySessionSummary {
  id: string;
  title: string;
  agentId: AcpAgentId;
  updatedAt: string;
  archived?: boolean;
  settled?: boolean;
  snoozedUntil?: string;
  projectId?: string;
}

export interface UnsavedDraft {
  id: string;
  text: string;
  agentId: AcpAgentId;
  updatedAt: string;
}

export function SidebarNav({
  sessions,
  activeSessionId,
  projects = [],
  activeProjectId = null,
  onSelectProject,
  onAddProject,
  onRemoveProject,
  drafts = [],
  draftsByTrack = {},
  activeDraftId = null,
  onSelectDraft,
  onDeleteDraft,
  onSelectSession,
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
  sessions: StudySessionSummary[];
  activeSessionId: string;
  projects?: ProjectSummary[];
  activeProjectId?: string | null;
  onSelectProject?: (id: string | null) => void;
  onAddProject?: (dirPath: string) => Promise<void>;
  onRemoveProject?: (id: string) => void;
  drafts?: UnsavedDraft[];
  draftsByTrack?: Record<string, string>;
  activeDraftId?: string | null;
  onSelectDraft?: (id: string) => void;
  onDeleteDraft?: (id: string) => void;
  onSelectSession: (id: string) => void;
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

  const sidebarState = useSidebarState();
  const {
    sidebarWidth,
    isResizing,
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

  // Fully hidden when collapsed (T3 Code style); the header exposes the reopen toggle.
  if (collapsed) return null;

  return (
    <>
      <aside
        style={{ width: `${sidebarWidth}px` }}
        className={cn(
          "relative flex h-dvh shrink-0 flex-col border-r border-line bg-[var(--sidebar)]",
          !isResizing && "transition-[width] duration-150",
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
          title="Drag to resize sidebar (double-click to reset)"
          onPointerDown={(e) => sidebarState.startResize(e)}
          onDoubleClick={sidebarState.resetSidebarWidth}
          className={cn(
            "absolute top-0 -right-[3px] bottom-0 z-20 w-[6px] cursor-col-resize transition-colors",
            isResizing ? "bg-brand/60" : "hover:bg-brand/35",
          )}
        />
        {/* Workspace header */}
        <div className={cn("flex h-12 shrink-0 items-center", "justify-between px-3")}>
          <button
            type="button"
            onClick={onNewSession}
            className="flex min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-panel-2"
            title="Open a new track"
          >
            <img src="/brand/app-icon.png" alt="" className="h-5 w-5 shrink-0 rounded-[5px]" />
            <span className="truncate text-[13px] font-semibold tracking-tight text-ink">Mellon</span>
          </button>
          <div className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Collapse sidebar"
              title="Collapse sidebar (⌘B)"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Primary actions */}
        <div className="mx-2 mb-2 space-y-0.5 border-b border-line pb-2">
          <button
            type="button"
            onClick={onNewSession}
            className="flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-[13px] font-medium text-ink hover:bg-panel-2"
          >
            <SquarePen className="size-4 text-dim" /> New track
          </button>
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-keyshortcuts="Control+k Meta+k"
            className="flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-ink hover:bg-panel-2"
          >
            <Search className="size-4 text-dim" /> Search
            <kbd
              aria-hidden
              className="ml-auto rounded border border-line bg-canvas px-1.5 font-mono text-[11px] text-dim"
            >
              ⌘ / Ctrl K
            </kbd>
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col px-2 py-2">
          {drafts.length > 0 && (
            <div className="mb-3 space-y-1.5">
              {drafts.map((draft) => {
                const isActiveDraft = activeDraftId === draft.id && !activeSessionId;
                return (
                  <div
                    key={draft.id}
                    className={cn(
                      "group relative rounded-md border px-2.5 py-2 transition-colors",
                      isActiveDraft
                        ? "border-line-strong bg-panel-2"
                        : "border-line bg-panel hover:border-line-strong hover:bg-panel-2/70",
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
                        <span className="truncate font-mono text-[10px] text-dim/70">
                          · {ACP_AGENTS[draft.agentId].shortLabel}
                        </span>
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
          <div className="mb-2 shrink-0">
            <ProjectSwitcher
              projects={projects}
              activeProjectId={activeProjectId}
              activeTracks={activeTracks}
              onSelectProject={onSelectProject}
              onAddProject={onAddProject}
              onRemoveProject={onRemoveProject}
            />
          </div>

          {(() => {
            const activeProjObj = projects.find((p) => p.id === activeProjectId) ?? null;
            const baseTracks = activeProjObj
              ? activeTracks.filter((t) => t.projectId === activeProjObj.id)
              : activeTracks;
            const q = trackQuery.trim().toLowerCase();
            const visibleTracks = q
              ? baseTracks.filter((t) => {
                  const projName = projects.find((p) => p.id === t.projectId)?.name ?? "";
                  return (
                    t.title.toLowerCase().includes(q) ||
                    ACP_AGENTS[t.agentId].shortLabel.toLowerCase().includes(q) ||
                    projName.toLowerCase().includes(q)
                  );
                })
              : baseTracks;
            return (
              <div className="mt-1 flex min-h-0 flex-1 flex-col">
                <div className="flex items-center justify-between px-2 pb-1.5">
                  <p className="truncate text-[11px] font-medium text-dim">
                    {activeProjObj ? `${activeProjObj.name} · Tracks` : "Tracks"}
                  </p>
                  {activeProjObj && (
                    <button
                      type="button"
                      onClick={() => onSelectProject?.(null)}
                      className="shrink-0 text-[10.5px] text-dim transition-colors hover:text-ink"
                    >
                      Show all
                    </button>
                  )}
                </div>
                {(baseTracks.length > 0 || trackQuery) && (
                  <div className="mb-1.5 px-1">
                    <TrackSearchFilter
                      value={trackQuery}
                      onChange={setTrackQuery}
                      resultCount={visibleTracks.length}
                      totalCount={baseTracks.length}
                    />
                  </div>
                )}
                <TrackTree
                  tracks={visibleTracks}
                  activeSessionId={activeSessionId}
                  projects={projects}
                  draftsByTrack={draftsByTrack}
                  showProjectName={!activeProjObj}
                  emptyLabel={
                    q
                      ? "No tracks match this filter"
                      : activeProjObj
                        ? "No tracks in this project yet"
                        : "No tracks yet"
                  }
                  onSelectSession={onSelectSession}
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

        {/* Stored tracks stay separate from the active list and above Context. */}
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

        {/* Compact utility rail — secondary tools live behind Cmd/Ctrl+K */}
        <div className="border-t border-line p-1.5">
          <div className="flex items-center justify-center gap-1">
            {onOpenKnowledgeGraph && (
              <button
                type="button"
                onClick={onOpenKnowledgeGraph}
                className="relative inline-flex h-8 w-8 items-center justify-center rounded-md text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                aria-label="Open knowledge graph"
                title={`Knowledge Graph${knowledgeNodeCount > 0 ? ` · ${knowledgeNodeCount} concepts` : ""} (⌘/Ctrl+K)`}
              >
                <Network className="h-4 w-4 text-brand" />
                {knowledgeNodeCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 font-mono text-[8.5px] tabular-nums text-dim">
                    {knowledgeNodeCount > 99 ? "99+" : knowledgeNodeCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenUsage}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Open token usage"
              title={`Usage · ${formatTokens(trackUsage.totalTokens)} tokens (⌘/Ctrl+K)`}
            >
              <Gauge className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="order-first mr-auto inline-flex h-8 items-center gap-2 px-2 text-[13px] rounded-md text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Open settings"
              title="Settings (⌘/Ctrl+,)"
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
    </>
  );
}
