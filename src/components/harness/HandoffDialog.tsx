"use client";

import * as React from "react";
import { ArrowRightLeft } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { cn } from "@/lib/utils";
import {
  ACP_AGENT_IDS,
  ACP_AGENTS,
  type AcpAgentId,
  type AcpBinaryStatus,
} from "@/lib/acp/protocol";

export function HandoffDialog({
  open,
  onOpenChange,
  fromAgentId,
  agentStatuses,
  turnCount,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fromAgentId: AcpAgentId;
  agentStatuses: AcpBinaryStatus[];
  turnCount: number;
  onConfirm: (toAgentId: AcpAgentId, note: string) => void;
}) {
  const [target, setTarget] = React.useState<AcpAgentId | null>(null);
  const [note, setNote] = React.useState("");

  const candidates = React.useMemo(
    () =>
      ACP_AGENT_IDS.filter((id) => id !== fromAgentId).map((id) => {
        const status = agentStatuses.find((s) => s.id === id);
        const isHttp = id === "local" || id === "api";
        return { id, ready: isHttp || Boolean(status?.installed) };
      }),
    [fromAgentId, agentStatuses],
  );

  React.useEffect(() => {
    if (!open) return;
    const preferred = candidates.find((c) => c.ready);
    setTarget(preferred?.id ?? candidates[0]?.id ?? null);
    setNote("");
  }, [open, candidates]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="max-w-[520px] gap-0 overflow-hidden border-line bg-panel p-0 text-ink sm:max-w-[520px]"
      >
        <DialogHeader className="border-b border-line px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <ArrowRightLeft className="h-4 w-4 text-brand" />
            Hand off this track
          </DialogTitle>
          <DialogDescription className="text-[12px] text-dim">
            A concise summary of {turnCount} turn{turnCount === 1 ? "" : "s"} (recent exchanges,
            learning mode, and mastered concepts) will prime the target agent&apos;s new session.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-5 py-4">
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

          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-dim" htmlFor="handoff-note">
              Handoff note (optional)
            </label>
            <textarea
              id="handoff-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="e.g. Focus on the invariant behind the last answer and quiz me next."
              className="w-full resize-none rounded-md border border-line bg-canvas px-2.5 py-2 text-[12.5px] text-ink outline-none placeholder:text-dim focus-visible:border-line-strong"
            />
          </div>
        </div>

        <DialogFooter className="mx-0 mb-0 border-t border-line bg-panel-2/40 px-5 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="accent"
            disabled={!target}
            onClick={() => {
              if (target) onConfirm(target, note);
            }}
          >
            Hand off to {target ? ACP_AGENTS[target].shortLabel : "agent"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
