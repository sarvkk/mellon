"use client";

import * as React from "react";
import { Check, Copy, GitFork, RotateCcw, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { ACP_AGENTS, type AcpAgentId, type HarnessTurn } from "@/lib/acp/protocol";
import { formatModelLabel } from "@/lib/acp/model-label";
import { formatCost, formatTokens } from "@/lib/acp/usage-analytics";
import { modelConfigFor } from "./useWorkspaceDerived";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { CodeBlockDiff } from "@/components/beautiful-ui/CodeBlockDiff";
import { ContextCards } from "@/components/beautiful-ui/ContextCards";
import { LoadingState } from "@/components/beautiful-ui/LoadingState";
import { PermissionApprovalCard } from "@/components/beautiful-ui/ApprovalCard";
import { StreamingAnswer } from "@/components/beautiful-ui/StreamingAnswer";
import { TaskPlan } from "@/components/beautiful-ui/TaskPlan";
import { ThinkingTrace } from "@/components/beautiful-ui/ThinkingTrace";
import { ToolChips } from "@/components/beautiful-ui/ToolChips";
import type { RuntimePermissionRequest } from "@/lib/client-runtime/types";
import type { WorkspaceShellContext } from "./workspace-types";

const EMPTY_PERMISSIONS: RuntimePermissionRequest[] = [];

function formatTurnDuration(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return rem === 60 ? `${mins + 1}m` : `${mins}m ${rem}s`;
}

function formatTurnTimestamp(iso: string): { short: string; full: string } | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const short = sameDay
    ? time
    : `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
  const full = date.toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
  return { short, full };
}

interface TurnItemProps {
  turn: HarnessTurn;
  turnIndex: number;
  turnModelLabel: string;
  retryTitle: string;
  isGlobalStreaming: boolean;
  turnPermissions: RuntimePermissionRequest[];
  onRevertCheckpoint: (turn: HarnessTurn) => void;
  onRetry: (prompt: string, learningMode: HarnessTurn["learningMode"]) => void;
  onFork: (turnIndex: number) => void;
  onResolvePermission: (turnId: string, requestId: string, optionId: string | null) => void;
  onRunApprovedStep: (stepTitle: string) => void;
  onFollowUp: (prompt: string) => void;
}

const TurnItem = React.memo(function TurnItem({
  turn,
  turnIndex,
  turnModelLabel,
  retryTitle,
  isGlobalStreaming,
  turnPermissions,
  onRevertCheckpoint,
  onRetry,
  onFork,
  onResolvePermission,
  onRunApprovedStep,
  onFollowUp,
}: TurnItemProps) {
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);

  const timestamp = formatTurnTimestamp(turn.createdAt);
  const metaParts = [
    turn.sessionMode !== "default" ? turn.sessionMode : null,
    turnModelLabel || null,
    turn.usage
      ? `${formatTokens(turn.usage.totalTokens)} tok${
          turn.usage.costUsd > 0 ? ` · ${formatCost(turn.usage.costUsd)}` : ""
        }`
      : null,
    !turn.isStreaming && turn.elapsedSeconds > 0 && turn.thinkingSteps.length === 0
      ? formatTurnDuration(turn.elapsedSeconds)
      : null,
    timestamp?.short ?? null,
  ].filter(Boolean);
  const metaLine = metaParts.join(" · ");
  const metaTitle = timestamp ? `${metaLine} (${timestamp.full})` : metaLine;

  const handleCopyPrompt = () => {
    navigator.clipboard?.writeText(turn.prompt).then(
      () => {
        setCopiedPrompt(true);
        window.setTimeout(() => setCopiedPrompt(false), 1400);
      },
      () => toast.error("Could not copy prompt."),
    );
  };

  return (
    <article id={`turn-${turn.id}`} className="group/turn scroll-mt-6 pb-10">
      {/* Prompt */}
      <div className="group/prompt flex flex-col gap-1.5 border-b border-line pb-4 sm:flex-row sm:gap-4 sm:pb-5">
        <span className="w-10 shrink-0 pt-1 text-[11px] font-medium text-dim">
          You
        </span>
        <div className="min-w-0 flex-1">
          {turn.attachments && turn.attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {turn.attachments.map((attachment, index) => (
                <span
                  key={`${attachment.name}-${index}`}
                  className="inline-flex max-w-[240px] items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 font-mono text-[10.5px] text-dim"
                >
                  <span className="truncate" title={attachment.name}>
                    {attachment.name}
                  </span>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-[14.5px] leading-relaxed text-ink">
              {turn.prompt}
            </p>
            <button
              type="button"
              onClick={handleCopyPrompt}
              aria-label="Copy prompt"
              title="Copy prompt"
              className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-dim opacity-0 transition-opacity hover:bg-panel-2 hover:text-ink focus-visible:opacity-100 group-hover/prompt:opacity-100 [@media(hover:none)]:opacity-100"
            >
              {copiedPrompt ? (
                <Check className="h-3 w-3 text-ok" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Response */}
      <div className="flex gap-4 pt-5">
        <div className="hidden w-10 shrink-0 pt-0.5 sm:flex sm:justify-start" aria-hidden>
          <AgentAvatar agentId={turn.agentId} size="xs" />
        </div>

        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-x-2">
              <h2 className="shrink-0 text-[13px] font-medium text-ink">
                <span className="sr-only">Response {turnIndex + 1} from </span>
                {ACP_AGENTS[turn.agentId].shortLabel}
              </h2>
              <span
                className="shrink-0 font-mono text-[11px] font-medium"
                style={{
                  color: "var(--mode-accent)",
                  ["--mode-accent" as string]: `var(--mode-${turn.learningMode})`,
                }}
              >
                /{turn.learningMode}
              </span>
              {metaLine && (
                <span
                  title={metaTitle}
                  className="min-w-0 truncate font-mono text-[11px] tabular-nums text-dim/85"
                >
                  {metaLine}
                </span>
              )}
            </div>
            {turn.isStreaming ? (
              <LoadingState
                label="Working"
                elapsedSeconds={turn.elapsedSeconds}
                createdAt={turn.createdAt}
              />
            ) : (
              <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity focus-within:opacity-100 group-hover/turn:opacity-100">
                {turn.checkpoint && turn.learningMode === "code" && (
                  <button
                    type="button"
                    disabled={isGlobalStreaming}
                    onClick={() => onRevertCheckpoint(turn)}
                    title="Revert files to the hidden Git checkpoint captured before this turn"
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-40"
                  >
                    <Undo2 className="h-3 w-3" aria-hidden />
                    <span>Revert files</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isGlobalStreaming}
                  onClick={() => onRetry(turn.prompt, turn.learningMode)}
                  title={retryTitle}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={() => onFork(turnIndex)}
                  title="Fork track from this turn"
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                >
                  <GitFork className="h-3 w-3" aria-hidden />
                  <span>Fork</span>
                </button>
              </div>
            )}
          </div>

          <ThinkingTrace
            steps={turn.thinkingSteps}
            elapsedSeconds={turn.elapsedSeconds}
            isStreaming={turn.isStreaming}
          />

          <ToolChips tools={turn.toolCalls} isStreaming={turn.isStreaming} />

          {turnPermissions.map((perm) => (
            <PermissionApprovalCard
              key={perm.requestId}
              request={perm}
              onResolve={(reqId, optionId) => onResolvePermission(turn.id, reqId, optionId)}
            />
          ))}

          {turn.taskPlan && (
            <TaskPlan
              title={turn.taskPlan.title}
              initialSteps={turn.taskPlan.steps}
              onRunApprovedStep={onRunApprovedStep}
            />
          )}

          <StreamingAnswer
            markdown={turn.answerMarkdown}
            sources={turn.sources}
            followUps={turn.followUps}
            isStreaming={turn.isStreaming}
            onFollowUp={onFollowUp}
          />

          {turn.codeSnippet && <CodeBlockDiff snippet={turn.codeSnippet} />}

          <ContextCards chunks={turn.contextChunks} />

          {turn.isStreaming && !turn.answerMarkdown && (
            <div className="space-y-2 pt-0.5" aria-live="polite">
              <p className="text-[12.5px] text-dim">Waiting for the first token…</p>
              <div className="flex max-w-sm flex-col gap-1.5" aria-hidden>
                <div className="h-2 w-4/5 animate-pulse rounded-full bg-panel-2 motion-reduce:animate-none" />
                <div className="h-2 w-3/5 animate-pulse rounded-full bg-panel-2/70 motion-reduce:animate-none" />
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
});

export function TurnList({ ctx }: { ctx: WorkspaceShellContext }) {
  // The virtualizer mutates its item measurements in place. Opt out of React
  // Compiler memoization here so getTotalSize()/getVirtualItems() are read on
  // every virtualizer update instead of freezing at the initial estimate.
  "use no memo";
  const {
    activeModel,
    agentId,
    agentSessions,
    forkFromTurn,
    handleFollowUp,
    handleResolvePermission,
    handleRevertCheckpointClick,
    isStreaming,
    pendingPermissions,
    runPrompt,
    turns,
    turnsVirtualizer,
  } = ctx;

  const activeModelLabel = formatModelLabel(
    agentId,
    activeModel,
    modelConfigFor(agentSessions?.[agentId])?.options,
  );
  const retryTitle = `Retry with ${ACP_AGENTS[agentId].shortLabel}${
    activeModelLabel ? ` · ${activeModelLabel}` : ""
  }`;

  const handleRetry = React.useCallback(
    (prompt: string, learningMode: HarnessTurn["learningMode"]) => {
      void runPrompt(prompt, learningMode);
    },
    [runPrompt],
  );

  const handleResolve = React.useCallback(
    (turnId: string, requestId: string, optionId: string | null) => {
      void handleResolvePermission(turnId, requestId, optionId);
    },
    [handleResolvePermission],
  );

  const handleRunApprovedStep = React.useCallback(
    (stepTitle: string) => {
      void runPrompt(`/quiz Run checkpoint for: ${stepTitle}`, "quiz");
    },
    [runPrompt],
  );

  const modelOptionsByAgent = React.useMemo(() => {
    const out: Partial<Record<AcpAgentId, ReturnType<typeof modelConfigFor>>> = {};
    if (agentSessions) {
      for (const id of Object.keys(agentSessions) as AcpAgentId[]) {
        out[id] = modelConfigFor(agentSessions[id]);
      }
    }
    return out;
  }, [agentSessions]);

  return (
    <div
      style={{
        height: `${turnsVirtualizer.getTotalSize()}px`,
        position: "relative",
        width: "100%",
      }}
    >
      {turnsVirtualizer.getVirtualItems().map((virtualRow) => {
        const turnIndex = virtualRow.index;
        const turn = turns[turnIndex];
        if (!turn) return null;
        const turnModelLabel = formatModelLabel(
          turn.agentId,
          turn.model,
          modelOptionsByAgent[turn.agentId]?.options,
        );
        const turnPermissions = pendingPermissions[turn.id] ?? EMPTY_PERMISSIONS;
        return (
          <div
            key={turn.id}
            data-index={virtualRow.index}
            ref={turnsVirtualizer.measureElement}
            className="absolute top-0 left-0 w-full"
            style={{ transform: `translateY(${virtualRow.start}px)` }}
          >
            <TurnItem
              turn={turn}
              turnIndex={turnIndex}
              turnModelLabel={turnModelLabel}
              retryTitle={retryTitle}
              isGlobalStreaming={isStreaming}
              turnPermissions={turnPermissions}
              onRevertCheckpoint={handleRevertCheckpointClick}
              onRetry={handleRetry}
              onFork={forkFromTurn}
              onResolvePermission={handleResolve}
              onRunApprovedStep={handleRunApprovedStep}
              onFollowUp={handleFollowUp}
            />
          </div>
        );
      })}
    </div>
  );
}
