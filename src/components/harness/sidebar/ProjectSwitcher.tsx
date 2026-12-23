"use client";

import * as React from "react";
import { Folder, FolderPlus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ProjectSummary } from "@/lib/projects";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";
import { AddProjectDialog } from "./AddProjectDialog";

export function ProjectSwitcher({
  projects,
  activeProjectId,
  activeTracks,
  onSelectProject,
  onAddProject,
  onRemoveProject,
}: {
  projects: ProjectSummary[];
  activeProjectId: string | null;
  activeTracks: StudySessionSummary[];
  onSelectProject?: (id: string | null) => void;
  onAddProject?: (dirPath: string) => Promise<void>;
  onRemoveProject?: (id: string) => void;
}) {
  const [addProjectOpen, setAddProjectOpen] = React.useState(false);

  return (
    <>
      <div>
        <div className="flex items-center justify-between px-2 pb-1">
          <p className="text-[11px] font-medium text-dim">Projects</p>
          {onAddProject && projects.length > 0 && (
            <button
              type="button"
              onClick={() => setAddProjectOpen(true)}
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
              onClick={() => setAddProjectOpen(true)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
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
                      "relative flex w-full items-center gap-2 rounded-md py-2 pr-7 pl-2.5 text-left text-[13px] transition-colors",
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
                    <Folder
                      className={cn("h-3.5 w-3.5 shrink-0", isActive ? "text-brand" : "text-dim")}
                    />
                    <span className="min-w-0 flex-1 truncate">{proj.name}</span>
                    {trackCount > 0 && (
                      <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-dim/80 group-hover:opacity-0">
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

      <AddProjectDialog
        open={addProjectOpen}
        onOpenChange={setAddProjectOpen}
        onAddProject={onAddProject ?? (async () => undefined)}
      />
    </>
  );
}
