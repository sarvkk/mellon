"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import * as React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ContextMenu } from "@base-ui/react/context-menu";
import { Menu } from "@base-ui/react/menu";
import {
  Archive,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock3,
  Folder,
  GitFork,
  PenLine,
  Pencil, Pin, PinOff,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AcpAgentId } from "@/lib/acp/protocol";
import type { ProjectSummary } from "@/lib/projects";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";
import { AgentAvatarStack } from "@/components/beautiful-ui/AgentAvatar";

const SNOOZE_PRESETS: ReadonlyArray<readonly [label: string, delayMs: number]> = [
  ["Later today", 2 * 60 * 60 * 1000],
  ["Tomorrow", 24 * 60 * 60 * 1000],
  ["Next week", 7 * 24 * 60 * 60 * 1000],
];

const POPUP_CLASS =
  "w-48 rounded-md border border-line bg-panel py-1 text-[12px] text-ink shadow-xl outline-none transition-[opacity,transform] duration-120 motion-reduce:transition-none data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0";

const MENU_ITEM_CLASS =
  "flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-panel-2";

/**
 * Virtualized active-track tree with inline hover actions (unpin on pinned
 * tracks, snooze, settle) and right-click context menus. Keeps 100+ track
 * study libraries at 60fps.
 */
export function TrackTree({
  tracks, agentIdsByTrack, highlightedIndex, onTogglePin,
  activeSessionId,
  projects,
  draftsByTrack,
  showProjectName,
  emptyLabel,
  onSelectSession,
  onPrefetchSession,
  onStartRename,
  onStartCustomSnooze,
  onArchiveSession,
  onSettleSession,
  onSnoozeSession,
  onMoveSessionToProject,
  onDeleteSession,
}: {
  tracks: StudySessionSummary[];
  agentIdsByTrack?: Record<string, AcpAgentId[]>;
  highlightedIndex: number;
  onTogglePin: (id: string) => void;
  activeSessionId: string;
  projects: ProjectSummary[];
  draftsByTrack: Record<string, string>;
  showProjectName: boolean;
  emptyLabel: string;
  onSelectSession: (id: string) => void;
  onPrefetchSession?: (id: string) => void;
  onStartRename: (session: StudySessionSummary) => void;
  onStartCustomSnooze: (session: StudySessionSummary) => void;
  onArchiveSession: (id: string) => void;
  onSettleSession: (id: string) => void;
  onSnoozeSession: (id: string, until: string) => void;
  onMoveSessionToProject?: (id: string, projectId: string | undefined) => void;
  onDeleteSession: (id: string) => void;
}) {
  "use no memo";
  const parentRef = React.useRef<HTMLDivElement | null>(null);
  const [snoozeMenu, setSnoozeMenu] = React.useState<string | null>(null);
  const showAgentLabel = React.useMemo(() => {
    const distinct = new Set<AcpAgentId>();
    for (const t of tracks) {
      const ids = agentIdsByTrack?.[t.id];
      if (ids && ids.length > 0) {
        for (const id of ids) distinct.add(id);
      } else {
        distinct.add(t.agentId);
      }
      if (distinct.size > 1) return true;
    }
    return false;
  }, [tracks, agentIdsByTrack]);

  const virtualizer = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 48,
    overscan: 6,
    getItemKey: (index) => tracks[index]?.id ?? index,
  });

  const highlightedId = tracks[highlightedIndex]?.id;
  React.useEffect(() => {
    if (highlightedId) virtualizer.scrollToIndex(highlightedIndex, { align: "auto" });
  }, [highlightedIndex, highlightedId, virtualizer]);

  if (tracks.length === 0) {
    return <p className="px-2 py-2 text-[12px] text-dim">{emptyLabel}</p>;
  }

  return (
    <div ref={parentRef} className="min-h-0 flex-1 overflow-y-auto pr-0.5">
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          position: "relative",
          width: "100%",
        }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const s = tracks[virtualRow.index];
          if (!s) return null;
          const active = activeSessionId === s.id;
          const projName = projects.find((p) => p.id === s.projectId)?.name;
          const snoozeOpen = snoozeMenu === s.id;
          const isFork = Boolean(s.forkedFrom) || /\(fork\)\s*$/i.test(s.title);
          const displayTitle = isFork ? s.title.replace(/\s*\(fork\)\s*$/i, "") : s.title;
          return (
            <div
              key={s.id}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              className="absolute top-0 left-0 w-full"
              style={{ transform: `translateY(${virtualRow.start}px)` }}
            >
              <ContextMenu.Root>
                <ContextMenu.Trigger className="group relative pb-0.5">
                  <button
                    type="button"
                    onClick={() => onSelectSession(s.id)}
                    onMouseEnter={() => {
                      if (!active) onPrefetchSession?.(s.id);
                    }}
                    onFocus={() => {
                      if (!active) onPrefetchSession?.(s.id);
                    }}
                    title={s.title}
                    aria-current={active ? "page" : undefined}
                    onDoubleClick={() => onStartRename(s)}
                    className={cn(
                      "relative flex w-full flex-col items-start rounded-md py-1.5 pr-2 pl-2.5 text-left transition-colors",
                      "group-hover:pr-14 group-focus-within:pr-14 [@media(hover:none)]:pr-14",
                      snoozeOpen && "pr-14",
                      "text-ink",
                      active ? "bg-sidebar-accent" : "hover:bg-sidebar-hover",
                      highlightedIndex === virtualRow.index && "ring-1 ring-inset ring-brand",
                    )}
                  >
                    <span className="flex w-full items-center gap-1.5 text-[13px] leading-snug">
                      {s.pinned && <span aria-hidden="true" className="size-3.5 shrink-0" />}
                      <span className={cn("min-w-0 flex-1 truncate", active && "font-medium")}>{displayTitle}</span>
                      {isFork && (
                        <Tooltip>
                          <TooltipTrigger
                            render={<span />}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded border border-line bg-panel-2/80 px-1 py-0.5 text-[10px] font-medium leading-none text-dim"
                            aria-label="Forked track"
                          >
                            <GitFork className="size-2.5" aria-hidden="true" />
                            Fork
                          </TooltipTrigger>
                          <TooltipContent>Forked track</TooltipContent>
                        </Tooltip>
                      )}
                      {!showAgentLabel && !(projName && showProjectName) && draftsByTrack[s.id]?.trim() && (
                        <span
                          className="ml-auto inline-flex shrink-0 items-center text-brand"
                          title={`Unsaved draft: ${draftsByTrack[s.id].trim().slice(0, 80)}`}
                          aria-label="Unsaved draft"
                        >
                          <PenLine className="size-3" aria-hidden="true" />
                        </span>
                      )}
                    </span>
                    {(showAgentLabel || (projName && showProjectName)) && (
                      <span className="mt-0.5 flex w-full items-center gap-1.5 text-[11px] leading-4 text-dim">
                        {showAgentLabel && (
                          <AgentAvatarStack agentIds={agentIdsByTrack?.[s.id] ?? [s.agentId]} />
                        )}
                        {projName && showProjectName && (
                          <>
                            {showAgentLabel && <span>·</span>}
                            <span className="truncate">{projName}</span>
                          </>
                        )}
                        {draftsByTrack[s.id]?.trim() && (
                          <span
                            className="ml-auto inline-flex shrink-0 items-center text-brand"
                            title={`Unsaved draft: ${draftsByTrack[s.id].trim().slice(0, 80)}`}
                            aria-label="Unsaved draft"
                          >
                            <PenLine className="size-3" aria-hidden="true" />
                          </span>
                        )}
                      </span>
                    )}
                  </button>

                  {s.pinned && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePin(s.id);
                      }}
                      className="absolute top-[7px] left-2 inline-flex h-4 w-4 items-center justify-center rounded text-brand transition-colors hover:bg-ink/[0.1] hover:text-ink"
                      aria-label={`Unpin ${s.title}`}
                      title="Unpin track"
                    >
                      <Pin className="size-3" />
                    </button>
                  )}

                  <div
                    className={cn(
                      "absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-opacity",
                      "group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100",
                      snoozeOpen && "opacity-100",
                    )}
                  >
                    <Menu.Root
                      open={snoozeOpen}
                      onOpenChange={(open) => setSnoozeMenu(open ? s.id : null)}
                    >
                      <Menu.Trigger
                        onClick={(e) => e.stopPropagation()}
                        className={cn(
                          "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-dim transition-colors hover:bg-ink/[0.08] hover:text-ink",
                          snoozeOpen && "bg-ink/[0.08] text-ink",
                        )}
                        aria-label={`Snooze ${s.title}`}
                        title="Snooze track"
                      >
                        <Clock3 className="h-3.5 w-3.5" />
                      </Menu.Trigger>
                      <Menu.Portal>
                        <Menu.Positioner side="right" align="start" sideOffset={6} className="z-50">
                          <Menu.Popup className={POPUP_CLASS}>
                            <p className="px-2.5 pt-1 pb-1 text-[10.5px] font-medium text-dim">
                              Snooze
                            </p>
                            {SNOOZE_PRESETS.map(([label, delay]) => (
                              <Menu.Item
                                key={label}
                                onClick={() =>
                                  onSnoozeSession(
                                    s.id,
                                    new Date(Date.now() + delay).toISOString(),
                                  )
                                }
                                className={MENU_ITEM_CLASS}
                              >
                                <Clock3 className="h-3.5 w-3.5 text-dim" />
                                <span>{label}</span>
                              </Menu.Item>
                            ))}
                            <Menu.Item
                              onClick={() => onStartCustomSnooze(s)}
                              className={MENU_ITEM_CLASS}
                            >
                              <CalendarClock className="h-3.5 w-3.5 text-dim" />
                              <span>Custom timer…</span>
                            </Menu.Item>
                          </Menu.Popup>
                        </Menu.Positioner>
                      </Menu.Portal>
                    </Menu.Root>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSettleSession(s.id);
                      }}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-dim transition-colors hover:bg-ink/[0.08] hover:text-ink"
                      aria-label={`Settle ${s.title}`}
                      title="Settle track"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </ContextMenu.Trigger>

                <ContextMenu.Portal>
                  <ContextMenu.Positioner sideOffset={4} className="z-50">
                    <ContextMenu.Popup className={POPUP_CLASS}>
                      <ContextMenu.Item
                        onClick={() => onTogglePin(s.id)}
                        className={MENU_ITEM_CLASS}
                      >
                        {s.pinned ? <PinOff className="size-3.5 text-dim" /> : <Pin className="size-3.5 text-dim" />}
                        <span>{s.pinned ? "Unpin track" : "Pin track"}</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onClick={() => onStartRename(s)}
                        className={MENU_ITEM_CLASS}
                      >
                        <Pencil className="h-3.5 w-3.5 text-dim" />
                        <span>Rename</span>
                      </ContextMenu.Item>
                      {onMoveSessionToProject && projects.length > 0 && (
                        <>
                          <ContextMenu.Separator className="my-1 border-t border-line" />
                          <p className="px-2.5 pt-1 pb-1 text-[10.5px] font-medium text-dim">
                            Project
                          </p>
                          {projects.map((p) => {
                            const inProj = s.projectId === p.id;
                            return (
                              <ContextMenu.Item
                                key={p.id}
                                onClick={() =>
                                  onMoveSessionToProject(s.id, inProj ? undefined : p.id)
                                }
                                className={MENU_ITEM_CLASS}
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
                              </ContextMenu.Item>
                            );
                          })}
                          {s.projectId && (
                            <ContextMenu.Item
                              onClick={() => onMoveSessionToProject(s.id, undefined)}
                              className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-dim outline-none data-[highlighted]:bg-panel-2 data-[highlighted]:text-ink"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Remove from project</span>
                            </ContextMenu.Item>
                          )}
                        </>
                      )}
                      <ContextMenu.Separator className="my-1 border-t border-line" />
                      <p className="px-2.5 pt-1 pb-1 text-[10.5px] font-medium text-dim">
                        Snooze
                      </p>
                      {SNOOZE_PRESETS.map(([label, delay]) => (
                        <ContextMenu.Item
                          key={label}
                          onClick={() =>
                            onSnoozeSession(
                              s.id,
                              new Date(Date.now() + delay).toISOString(),
                            )
                          }
                          className={MENU_ITEM_CLASS}
                        >
                          <Clock3 className="h-3.5 w-3.5 text-dim" />
                          <span>{label}</span>
                        </ContextMenu.Item>
                      ))}
                      <ContextMenu.Item
                        onClick={() => onStartCustomSnooze(s)}
                        className={MENU_ITEM_CLASS}
                      >
                        <CalendarClock className="h-3.5 w-3.5 text-dim" />
                        <span>Custom timer…</span>
                      </ContextMenu.Item>
                      <ContextMenu.Separator className="my-1 border-t border-line" />
                      <ContextMenu.Item
                        onClick={() => onArchiveSession(s.id)}
                        className={MENU_ITEM_CLASS}
                      >
                        <Archive className="h-3.5 w-3.5 text-dim" />
                        <span>Archive</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onClick={() => onSettleSession(s.id)}
                        className={MENU_ITEM_CLASS}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-dim" />
                        <span>Settle</span>
                      </ContextMenu.Item>
                      <ContextMenu.Item
                        onClick={() => onDeleteSession(s.id)}
                        className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-danger/10 data-[highlighted]:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-dim" />
                        <span>Delete</span>
                      </ContextMenu.Item>
                    </ContextMenu.Popup>
                  </ContextMenu.Positioner>
                </ContextMenu.Portal>
              </ContextMenu.Root>
            </div>
          );
        })}
      </div>
    </div>
  );
}
