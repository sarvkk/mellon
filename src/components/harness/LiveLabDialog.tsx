"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CrucibleRefereeLab } from "@/components/beautiful-ui/InteractiveLabBlock";
import type { CrucibleLabSpec } from "@/lib/interactive-labs";

export function LiveLabDialog({
  open,
  onOpenChange,
  spec,
  labId, recipient,
  projectPath,
  onSendToTutor,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spec: CrucibleLabSpec | null;
  labId: string;
  recipient: string;
  projectPath?: string;
  onSendToTutor: (prompt: string) => void;
}) {
  if (!spec) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex max-h-[90vh] max-w-[980px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[980px]"
      >
        <DialogHeader className="shrink-0 border-b border-line px-5 py-3.5 pr-12">
          <DialogTitle className="text-[14.5px] font-semibold text-ink">
            {spec.title}
          </DialogTitle>
          <DialogDescription className="text-[11.5px] text-dim">
            {spec.language === "python"
              ? "Runs locally with Python 3."
              : "Runs locally in a browser sandbox."}
            {" "}Tutor requests send code and test output to {recipient}.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          <CrucibleRefereeLab
            spec={spec}
            labId={labId}
            projectPath={projectPath}
            onSendToTutor={(prompt) => {
              onOpenChange(false);
              onSendToTutor(prompt);
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
