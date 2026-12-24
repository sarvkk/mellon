"use client";

import * as React from "react";
import { GitFork, History } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function CheckpointRevertDialog({
  open,
  onOpenChange,
  agentLabel,
  canRollback,
  reverting,
  onRevertOnly,
  onForkAndRevert,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentLabel: string;
  canRollback: boolean;
  reverting: boolean;
  onRevertOnly: () => void;
  onForkAndRevert: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="max-w-[500px] border-line bg-panel p-0 text-ink"
      >
        <DialogHeader className="border-b border-line px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <History className="h-4 w-4 text-brand" />
            Revert files edited in this turn?
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed text-dim">
            {canRollback
              ? `${agentLabel} can roll back conversation state for this turn.`
              : `${agentLabel} cannot roll back ACP conversation state. Messages in this track will still refer to the reverted code edits.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 px-5 py-4 text-[12.5px] leading-relaxed text-ink">
          <p>
            Files will be restored from the hidden Git checkpoint captured before the turn. Files
            created after the checkpoint are removed; a safety checkpoint of your current files is
            saved first.
          </p>
          {!canRollback && (
            <p className="rounded-md border border-brand/25 bg-brand-soft/50 px-3 py-2 text-[12px] text-dim">
              Recommended: fork the track first so the conversation starts clean without stale
              references to the reverted edits.
            </p>
          )}
        </div>

        <DialogFooter className="mx-0 mb-0 border-t border-line bg-panel-2/40 px-5 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" variant="outline" disabled={reverting} onClick={onRevertOnly}>
            Revert files only
          </Button>
          <Button type="button" variant="accent" disabled={reverting} onClick={onForkAndRevert}>
            <GitFork className="h-3.5 w-3.5" />
            {reverting ? "Reverting…" : "Fork track & revert"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
