"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MicroDrillSurface } from "@/components/harness/MicroDrillSurface";

export function MicroDrillDialog({
  open,
  onOpenChange,
  projectId, onStartPrompt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId?: string;
  onStartPrompt: (prompt: string) => boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex h-[min(460px,82vh)] max-w-[620px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[620px]"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>60-Second Active Recall &amp; Quick Capture</DialogTitle>
          <DialogDescription>
            Instant FSRS recall drill and snippet capture inbox.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1">
          <MicroDrillSurface
            projectId={projectId}
            onPause={() => onOpenChange(false)}
            compact
            inDialog
            onOpenInWorkspace={(prompt) => {
              if (prompt && !onStartPrompt(prompt)) return false;
              onOpenChange(false);
              return true;
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
