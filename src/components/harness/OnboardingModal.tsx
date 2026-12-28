"use client";

import { AnalyticsConsent } from "./AnalyticsConsent";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { STUDY_ACTIONS } from "@/lib/study-actions";

export function OnboardingModal({ open, onOpenChange, onComplete }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onComplete: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>How to study in Mellon</DialogTitle>
          <DialogDescription>
            Type a topic and choose what you want to do. Try answering before asking for a hint.
            You can also start with the offline exercise.
          </DialogDescription>
        </DialogHeader>
        <dl className="divide-y divide-line text-sm">
          {STUDY_ACTIONS.map(({ mode, hint }) => (
            <div key={mode} className="flex gap-3 py-2">
              <dt className="w-20 shrink-0"><code>/{mode}</code></dt>
              <dd>{hint}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-dim">
          Type <code>/</code> to switch modes. Choose a model beside the send button.
          You can change your learning profile and tutoring instructions in Settings.
        </p>
        <AnalyticsConsent />
        <Button variant="accent" className="justify-self-end" onClick={onComplete}>Back to studying</Button>
      </DialogContent>
    </Dialog>
  );
}
