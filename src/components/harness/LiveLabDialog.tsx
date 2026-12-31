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
import type { ProjectSummary } from "@/lib/projects";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";
import {
  TrackDestinationDialog,
  type TrackDestinationChoice,
} from "./TrackDestinationDialog";

export function LiveLabDialog({
  open,
  onOpenChange,
  spec,
  labId,
  recipient,
  projectPath,
  projects,
  activeProjectName,
  sessions,
  activeSessionId,
  onSendToTutor,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spec: CrucibleLabSpec | null;
  labId: string;
  recipient: string;
  projectPath?: string;
  projects: readonly ProjectSummary[];
  activeProjectName?: string;
  sessions: readonly StudySessionSummary[];
  activeSessionId: string;
  onSendToTutor: (prompt: string, destination: TrackDestinationChoice) => void;
}) {
  const [pendingPrompt, setPendingPrompt] = React.useState<string | null>(null);

  if (!spec) return null;
  return (
    <>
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
              {" "}You can choose a new or existing track before sending code and test output to a tutor.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
            <CrucibleRefereeLab
              spec={spec}
              labId={labId}
              projectPath={projectPath}
              onSendToTutor={(prompt) => {
                setPendingPrompt(prompt);
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      <TrackDestinationDialog
        open={pendingPrompt !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPendingPrompt(null);
        }}
        title="Send lab submission to tutor"
        description={`Choose which track should receive your "${spec.title}" code and referee output.`}
        recipient={recipient}
        sessions={sessions}
        projects={projects}
        activeProjectName={activeProjectName}
        activeSessionId={activeSessionId}
        defaultChoice={{ kind: "new", title: spec.title }}
        defaultNewTitle={spec.title}
        confirmLabel="Send to tutor"
        onConfirm={(choice) => {
          if (!pendingPrompt) return;
          const prompt = pendingPrompt;
          setPendingPrompt(null);
          onOpenChange(false);
          onSendToTutor(prompt, choice);
        }}
      />
    </>
  );
}
