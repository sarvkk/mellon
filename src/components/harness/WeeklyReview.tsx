"use client";

import * as React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DAY, applicationPrompt, counterKey, readCounts, sumCounts, weeklyEvidence } from "@/lib/learning-insights";
import type { ConceptNode } from "@/lib/knowledge-graph";
import {
  TrackDestinationDialog,
  type TrackDestinationChoice,
} from "./TrackDestinationDialog";
import type { WorkspaceModalContext } from "./workspace/workspace-types";

export function WeeklyReview({ ctx }: { ctx: WorkspaceModalContext }) {
  const [rows, setRows] = React.useState(() => readCounts());
  const [confirm, setConfirm] = React.useState(false);
  const [error, setError] = React.useState(false);
  const [pendingConcept, setPendingConcept] = React.useState<{
    node: ConceptNode;
    sourceTrackId?: string;
  } | null>(null);
  const { transfers, recurring, known } = weeklyEvidence(ctx.weeklyGraph);
  const questions = ctx.weeklyTracks.filter(t => t.question && t.at >= (Math.floor(Date.now() / DAY) - 6) * DAY);
  const counts = sumCounts(rows);
  const close = () => ctx.setWeeklyOpen(false);

  function choosePractice(node: ConceptNode) {
    const liveIds = new Set(ctx.sessions.filter((s) => !s.archived && !s.settled).map((s) => s.id));
    const sourceTrackId = node.evidence.findLast((e) => e.trackId && liveIds.has(e.trackId))?.trackId;
    setPendingConcept({ node, sourceTrackId });
  }

  function confirmPractice(choice: TrackDestinationChoice) {
    if (!pendingConcept) return;
    const prompt = applicationPrompt(pendingConcept.node.label);
    setPendingConcept(null);
    close();
    ctx.setLearningMode("quiz");
    if (choice.kind === "new") {
      void ctx.runPrompt(prompt, "quiz", undefined, undefined, {
        createNewTrackTitle: choice.title,
        agentId: ctx.agentId,
        sessionMode: "plan",
        learningMode: "quiz",
        cwd: ctx.activeProject?.path,
        projectId: ctx.activeProject?.id,
      });
    } else {
      const target = ctx.sessions.find((s) => s.id === choice.trackId);
      const targetProject = target?.projectId
        ? ctx.projects.find((p) => p.id === target.projectId)
        : undefined;
      ctx.handleSelectSession(choice.trackId);
      void ctx.runPrompt(prompt, "quiz", undefined, undefined, {
        trackId: choice.trackId,
        agentId: target?.agentId ?? ctx.agentId,
        sessionMode: "plan",
        learningMode: "quiz",
        cwd: targetProject?.path,
        projectId: target?.projectId,
      });
    }
  }

  return (
    <>
      <Dialog open onOpenChange={open => { if (!open) close(); }}>
        <DialogContent className="max-h-[90dvh] gap-4 overflow-y-auto bg-panel text-sm text-ink sm:max-w-xl">
          <DialogHeader className="pr-6">
            <DialogTitle>Weekly review</DialogTitle>
            <DialogDescription>Last seven days in {ctx.activeProject?.name ?? "all projects"}. Self-ratings are excluded from the evidence.</DialogDescription>
          </DialogHeader>
          <section>
            <h3 className="font-medium">Applied in a new setting</h3>
            {transfers.map(({ node, transfer }) => <p key={node.id} className="mt-2 break-words">{node.label} <span className="block text-dim">{transfer?.note}</span></p>)}
            {!transfers.length && <p className="mt-1 text-dim">No verified applications this week.</p>}
          </section>
          <section>
            <h3 className="font-medium">Recurring gaps</h3>
            {recurring.map(({ node, gaps }) => <p className="mt-2 break-words" key={node.id}>{node.label} <span className="block text-dim">{gaps.at(-1)?.note}</span></p>)}
            {!recurring.length && <p className="mt-1 text-dim">No repeated gaps remain open.</p>}
          </section>
          <section>
            <h3 className="font-medium">Open questions</h3>
            {questions.map(track => <button key={track.trackId} type="button"
              className="block w-full rounded-lg py-2 text-left hover:bg-panel-2"
              onClick={() => { close(); ctx.openTrack(track); }}>
              <span className="block text-xs text-dim">{track.title}</span>{track.question}
            </button>)}
            {!questions.length && <p className="mt-1 text-dim">No open questions from this week.</p>}
          </section>
          {known.length > 0 && <section>
            <h3 className="font-medium">Try a new application</h3>
            <p className="my-1 text-xs text-dim">Choose a concept to pick a destination track and request a new problem from {ctx.recipient}.</p>
            {known.map(node => <button type="button" key={node.id} disabled={ctx.activeTrackBusy}
              onClick={() => choosePractice(node)}
              className="mt-2 block w-full rounded-lg border border-line px-3 py-2 text-left hover:bg-panel-2 disabled:opacity-50">Practice {node.label}</button>)}
          </section>}
          <details className="border-t border-line pt-3">
            <summary className="cursor-pointer font-medium">Local counts</summary>
            <p className="my-2 text-xs text-dim">Seven UTC calendar days across this device. Only dates and totals are stored. No external sharing.</p>
            <dl className="space-y-1 tabular-nums">
              {([
                ["First attempts with feedback", counts.attempts],
                ["Tracks continued after a day", counts.returns],
                ["Review batches completed", counts.reviews],
                ["Gaps followed by successful attempts", counts.recoveries],
                ["Transfers after at least seven days", counts.delayed],
              ] as const).map(([label, value]) => <div className="flex justify-between gap-3" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
            <p className="my-2 text-xs text-dim">First attempts include first graded concepts, first lab tests and exercise predictions. Resetting counts keeps your study history.</p>
            <Button size="sm" variant="outline" onClick={() => {
              if (!confirm) { setConfirm(true); return; }
              try {
                localStorage.removeItem(counterKey);
                setRows([]);
                setConfirm(false);
                setError(false);
              } catch { setError(true); }
            }}>{confirm ? "Confirm reset" : "Reset local counts"}</Button>
            {confirm && <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>}
            {error && <p role="alert" className="text-danger">Could not reset local counts.</p>}
          </details>
        </DialogContent>
      </Dialog>

      {pendingConcept && (
        <TrackDestinationDialog
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setPendingConcept(null);
          }}
          title={`Practice ${pendingConcept.node.label}`}
          description="Choose which track should receive this /quiz transfer problem."
          recipient={ctx.recipient}
          sessions={ctx.sessions}
          projects={ctx.projects}
          activeProjectName={ctx.activeProject?.name}
          activeSessionId={ctx.activeSessionId}
          suggestedTrackId={pendingConcept.sourceTrackId}
          defaultChoice={
            pendingConcept.sourceTrackId
              ? { kind: "existing", trackId: pendingConcept.sourceTrackId }
              : { kind: "new", title: `Practice: ${pendingConcept.node.label}` }
          }
          defaultNewTitle={`Practice: ${pendingConcept.node.label}`}
          confirmLabel="Start practice"
          onConfirm={confirmPractice}
        />
      )}
    </>
  );
}
