"use client";

import * as React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Menu } from "@base-ui/react/menu";
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Folder,
  MoreHorizontal,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ACP_AGENTS } from "@/lib/acp/protocol";
import type { ProjectSummary } from "@/lib/projects";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";

/**
 * Virtualized active-track tree with per-track menus. Keeps 100+ track study
 * libraries at 60fps while preserving rename/snooze/archive/settle/delete.
 */
export function TrackTree({
  tracks,
  activeSessionId,
  projects,
  draftsByTrack,
  showProjectName,
  emptyLabel,
  onSelectSession,
  onStartRename,
  onStartCustomSnooze,
  onArchiveSession,
  onSettleSession,
  onSnoozeSession,
  onMoveSessionToProject,
  onDeleteSession,
}: {
  tracks: StudySessionSummary[];
  activeSessionId: string;
  projects: ProjectSummary[];
  draftsByTrack: Record<string, string>;
  showProjectName: boolean;
  emptyLabel: string;
  onSelectSession: (id: string) => void;
  onStartRename: (session: StudySessionSummary) => void;
  onStartCustomSnooze: (session: StudySessionSummary) => void;
  onArchiveSession: (id: string) => void;
  onSettleSession: (id: string) => void;
  onSnoozeSession: (id: string, until: string) => void;
  onMoveSessionToProject?: (id: string, projectId: string | undefined) => void;
  onDeleteSession: (id: string) => void;
}) {
  const parentRef = React.useRef<HTMLDivElement | null>(null);
  const [trackMenu, setTrackMenu] = React.useState<string | null>(null);

  const virtualizer = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 66,
    overscan: 6,
    getItemKey: (index) => tracks[index]?.id ?? index,
  });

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
          return (
            <div
              key={s.id}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              className="absolute top-0 left-0 w-full"
              style={{ transform: `translateY(${virtualRow.start}px)` }}
            >
              <div className="group relative mb-1">
                <button
                  type="button"
                  onClick={() => onSelectSession(s.id)}
                  className={cn(
                    "relative flex w-full flex-col items-start rounded-lg py-2.5 pr-8 pl-3 text-left transition-colors",
                    active
                      ? "bg-panel-2 text-ink"
                      : "text-dim hover:bg-panel-2/60 hover:text-ink",
                  )}
                >
                  <span
                    className={cn(
                      "w-full truncate text-[13.5px] leading-snug",
                      active && "font-medium",
                    )}
                  >
                    {s.title}
                  </span>
                  <span className="mt-0.5 flex w-full items-center gap-1.5 font-mono text-[10px] text-dim/80">
                    <span>{ACP_AGENTS[s.agentId].shortLabel}</span>
                    {projName && showProjectName && (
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
                      <Menu.Popup className="w-48 rounded-md border border-line bg-panel py-1 text-[12px] text-ink shadow-xl outline-none transition-[opacity,transform] duration-120 motion-reduce:transition-none data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0">
                        <Menu.Item
                          onClick={() => onStartRename(s)}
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
                          onClick={() => onStartCustomSnooze(s)}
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
            </div>
          );
        })}
      </div>
    </div>
  );
}
