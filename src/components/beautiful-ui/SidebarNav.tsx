"use client";

import * as React from "react";
import { Menu } from "@base-ui/react/menu";
import {
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  Command,
  Settings,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Trash2,
  MoreHorizontal,
  Pencil,
  Gauge,
  SquarePen,
  X,
  Clock3,
  CalendarClock,
  Folder,
  FolderPlus,
  ArrowUp,
  Home,
  Network,
  Search,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AgentAvatar } from "./AgentAvatar";
import { cn } from "@/lib/utils";
import {
  ACP_AGENTS,
  type AcpAgentId,
  type UsageSnapshot,
} from "@/lib/acp/protocol";
import type { ProjectSummary } from "@/lib/projects";
import { formatTokens } from "@/components/harness/UsageDialog";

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
  onOpenSnoozed,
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
  onOpenSnoozed?: () => void;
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
  const [sidebarWidth, setSidebarWidth] = React.useState(264);
  const [isResizing, setIsResizing] = React.useState(false);
  const sidebarWidthRef = React.useRef(264);

  React.useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem("mellon-sidebar-width:v1"));
      if (Number.isFinite(saved) && saved >= 200 && saved <= 480) {
        setSidebarWidth(saved);
        sidebarWidthRef.current = saved;
      }
    } catch {
      // ignore
    }
  }, []);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (collapsed) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidthRef.current;
    setIsResizing(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (moveEvent: PointerEvent) => {
      const next = Math.min(480, Math.max(200, Math.round(startWidth + (moveEvent.clientX - startX))));
      sidebarWidthRef.current = next;
      setSidebarWidth(next);
    };

    const onUp = () => {
      setIsResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      try {
        window.localStorage.setItem("mellon-sidebar-width:v1", String(sidebarWidthRef.current));
      } catch {
        // ignore
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const resetSidebarWidth = () => {
    sidebarWidthRef.current = 264;
    setSidebarWidth(264);
    try {
      window.localStorage.setItem("mellon-sidebar-width:v1", "264");
    } catch {
      // ignore
    }
  };
  const [trackMenu, setTrackMenu] = React.useState<string | null>(null);
  const [archivedOpen, setArchivedOpen] = React.useState(false);
  const [settledOpen, setSettledOpen] = React.useState(false);
  const [snoozedOpen, setSnoozedOpen] = React.useState(false);
  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameValue, setRenameValue] = React.useState("");
  const [snoozingSession, setSnoozingSession] = React.useState<StudySessionSummary | null>(null);
  const [snoozeMode, setSnoozeMode] = React.useState<"duration" | "datetime">("duration");
  const [snoozeAmount, setSnoozeAmount] = React.useState("30");
  const [snoozeUnit, setSnoozeUnit] = React.useState<"minutes" | "hours" | "days">("minutes");
  const [snoozeDateTime, setSnoozeDateTime] = React.useState("");
  const [addProjectOpen, setAddProjectOpen] = React.useState(false);
  const [projectPathInput, setProjectPathInput] = React.useState("");
  const [projectError, setProjectError] = React.useState("");
  const [addingProject, setAddingProject] = React.useState(false);
  const [browsing, setBrowsing] = React.useState(false);
  const [browseParent, setBrowseParent] = React.useState<string | null>(null);
  const [browseHome, setBrowseHome] = React.useState<string>("~");
  const [browseShowHidden, setBrowseShowHidden] = React.useState(false);
  const [browseFilter, setBrowseFilter] = React.useState("");
  const [creatingFolder, setCreatingFolder] = React.useState(false);
  const [newFolderName, setNewFolderName] = React.useState("");
  const [browseDirs, setBrowseDirs] = React.useState<
    Array<{ name: string; path: string; hasAgentsOrGit: boolean; hasSkills: boolean }>
  >([]);

  const loadDirectory = React.useCallback(
    async (targetPath: string, showHidden = browseShowHidden) => {
      setBrowsing(true);
      setProjectError("");
      try {
        const res = await fetch("/api/projects/browse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: targetPath, showHidden }),
        });
        const data = (await res.json().catch(() => null)) as {
          currentPath?: string;
          homePath?: string;
          parentPath?: string | null;
          directories?: Array<{
            name: string;
            path: string;
            hasAgentsOrGit: boolean;
            hasSkills: boolean;
          }>;
          error?: string;
        } | null;
        if (!res.ok || !data?.currentPath) {
          throw new Error(data?.error || "Could not open folder.");
        }
        setProjectPathInput(data.currentPath);
        setBrowseParent(data.parentPath ?? null);
        if (data.homePath) setBrowseHome(data.homePath);
        setBrowseDirs(Array.isArray(data.directories) ? data.directories : []);
        setBrowseFilter("");
      } catch (err) {
        setProjectError(err instanceof Error ? err.message : "Could not open folder.");
      } finally {
        setBrowsing(false);
      }
    },
    [browseShowHidden],
  );

  React.useEffect(() => {
    if (!addProjectOpen) return;
    void loadDirectory(projectPathInput || "~", browseShowHidden);
    // Only re-run when opening the dialog or toggling hidden files
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addProjectOpen, browseShowHidden]);

  const filteredBrowseDirs = React.useMemo(() => {
    const q = browseFilter.trim().toLowerCase();
    if (!q) return browseDirs;
    return browseDirs.filter((d) => d.name.toLowerCase().includes(q));
  }, [browseDirs, browseFilter]);

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setBrowsing(true);
    setProjectError("");
    try {
      const res = await fetch("/api/projects/mkdir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parentPath: projectPathInput || browseHome, name: trimmed }),
      });
      const data = (await res.json().catch(() => null)) as {
        path?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.path) {
        throw new Error(data?.error || "Could not create folder.");
      }
      setNewFolderName("");
      setCreatingFolder(false);
      await loadDirectory(data.path);
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : "Could not create folder.");
      setBrowsing(false);
    }
  };

  const submitAddProject = async (pathOverride?: string) => {
    const trimmed = (pathOverride ?? projectPathInput).trim();
    if (!trimmed || !onAddProject) return;
    setAddingProject(true);
    setProjectError("");
    try {
      await onAddProject(trimmed);
      setProjectPathInput("");
      setBrowseFilter("");
      setAddProjectOpen(false);
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : "Could not add project.");
    } finally {
      setAddingProject(false);
    }
  };

  const activeTracks = sessions.filter((s) => !s.archived && !s.settled && !s.snoozedUntil);
  const archivedTracks = sessions.filter((s) => s.archived);
  const settledTracks = sessions.filter((s) => s.settled && !s.archived);
  const snoozedTracks = sessions.filter((s) =>
    s.snoozedUntil && Date.parse(s.snoozedUntil) > Date.now() && !s.archived && !s.settled,
  );

  const startRename = (session: StudySessionSummary) => {
    setTrackMenu(null);
    setRenamingId(session.id);
    setRenameValue(session.title);
  };
  const submitRename = () => {
    const title = renameValue.trim();
    if (renamingId && title) onRenameSession(renamingId, title);
    setRenamingId(null);
    setRenameValue("");
  };

  const formatLocalDateTimeInput = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  const startCustomSnooze = (session: StudySessionSummary) => {
    setTrackMenu(null);
    setSnoozingSession(session);
    setSnoozeMode("duration");
    setSnoozeAmount("30");
    setSnoozeUnit("minutes");
    setSnoozeDateTime(formatLocalDateTimeInput(new Date(Date.now() + 60 * 60 * 1000)));
  };

  const resolvedSnoozeDate = React.useMemo(() => {
    if (!snoozingSession) return null;
    if (snoozeMode === "duration") {
      const amount = Number(snoozeAmount);
      if (!Number.isFinite(amount) || amount <= 0) return null;
      const multiplier =
        snoozeUnit === "minutes"
          ? 60 * 1000
          : snoozeUnit === "hours"
            ? 60 * 60 * 1000
            : 24 * 60 * 60 * 1000;
      return new Date(Date.now() + Math.round(amount * multiplier));
    }
    if (!snoozeDateTime) return null;
    const parsed = new Date(snoozeDateTime);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) return null;
    return parsed;
  }, [snoozingSession, snoozeMode, snoozeAmount, snoozeUnit, snoozeDateTime]);

  const submitCustomSnooze = () => {
    if (!snoozingSession || !resolvedSnoozeDate) return;
    onSnoozeSession(snoozingSession.id, resolvedSnoozeDate.toISOString());
    setSnoozingSession(null);
  };

  return (
    <>
      <aside
      style={collapsed ? undefined : { width: `${sidebarWidth}px` }}
      className={cn(
        "relative flex h-screen shrink-0 flex-col border-r border-line bg-[var(--sidebar)]",
        !isResizing && "transition-[width] duration-150",
        collapsed && "w-[52px]",
      )}
    >
      {!collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          title="Drag to resize sidebar (double-click to reset)"
          onPointerDown={startResize}
          onDoubleClick={resetSidebarWidth}
          className={cn(
            "absolute top-0 -right-[3px] bottom-0 z-20 w-[6px] cursor-col-resize transition-colors",
            isResizing ? "bg-brand/60" : "hover:bg-brand/35",
          )}
        />
      )}
      {/* Workspace header */}
      <div
        className={cn(
          "flex h-14 items-center border-b border-line",
          collapsed ? "justify-center px-2" : "justify-between px-3",
        )}
      >
        {!collapsed && (
          <button
            type="button"
            onClick={onNewSession}
            className="flex min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-panel-2"
            title="Open a new track"
          >
            <img
              src="/brand/app-icon.png"
              alt="Mellon"
              className="h-5 w-5 shrink-0 rounded-[5px]"
            />
            <span className="truncate text-[13px] font-semibold tracking-tight text-ink">
              Mellon
            </span>
          </button>
        )}
        <div className={cn("flex items-center gap-0.5", !collapsed && "ml-auto")}>
          {!collapsed && (
            <button
              type="button"
              onClick={onNewSession}
              className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Open new track"
              title="New track"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar (⌘B)" : "Collapse sidebar (⌘B)"}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Primary actions */}
      <div className={cn("p-2", collapsed ? "flex flex-col items-center gap-1" : "space-y-0.5")}>
        {!collapsed ? (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[13px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            <span className="inline-flex items-center gap-2">
              <Command className="h-3.5 w-3.5" />
              Commands
            </span>
            <kbd className="font-mono text-[10px] text-dim">⌘K</kbd>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={onNewSession}
              className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Open new track"
              title="New track"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Open commands"
              title="Commands (⌘K)"
            >
              <Command className="h-4 w-4" />
            </button>
            {snoozedTracks.length > 0 && onOpenSnoozed && (
              <button
                type="button"
                onClick={onOpenSnoozed}
                className="relative rounded-md p-1.5 text-brand transition-colors hover:bg-panel-2"
                aria-label={`Snoozed tracks (${snoozedTracks.length})`}
                title={`Snoozed tracks (${snoozedTracks.length})`}
              >
                <Clock3 className="h-4 w-4" />
                <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand px-1 font-mono text-[9px] font-medium tabular-nums text-brand-contrast">
                  {snoozedTracks.length}
                </span>
              </button>
            )}
          </>
        )}
      </div>

      {/* Active tracks */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {!collapsed ? (
          <>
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
            {/* Projects */}
            <div className="mb-3">
              <div className="flex items-center justify-between px-2 pb-1">
                <p className="text-[11px] font-medium text-dim">Projects</p>
                {onAddProject && (
                  <button
                    type="button"
                    onClick={() => {
                      setProjectError("");
                      setAddProjectOpen(true);
                    }}
                    className="rounded p-0.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                    aria-label="Add project"
                    title="Add project folder"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="space-y-0.5">
                {projects.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setProjectError("");
                      setAddProjectOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-dim/80 transition-colors hover:bg-panel-2 hover:text-ink"
                  >
                    <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Add project…</span>
                  </button>
                ) : (
                  projects.map((proj) => {
                    const isActive = activeProjectId === proj.id;
                    const trackCount = activeTracks.filter((t) => t.projectId === proj.id).length;
                    return (
                      <div key={proj.id} className="group relative flex items-center">
                        <button
                          type="button"
                          onClick={() => onSelectProject?.(isActive ? null : proj.id)}
                          title={proj.path}
                          className={cn(
                            "relative flex w-full items-center gap-2 rounded-md py-2 pl-2.5 pr-7 text-left text-[13px] transition-colors",
                            isActive
                              ? "bg-panel-2 font-medium text-ink"
                              : "text-dim hover:bg-panel-2/60 hover:text-ink",
                          )}
                        >
                          {isActive && (
                            <span
                              aria-hidden
                              className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-brand"
                            />
                          )}
                          <Folder className={cn("h-3.5 w-3.5 shrink-0", isActive ? "text-brand" : "text-dim")} />
                          <span className="min-w-0 flex-1 truncate">{proj.name}</span>
                          {trackCount > 0 && (
                            <span className="shrink-0 font-mono text-[10.5px] text-dim/80 group-hover:opacity-0">
                              {trackCount}
                            </span>
                          )}
                        </button>
                        {onRemoveProject && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveProject(proj.id);
                            }}
                            className="absolute right-1 rounded p-0.5 text-dim opacity-0 transition-opacity hover:bg-panel hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                            aria-label={`Remove ${proj.name}`}
                            title="Remove project"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {(() => {
              const activeProjObj = projects.find((p) => p.id === activeProjectId) ?? null;
              const visibleTracks = activeProjObj
                ? activeTracks.filter((t) => t.projectId === activeProjObj.id)
                : activeTracks;
              return (
                <>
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
                  <div className="space-y-1">
                    {visibleTracks.length === 0 && (
                      <p className="px-2 py-2 text-[12px] text-dim/70">
                        {activeProjObj ? "No tracks in this project yet" : "No tracks yet"}
                      </p>
                    )}
                    {visibleTracks.map((s) => {
                      const active = activeSessionId === s.id;
                      const projName = projects.find((p) => p.id === s.projectId)?.name;
                      return (
                        <div key={s.id} className="group relative">
                          <button
                            type="button"
                            onClick={() => onSelectSession(s.id)}
                            className={cn(
                              "relative flex w-full flex-col items-start rounded-lg py-2.5 pl-3 pr-8 text-left transition-colors",
                              active
                                ? "bg-panel-2 text-ink"
                                : "text-dim hover:bg-panel-2/60 hover:text-ink",
                            )}
                          >
                            {active && (
                              <span
                                aria-hidden
                                className="absolute top-2 bottom-2 left-0 w-[2px] rounded-full bg-brand"
                              />
                            )}
                            <span className={cn("w-full truncate text-[13.5px] leading-snug", active && "font-medium")}>
                              {s.title}
                            </span>
                            <span className="mt-0.5 flex w-full items-center gap-1.5 font-mono text-[10px] text-dim/80">
                              <span>{ACP_AGENTS[s.agentId].shortLabel}</span>
                              {projName && !activeProjObj && (
                                <>
                                  <span>·</span>
                                  <span className="truncate">{projName}</span>
                                </>
                              )}
                              {Boolean(draftsByTrack[s.id]?.trim()) && (
                                <span className="ml-auto shrink-0 text-brand">draft</span>
                              )}
                            </span>
                          </button>
                          <Menu.Root
                            open={trackMenu === s.id}
                            onOpenChange={(open) => setTrackMenu(open ? s.id : null)}
                          >
                            <Menu.Trigger
                              onClick={(e) => e.stopPropagation()}
                              className={cn(
                                "absolute top-2.5 right-1.5 shrink-0 rounded p-1 opacity-0 transition-opacity hover:bg-panel focus-visible:opacity-100 group-hover:opacity-100",
                                trackMenu === s.id && "bg-panel opacity-100",
                              )}
                              aria-label="Track actions"
                            >
                              <MoreHorizontal className="h-3.5 w-3.5 text-dim" />
                            </Menu.Trigger>
                            <Menu.Portal>
                              <Menu.Positioner side="right" align="start" sideOffset={6} className="z-50">
                                <Menu.Popup className="w-48 rounded-md border border-line bg-panel py-1 text-[12px] text-ink shadow-xl outline-none transition-[opacity,transform] duration-120 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0">
                                  <Menu.Item
                                    onClick={() => startRename(s)}
                                    className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-panel-2"
                                  >
                                    <Pencil className="h-3.5 w-3.5 text-dim" />
                                    <span>Rename</span>
                                  </Menu.Item>
                                  {onMoveSessionToProject && projects.length > 0 && (
                                    <>
                                      <Menu.Separator className="my-1 border-t border-line" />
                                      <p className="px-2.5 pt-1 pb-1 text-[10.5px] font-medium text-dim">
                                        Project
                                      </p>
                                      {projects.map((p) => {
                                        const inProj = s.projectId === p.id;
                                        return (
                                          <Menu.Item
                                            key={p.id}
                                            onClick={() =>
                                              onMoveSessionToProject(s.id, inProj ? undefined : p.id)
                                            }
                                            className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-panel-2"
                                          >
                                            <Folder
                                              className={cn(
                                                "h-3.5 w-3.5 shrink-0",
                                                inProj ? "text-brand" : "text-dim",
                                              )}
                                            />
                                            <span
                                              className={cn(
                                                "min-w-0 flex-1 truncate",
                                                inProj && "font-medium text-ink",
                                              )}
                                            >
                                              {p.name}
                                            </span>
                                          </Menu.Item>
                                        );
                                      })}
                                      {s.projectId && (
                                        <Menu.Item
                                          onClick={() => onMoveSessionToProject(s.id, undefined)}
                                          className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-dim outline-none data-[highlighted]:bg-panel-2 data-[highlighted]:text-ink"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                          <span>Remove from project</span>
                                        </Menu.Item>
                                      )}
                                    </>
                                  )}
                                  <Menu.Separator className="my-1 border-t border-line" />
                                  <p className="px-2.5 pt-1 pb-1 text-[10.5px] font-medium text-dim">
                                    Snooze
                                  </p>
                                  {[
                                    ["Later today", 2 * 60 * 60 * 1000],
                                    ["Tomorrow", 24 * 60 * 60 * 1000],
                                    ["Next week", 7 * 24 * 60 * 60 * 1000],
                                  ].map(([label, delay]) => (
                                    <Menu.Item
                                      key={String(label)}
                                      onClick={() =>
                                        onSnoozeSession(
                                          s.id,
                                          new Date(Date.now() + Number(delay)).toISOString(),
                                        )
                                      }
                                      className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-panel-2"
                                    >
                                      <Clock3 className="h-3.5 w-3.5 text-dim" />
                                      <span>{String(label)}</span>
                                    </Menu.Item>
                                  ))}
                                  <Menu.Item
                                    onClick={() => startCustomSnooze(s)}
                                    className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-panel-2"
                                  >
                                    <CalendarClock className="h-3.5 w-3.5 text-dim" />
                                    <span>Custom timer…</span>
                                  </Menu.Item>
                                  <Menu.Separator className="my-1 border-t border-line" />
                                  <Menu.Item
                                    onClick={() => onArchiveSession(s.id)}
                                    className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-panel-2"
                                  >
                                    <Archive className="h-3.5 w-3.5 text-dim" />
                                    <span>Archive</span>
                                  </Menu.Item>
                                  <Menu.Item
                                    onClick={() => onSettleSession(s.id)}
                                    className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-panel-2"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5 text-dim" />
                                    <span>Settle</span>
                                  </Menu.Item>
                                  <Menu.Item
                                    onClick={() => onDeleteSession(s.id)}
                                    className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-danger/10 data-[highlighted]:text-danger"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-dim" />
                                    <span>Delete</span>
                                  </Menu.Item>
                                </Menu.Popup>
                              </Menu.Positioner>
                            </Menu.Portal>
                          </Menu.Root>
                  </div>
                );
              })}
            </div>
                </>
              );
            })()}
          </>
        ) : (
          <div className="flex flex-col items-center gap-1.5 pt-1">
            {activeTracks.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSession(s.id)}
                title={s.title}
                className={cn(
                  "rounded-md p-1 transition-colors",
                  activeSessionId === s.id ? "bg-panel-2" : "hover:bg-panel-2/60",
                )}
              >
                <AgentAvatar agentId={s.agentId} size="xs" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Stored tracks stay separate from the active list and above Context. */}
      {!collapsed && (archivedTracks.length > 0 || settledTracks.length > 0 || snoozedTracks.length > 0) && (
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
                        {new Date(s.snoozedUntil!).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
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
                {archivedOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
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
                {settledOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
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
      )}

      {/* Footer */}
      <div className="border-t border-line p-2.5">
        {!collapsed ? (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onOpenUsage}
              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[12px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Open token usage"
              title="Open token and model usage"
            >
              <span className="inline-flex items-center gap-2">
                <Gauge className="h-3.5 w-3.5" />
                Tokens
              </span>
              <span className="font-mono text-[10.5px] tabular-nums text-ink">
                {formatTokens(trackUsage.totalTokens)}
              </span>
            </button>

            {onOpenKnowledgeGraph && (
              <button
                type="button"
                onClick={onOpenKnowledgeGraph}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[12px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                aria-label="Open knowledge graph"
              >
                <span className="inline-flex items-center gap-2">
                  <Network className="h-3.5 w-3.5 text-brand" />
                  Knowledge Graph
                </span>
                {knowledgeNodeCount > 0 && (
                  <span className="font-mono text-[10px] tabular-nums text-dim">
                    {knowledgeNodeCount}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSettings}
              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[12px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Open settings"
            >
              <span className="inline-flex items-center gap-2">
                <Settings className="h-3.5 w-3.5" />
                Settings
              </span>
              <kbd className="font-mono text-[10px] text-dim">⌘,</kbd>
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1">
            {onOpenKnowledgeGraph && (
              <button
                type="button"
                onClick={onOpenKnowledgeGraph}
                className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                aria-label="Open knowledge graph"
                title="Knowledge Graph"
              >
                <Network className="h-4 w-4 text-brand" />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Open settings"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenUsage}
              className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              aria-label="Open usage"
            >
              <Gauge className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      </aside>

      <Dialog
        open={addProjectOpen}
        onOpenChange={(open) => {
          setAddProjectOpen(open);
          if (!open) {
            setProjectError("");
            setBrowseFilter("");
          }
        }}
      >
        <DialogContent
          showCloseButton
          className="flex max-h-[82vh] max-w-[540px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[540px]"
        >
          <DialogHeader className="border-b border-line px-5 py-4">
            <DialogTitle className="text-[15px]">Add project</DialogTitle>
            <DialogDescription className="text-[12px] text-dim">
              Choose a local folder. Mellon loads AGENTS.md, CLAUDE.md, SKILLS.md, and
              .agents/skills automatically.
            </DialogDescription>
          </DialogHeader>

          {/* Path navigation bar */}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void loadDirectory(projectPathInput || "~");
            }}
            className="flex items-center gap-1.5 border-b border-line px-3 py-2.5"
          >
            <button
              type="button"
              disabled={!browseParent || browsing}
              onClick={() => browseParent && void loadDirectory(browseParent)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-40"
              title="Parent folder"
              aria-label="Parent folder"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={browsing}
              onClick={() => void loadDirectory(browseHome)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-40"
              title="Home folder"
              aria-label="Home folder"
            >
              <Home className="h-3.5 w-3.5" />
            </button>
            <input
              value={projectPathInput}
              onChange={(event) => setProjectPathInput(event.target.value)}
              placeholder="~/projects/my-repo"
              className="h-8 min-w-0 flex-1 rounded-md border border-line bg-canvas px-2.5 font-mono text-[11.5px] text-ink outline-none focus:border-line-strong"
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={browsing}
              className="h-8 shrink-0 text-[11.5px]"
            >
              Go
            </Button>
          </form>

          {/* Filter + new folder + hidden toggle */}
          <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
            <div className="relative flex min-w-0 flex-1 items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-dim" />
              <input
                value={browseFilter}
                onChange={(event) => setBrowseFilter(event.target.value)}
                placeholder="Filter folders…"
                className="h-7 w-full rounded-md bg-transparent pl-8 pr-2 text-[12px] text-ink outline-none placeholder:text-dim/70"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setCreatingFolder((v) => !v);
                setProjectError("");
              }}
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors",
                creatingFolder
                  ? "border-brand bg-brand-soft font-medium text-ink"
                  : "border-line bg-canvas text-dim hover:bg-panel-2 hover:text-ink",
              )}
            >
              <FolderPlus className="h-3 w-3" />
              New folder
            </button>
            <button
              type="button"
              onClick={() => setBrowseShowHidden((v) => !v)}
              className={cn(
                "shrink-0 rounded-md px-2 py-1 text-[11px] transition-colors",
                browseShowHidden
                  ? "bg-panel-2 font-medium text-ink"
                  : "text-dim hover:bg-panel-2 hover:text-ink",
              )}
            >
              {browseShowHidden ? "Dotfiles on" : "Dotfiles"}
            </button>
          </div>

          {creatingFolder && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleCreateFolder();
              }}
              className="flex items-center gap-2 border-b border-line bg-canvas/50 px-3 py-2"
            >
              <input
                autoFocus
                value={newFolderName}
                onChange={(event) => setNewFolderName(event.target.value)}
                placeholder="New folder name…"
                className="h-7 min-w-0 flex-1 rounded-md border border-line bg-panel px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
              />
              <Button
                type="submit"
                variant="accent"
                size="sm"
                disabled={!newFolderName.trim() || browsing}
                className="h-7 text-[11px]"
              >
                Create
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCreatingFolder(false);
                  setNewFolderName("");
                }}
                className="h-7 text-[11px]"
              >
                Cancel
              </Button>
            </form>
          )}

          {/* Folder list */}
          <div className="min-h-[220px] max-h-[300px] flex-1 overflow-y-auto px-2 py-2">
            {projectError ? (
              <p className="px-3 py-6 text-center text-[12px] text-danger">{projectError}</p>
            ) : browsing ? (
              <p className="px-3 py-6 text-center text-[12px] text-dim">Loading folders…</p>
            ) : filteredBrowseDirs.length === 0 ? (
              <p className="px-3 py-6 text-center text-[12px] text-dim">
                {browseFilter ? "No matching subfolders." : "No subfolders here."}
              </p>
            ) : (
              <div className="space-y-0.5">
                {filteredBrowseDirs.map((dir) => (
                  <button
                    key={dir.path}
                    type="button"
                    onClick={() => void loadDirectory(dir.path)}
                    className="group flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[12.5px] transition-colors hover:bg-panel-2"
                  >
                    <Folder
                      className={cn(
                        "h-4 w-4 shrink-0",
                        dir.hasAgentsOrGit ? "text-brand" : "text-dim",
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate text-ink">{dir.name}</span>
                    {dir.hasSkills && (
                      <span className="shrink-0 rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-brand">
                        skills
                      </span>
                    )}
                    {dir.hasAgentsOrGit && !dir.hasSkills && (
                      <span className="shrink-0 rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-dim">
                        project
                      </span>
                    )}
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-dim/50 transition-transform group-hover:translate-x-0.5 group-hover:text-dim" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Seamless footer */}
          <div className="flex items-center justify-between gap-2 border-t border-line bg-panel px-4 py-3">
            <span className="min-w-0 truncate font-mono text-[11px] text-dim">
              {projectPathInput || "~"}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setAddProjectOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="accent"
                size="sm"
                disabled={!projectPathInput.trim() || addingProject || browsing}
                onClick={() => void submitAddProject()}
              >
                {addingProject ? "Adding…" : "Use this folder"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(renamingId)} onOpenChange={(open) => {
        if (!open) {
          setRenamingId(null);
          setRenameValue("");
        }
      }}>
        <DialogContent showCloseButton className="max-w-[420px] rounded-xl border border-line bg-panel p-5 text-ink sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Rename track</DialogTitle>
            <DialogDescription>Give this study track a clear name.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submitRename();
            }}
            className="space-y-4"
          >
            <label className="block space-y-1.5">
              <span className="text-[11.5px] text-dim">Track name</span>
              <input
                autoFocus
                value={renameValue}
                onChange={(event) => setRenameValue(event.target.value)}
                maxLength={80}
                className="h-9 w-full rounded-md border border-line bg-canvas px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand"
              />
            </label>
            <DialogFooter className="mt-0 flex-row justify-end border-t-0 p-0">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setRenamingId(null);
                  setRenameValue("");
                }}
              >
                Cancel
              </Button>
              <Button type="submit" variant="accent" size="sm" disabled={!renameValue.trim()}>
                Save name
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(snoozingSession)}
        onOpenChange={(open) => {
          if (!open) setSnoozingSession(null);
        }}
      >
        <DialogContent
          showCloseButton
          className="max-w-[420px] rounded-xl border border-line bg-panel p-5 text-ink sm:max-w-[420px]"
        >
          <DialogHeader>
            <DialogTitle>Snooze track</DialogTitle>
            <DialogDescription className="truncate">
              {snoozingSession?.title ?? "Choose when this track should return."}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              submitCustomSnooze();
            }}
            className="space-y-4"
          >
            <div className="inline-flex w-full rounded-lg border border-line bg-canvas p-0.5">
              {(
                [
                  ["duration", "In duration"],
                  ["datetime", "Date & time"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSnoozeMode(mode)}
                  className={cn(
                    "flex-1 rounded-md px-2.5 py-1.5 text-[12px] transition-colors",
                    snoozeMode === mode
                      ? "bg-panel-2 font-medium text-ink"
                      : "text-dim hover:text-ink",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {snoozeMode === "duration" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["15m", "15", "minutes"],
                      ["30m", "30", "minutes"],
                      ["1h", "1", "hours"],
                      ["4h", "4", "hours"],
                      ["3d", "3", "days"],
                    ] as const
                  ).map(([label, amount, unit]) => {
                    const selected = snoozeAmount === amount && snoozeUnit === unit;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          setSnoozeAmount(amount);
                          setSnoozeUnit(unit);
                        }}
                        className={cn(
                          "rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors",
                          selected
                            ? "border-brand bg-brand-soft text-ink"
                            : "border-line bg-canvas text-dim hover:border-line-strong hover:text-ink",
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-[1fr_130px] gap-2">
                  <label className="space-y-1">
                    <span className="block text-[11px] text-dim">Amount</span>
                    <input
                      autoFocus
                      type="number"
                      min={1}
                      max={365}
                      step={1}
                      value={snoozeAmount}
                      onChange={(event) => setSnoozeAmount(event.target.value)}
                      className="h-9 w-full rounded-md border border-line bg-canvas px-3 font-mono text-[13px] tabular-nums text-ink outline-none focus:ring-2 focus:ring-brand"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-dim">Unit</span>
                    <select
                      value={snoozeUnit}
                      onChange={(event) =>
                        setSnoozeUnit(event.target.value as "minutes" | "hours" | "days")
                      }
                      className="h-9 w-full rounded-md border border-line bg-canvas px-2.5 text-[12.5px] text-ink outline-none focus:ring-2 focus:ring-brand"
                    >
                      <option value="minutes">Minutes</option>
                      <option value="hours">Hours</option>
                      <option value="days">Days</option>
                    </select>
                  </label>
                </div>
              </div>
            ) : (
              <label className="block space-y-1.5">
                <span className="text-[11px] text-dim">Return date & time</span>
                <input
                  autoFocus
                  type="datetime-local"
                  min={formatLocalDateTimeInput(new Date(Date.now() + 60_000))}
                  value={snoozeDateTime}
                  onChange={(event) => setSnoozeDateTime(event.target.value)}
                  className="h-9 w-full rounded-md border border-line bg-canvas px-3 font-mono text-[12.5px] text-ink outline-none focus:ring-2 focus:ring-brand"
                />
              </label>
            )}

            <div className="flex items-center justify-between rounded-md border border-line bg-canvas/70 px-3 py-2 text-[11.5px]">
              <span className="text-dim">Returns</span>
              <span className="font-mono tabular-nums text-ink">
                {resolvedSnoozeDate
                  ? resolvedSnoozeDate.toLocaleString([], {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : "Pick a future time"}
              </span>
            </div>

            <DialogFooter className="mx-0 mb-0 mt-0 flex-row justify-end border-t-0 bg-transparent p-0">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSnoozingSession(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="accent"
                size="sm"
                disabled={!resolvedSnoozeDate}
              >
                Snooze
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
