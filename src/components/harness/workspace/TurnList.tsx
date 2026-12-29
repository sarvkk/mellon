"use client";

import * as React from "react";
import { Check, ChevronDown, ChevronUp, Copy, GitFork, Paperclip, RotateCcw, Undo2 } from "lucide-react";
import { reviewQueue, nextReview } from "@/lib/knowledge-graph";
import { toast } from "sonner";
import { modelConfigFor,  ACP_AGENTS, type AcpAgentId, type HarnessTurn } from "@/lib/acp/protocol";
import { formatModelLabel } from "@/lib/acp/model-label";
import { formatCost, turnUsageLabel } from "@/lib/acp/usage-analytics";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { CodeBlockDiff } from "@/components/beautiful-ui/CodeBlockDiff";
import { ContextCards } from "@/components/beautiful-ui/ContextCards";
import { LoadingState } from "@/components/beautiful-ui/LoadingState";
import { PermissionApprovalCard } from "@/components/beautiful-ui/ApprovalCard";
import { QuizChoices } from "@/components/beautiful-ui/QuizChoices";
import { ActivityTimeline } from "@/components/beautiful-ui/ActivityTimeline";
import { StreamingAnswer } from "@/components/beautiful-ui/StreamingAnswer";
import type { RuntimePermissionRequest } from "@/lib/client-runtime/types";
import { LabTurnContext } from "@/components/beautiful-ui/InteractiveLabBlock";
import type { WorkspaceShellContext } from "./workspace-types";

const EMPTY_PERMISSIONS: RuntimePermissionRequest[] = [];
const PROMPT_COLLAPSE_HEIGHT_PX = 180;
const PROMPT_OVERFLOW_BUFFER_PX = 20;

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
  const [promptExpanded, setPromptExpanded] = React.useState(false);
  const [promptOverflows, setPromptOverflows] = React.useState(false);
  const promptTextRef = React.useRef<HTMLParagraphElement | null>(null);
  const promptId = React.useId();

  React.useLayoutEffect(() => {
    const el = promptTextRef.current;
    if (!el) return;
    const measure = () => {
      setPromptOverflows(el.scrollHeight > PROMPT_COLLAPSE_HEIGHT_PX + PROMPT_OVERFLOW_BUFFER_PX);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const isPromptCollapsed = promptOverflows && !promptExpanded;

  const timestamp = formatTurnTimestamp(turn.createdAt);
  const hasActivity = Boolean(turn.isStreaming || turn.thinkingSteps.length || turn.toolCalls.length || turn.taskPlan);
  const toolFailed = turn.toolCalls.some(tool => tool.status === "error");
  const planNeedsApproval = turn.taskPlan?.steps.some(step => step.requiresApproval);
  const currentStep = turnPermissions.length ? "Waiting for approval" :
    turn.toolCalls.findLast(tool => tool.status === "running")?.title ||
    (turn.answerMarkdown ? "Writing answer" : turn.thinkingSteps.at(-1)?.label || "Working");
  const metaParts = [
    turn.sessionMode !== "default" ? turn.sessionMode : null,
    turnModelLabel || null,
    turn.usage
      ? `${turnUsageLabel(turn.usage)}${
          turn.usage.costUsd > 0 ? ` · ${formatCost(turn.usage.costUsd)}` : ""
        }`
      : null,
    !turn.isStreaming && turn.elapsedSeconds > 0 && !hasActivity
      ? formatTurnDuration(turn.elapsedSeconds)
      : null,
    !turn.isStreaming && turn.firstTextMs != null ? `first text ${formatTurnDuration(turn.firstTextMs / 1000)}` : null,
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
      <div className="group/prompt turn-prompt relative text-ink">
        <span className="turn-author">You</span>
        <div
          id={promptId}
          style={isPromptCollapsed ? { maxHeight: PROMPT_COLLAPSE_HEIGHT_PX } : undefined}
          className={isPromptCollapsed ? "overflow-hidden" : undefined}
        >
          <p
            ref={promptTextRef}
            className="text-[14.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"
          >
            {turn.prompt}
          </p>
        </div>
        {promptOverflows && (
          <button
            type="button"
            onClick={() => setPromptExpanded((expanded) => !expanded)}
            aria-controls={promptId}
            aria-expanded={promptExpanded}
            className="mt-1 ml-auto flex items-center gap-1 rounded-md px-1 py-1 text-xs font-medium hover:bg-ink/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
          >
            {promptExpanded ? "Show less" : "Show full message"}
            {promptExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        )}
        {turn.attachments && turn.attachments.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {turn.attachments.map((attachment, index) => (
              <span
                key={`${attachment.name}-${index}`}
                className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium"
              >
                <Paperclip className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate" title={attachment.name}>
                  {attachment.name}
                </span>
              </span>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={handleCopyPrompt}
          aria-label="Copy prompt"
          title="Copy prompt"
          className="turn-copy absolute inline-flex size-8 items-center justify-center rounded-md text-dim opacity-0 transition-opacity group-hover/prompt:opacity-100 hover:bg-panel-2 hover:text-ink focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        >
          {copiedPrompt ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
        </button>
      </div>

      <div className="turn-response flex gap-4">
        <div className="turn-avatar w-10 shrink-0 pt-0.5" aria-hidden>
          <AgentAvatar agentId={turn.agentId} size="xs" />
        </div>

        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-x-2">
              <h2 className="shrink-0 text-[13px] font-medium text-ink">
                <span className="sr-only">Response {turnIndex + 1} from </span>
                {ACP_AGENTS[turn.agentId]?.shortLabel ?? turn.agentId}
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
                  className="min-w-0 whitespace-normal font-mono text-[11px] tabular-nums text-dim/85"
                >
                  {metaLine}
                </span>
              )}
            </div>
            {!turn.isStreaming && (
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

          {hasActivity && (
            <details className="min-w-0 space-y-2 text-sm" open={planNeedsApproval || undefined}>
              <summary className="cursor-pointer rounded text-xs text-dim focus-visible:outline-brand">
                <span className="inline-flex w-[94%] items-center gap-2 align-middle">
                  <span className="min-w-0 flex-1 truncate">{turn.isStreaming ? currentStep : "Agent activity"}</span>
                  {toolFailed && <span className="shrink-0 text-danger">Tool failed</span>}
                  {turn.taskPlan && <span className="shrink-0">Plan</span>}
                  {turn.isStreaming ?
                    <LoadingState label="" waitingForText={!turn.answerMarkdown && !turnPermissions.length && !turn.toolCalls.length} elapsedSeconds={turn.elapsedSeconds} createdAt={turn.createdAt} /> :
                    <span className="shrink-0 tabular-nums">{formatTurnDuration(turn.elapsedSeconds)}</span>}
                </span>
              </summary>
              <ActivityTimeline turn={turn} onRunApprovedStep={onRunApprovedStep} />
            </details>
          )}

          {turnPermissions.map((perm) => (
            <PermissionApprovalCard
              key={perm.requestId}
              request={perm}
              onResolve={(reqId, optionId) => onResolvePermission(turn.id, reqId, optionId)}
            />
          ))}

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

  const forecast = React.useMemo(() => {
    if (isStreaming || !ctx.activeSessionId) return;
    return nextReview(reviewQueue(ctx.knowledgeGraph, ctx.activeProject?.id, ctx.activeSessionId));
  }, [ctx.knowledgeGraph, ctx.activeSessionId, ctx.activeProject?.id, isStreaming]);

  const activeModelLabel = formatModelLabel(
    agentId,
    activeModel,
    modelConfigFor(agentSessions?.[agentId])?.options,
  );
  const retryTitle = `Retry with ${ACP_AGENTS[agentId]?.shortLabel ?? agentId}${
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
            <LabTurnContext.Provider value={turn.id}>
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
              {turnIndex === turns.length - 1 && !isStreaming && !turn.isStreaming && turn.learningMode === "quiz" && (
                <QuizChoices markdown={turn.answerMarkdown} onAnswer={handleRetry} />
              )}
              {turnIndex === turns.length - 1 && forecast && (
                <p className="px-3 py-2 text-xs text-dim [overflow-wrap:anywhere]">
                  Next review · <strong className="text-ink">{forecast.label}</strong> · {forecast.dueAt ? new Date(forecast.dueAt).toLocaleString() : "Due now"}
                </p>
              )}
            </LabTurnContext.Provider>
          </div>
        );
      })}
    </div>
  );
}
