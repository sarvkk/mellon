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
  onStartPrompt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStartPrompt: (prompt: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex h-[min(620px,86vh)] max-w-[560px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[560px]"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>60-Second Active Recall &amp; Quick Capture</DialogTitle>
          <DialogDescription>
            Instant FSRS recall drill and snippet capture inbox.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1">
          <MicroDrillSurface
            compact
            inDialog
            onOpenInWorkspace={(prompt) => {
              onOpenChange(false);
              if (prompt) onStartPrompt(prompt);
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
