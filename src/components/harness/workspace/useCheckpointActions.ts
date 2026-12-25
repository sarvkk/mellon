import * as React from "react";
import {toast} from "sonner";
import type {ProjectSummary} from "@/lib/projects";

interface UseCheckpointActionsParams {
  activeProject: ProjectSummary | null;
  effectiveCwd: string;
}

export function useCheckpointActions(params: UseCheckpointActionsParams) {
  const {activeProject, effectiveCwd} = params;

  const performCheckpointRevert = React.useCallback(
    async (checkpointId: string): Promise<boolean> => {
      const projectPath = activeProject?.path || effectiveCwd;
      if (!projectPath) {
        toast.error("Select a project before reverting files.");
        return false;
      }
      try {
        const res = await fetch("/api/projects/checkpoints/revert", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({projectPath, checkpointId}),
        });
        const data = (await res.json().catch(() => null)) as {
          error?: string;
          restoredFiles?: string[];
          deletedFiles?: string[];
        } | null;
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        if (!data || !Array.isArray(data.restoredFiles)) {
          throw new Error("Invalid response from checkpoint revert.");
        }
        const restored = data.restoredFiles.length;
        const removed = data.deletedFiles?.length ?? 0;
        toast.success(
          `Reverted ${restored} file${restored === 1 ? "" : "s"}${removed > 0 ? ` and removed ${removed} added file${removed === 1 ? "" : "s"}` : ""}.`,
        );
        return true;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to revert checkpoint.");
        return false;
      }
    },
    [activeProject, effectiveCwd],
  );

  return {performCheckpointRevert};
}
