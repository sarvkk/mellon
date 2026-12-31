"use client";

import * as React from "react";
import { ArrowRightLeft, RotateCcw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { buildHandoffPrompt, latestFailedTurnPrompt, studyHistory } from "@/lib/agent-handoff";
import type { ConceptNode } from "@/lib/knowledge-graph";
import { cn } from "@/lib/utils";
import {
  ACP_AGENT_IDS,
  ACP_AGENTS,
  type AcpAgentId,
  type AcpBinaryStatus,
  type HarnessTurn,
  type LearningMode,
} from "@/lib/acp/protocol";

export function HandoffDialog({
  open,
  onOpenChange,
  fromAgentId,
  agentStatuses,
  learningMode,
  turns,
  concepts,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fromAgentId: AcpAgentId;
  agentStatuses: AcpBinaryStatus[];
  learningMode: LearningMode;
  turns: HarnessTurn[];
  concepts: ConceptNode[];
  onConfirm: (toAgentId: AcpAgentId, prompt: string) => void;
}) {
  const [target, setTarget] = React.useState<AcpAgentId | null>(null);
  const [note, setNote] = React.useState("");
  const [includeHistory, setIncludeHistory] = React.useState(true);
  const [includeConcepts, setIncludeConcepts] = React.useState(true);
  const [includeFailedPrompt, setIncludeFailedPrompt] = React.useState(true);
  const [customPreview, setCustomPreview] = React.useState<string | null>(null);

  const candidates = React.useMemo(
    () =>
      ACP_AGENT_IDS.filter((id) => id !== fromAgentId).map((id) => {
        const status = agentStatuses.find((s) => s.id === id);
        const isHttp = id === "local" || id === "api";
        return { id, ready: isHttp || Boolean(status?.installed) };
      }),
    [fromAgentId, agentStatuses],
  );

  const hasHistory = React.useMemo(() => studyHistory(turns).length > 0, [turns]);
  const failedPrompt = React.useMemo(() => latestFailedTurnPrompt(turns), [turns]);

  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    const preferred = candidates.find((c) => c.ready);
    setTarget(preferred?.id ?? candidates[0]?.id ?? null);
    setNote("");
    setIncludeHistory(true);
    setIncludeConcepts(true);
    setIncludeFailedPrompt(true);
    setCustomPreview(null);
  }, [open, candidates]);

  const generatedPreview = React.useMemo(() => {
    if (!target) return "";
    return buildHandoffPrompt({
      fromAgentId,
      toAgentId: target,
      learningMode,
      turns,
      concepts,
      note,
      includeHistory,
      includeConcepts,
      includeFailedPrompt,
    });
  }, [
    target,
    fromAgentId,
    learningMode,
    turns,
    concepts,
    note,
    includeHistory,
    includeConcepts,
    includeFailedPrompt,
  ]);

  const previewText = customPreview ?? generatedPreview;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex max-h-[90vh] max-w-[580px] flex-col gap-0 overflow-hidden border-line bg-panel p-0 text-ink sm:max-w-[580px]"
      >
        <DialogHeader className="shrink-0 border-b border-line px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <ArrowRightLeft className="h-4 w-4 text-brand" />
            Hand off this track
          </DialogTitle>
          <DialogDescription className="text-[12px] text-dim">
            Review or edit the summary of {turns.length} turn{turns.length === 1 ? "" : "s"} before
            priming the target agent&apos;s new session.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-dim">Hand off from</div>
            <div className="flex items-center gap-2 rounded-md border border-line bg-panel-2/50 px-2.5 py-2 text-[12.5px] text-ink">
              <AgentAvatar agentId={fromAgentId} size="xs" />
              <span>{ACP_AGENTS[fromAgentId].label}</span>
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-medium text-dim">Continue with</div>
            <div className="grid grid-cols-2 gap-1.5">
              {candidates.map(({ id, ready }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTarget(id)}
                  className={cn(
                    "flex items-center gap-2 rounded-md border px-2.5 py-2 text-left text-[12px] transition-colors motion-reduce:transition-none",
                    target === id
                      ? "border-brand bg-brand-soft text-ink"
                      : "border-line bg-canvas text-dim hover:text-ink",
                  )}
                >
                  <AgentAvatar agentId={id} size="xs" />
                  <span className="min-w-0 flex-1 truncate">{ACP_AGENTS[id].shortLabel}</span>
                  {!ready && <span className="text-[10px] text-dim">not installed</span>}
                </button>
              ))}
            </div>
          </div>

          {(hasHistory || concepts.length > 0 || failedPrompt) && (
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-dim">Include in handoff</div>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-[12px]">
                {hasHistory && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-ink">
                    <Checkbox
                      checked={includeHistory}
                      onCheckedChange={(checked) => {
                        setIncludeHistory(Boolean(checked));
                        setCustomPreview(null);
                      }}
                    />
                    <span>Recent context</span>
                  </label>
                )}
                {concepts.length > 0 && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-ink">
                    <Checkbox
                      checked={includeConcepts}
                      onCheckedChange={(checked) => {
                        setIncludeConcepts(Boolean(checked));
                        setCustomPreview(null);
                      }}
                    />
                    <span>Mastered concepts ({Math.min(concepts.length, 6)})</span>
                  </label>
                )}
                {failedPrompt && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-ink">
                    <Checkbox
                      checked={includeFailedPrompt}
                      onCheckedChange={(checked) => {
                        setIncludeFailedPrompt(Boolean(checked));
                        setCustomPreview(null);
                      }}
                    />
                    <span>Failed prompt</span>
                  </label>
                )}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-dim" htmlFor="handoff-note">
              Handoff note (optional)
            </label>
            <textarea
              id="handoff-note"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setCustomPreview(null);
              }}
              rows={2}
              placeholder="e.g. Focus on the invariant behind the last answer and quiz me next."
              className="w-full resize-none rounded-md border border-line bg-canvas px-2.5 py-2 text-[12.5px] text-ink outline-none placeholder:text-dim focus-visible:border-line-strong"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-dim" htmlFor="handoff-preview">
                Outgoing prompt preview
              </label>
              {customPreview !== null && (
                <button
                  type="button"
                  onClick={() => setCustomPreview(null)}
                  className="inline-flex items-center gap-1 text-[11px] text-dim transition-colors hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset preview
                </button>
              )}
            </div>
            <textarea
              id="handoff-preview"
              value={previewText}
              onChange={(e) => setCustomPreview(e.target.value)}
              rows={6}
              className="w-full resize-y rounded-md border border-line bg-canvas px-2.5 py-2 font-mono text-[11.5px] leading-relaxed text-ink outline-none focus-visible:border-line-strong"
            />
          </div>
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 border-t border-line bg-panel-2/40 px-5 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="accent"
            disabled={!target || !previewText.trim()}
            onClick={() => {
              if (target && previewText.trim()) onConfirm(target, previewText.trim());
            }}
          >
            Hand off to {target ? ACP_AGENTS[target].shortLabel : "agent"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
