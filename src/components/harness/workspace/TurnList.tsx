"use client";

import * as React from "react";
import { ACP_AGENTS } from "@/lib/acp/protocol";
import { formatModelLabel } from "@/lib/acp/model-label";
import { modelConfigFor } from "./useWorkspaceDerived";
import { CodeBlockDiff } from "@/components/beautiful-ui/CodeBlockDiff";
import { ContextCards } from "@/components/beautiful-ui/ContextCards";
import { LoadingState } from "@/components/beautiful-ui/LoadingState";
import { PermissionApprovalCard } from "@/components/beautiful-ui/ApprovalCard";
import { StreamingAnswer } from "@/components/beautiful-ui/StreamingAnswer";
import { TaskPlan } from "@/components/beautiful-ui/TaskPlan";
import { ThinkingTrace } from "@/components/beautiful-ui/ThinkingTrace";
import { ToolChips } from "@/components/beautiful-ui/ToolChips";
import { formatCost, formatTokens } from "@/components/harness/UsageDialog";
import type { WorkspaceShellContext } from "./workspace-types";

export function TurnList({ ctx }: { ctx: WorkspaceShellContext }) {
  // The virtualizer mutates its item measurements in place. Opt out of React
  // Compiler memoization here so getTotalSize()/getVirtualItems() are read on
  // every virtualizer update instead of freezing at the initial estimate.
  "use no memo";
  const { activeModel, agentId, agentSessions, forkFromTurn, handleFollowUp, handleResolvePermission, handleRevertCheckpointClick, isStreaming, pendingPermissions, runPrompt, turns, turnsVirtualizer } = ctx;
  const activeModelLabel = formatModelLabel(
    agentId,
    activeModel,
    modelConfigFor(agentSessions?.[agentId])?.options,
  );

  return (
    <>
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
                    modelConfigFor(agentSessions?.[turn.agentId])?.options,
                  );
                  const metaParts = [
                    turn.sessionMode !== "default" ? turn.sessionMode : null,
                    turnModelLabel || null,
                    turn.usage
                      ? `${formatTokens(turn.usage.totalTokens)} tok${
                          turn.usage.costUsd > 0 ? ` · ${formatCost(turn.usage.costUsd)}` : ""
                        }`
                      : null,
                  ].filter(Boolean);
                  const metaLine = metaParts.join(" · ");
                  return (
                    <div
                      key={turn.id}
                      data-index={virtualRow.index}
                      ref={turnsVirtualizer.measureElement}
                      className="absolute top-0 left-0 w-full"
                      style={{ transform: `translateY(${virtualRow.start}px)` }}
                    >
                      <article id={`turn-${turn.id}`} className="scroll-mt-6 pb-10">
                        {/* Prompt */}
                        <div className="flex flex-col gap-1 border-b border-line pb-4 sm:flex-row sm:gap-4 sm:pb-5">
                          <span className="w-10 shrink-0 pt-0.5 text-[11px] font-medium text-dim">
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
                                    <span className="truncate" title={attachment.name}>{attachment.name}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                            <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-[14.5px] leading-relaxed text-ink">
                              {turn.prompt}
                            </p>
                          </div>
                        </div>

                        {/* Response */}
                        <div className="flex gap-4 pt-5">
                          <div className="hidden w-10 shrink-0 sm:block" aria-hidden />

                          <div className="min-w-0 flex-1 space-y-4">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-center gap-x-2">
                                <h2 className="shrink-0 text-[13px] font-medium text-ink">
                                  <span className="sr-only">Response {turnIndex + 1} from </span>
                                  {ACP_AGENTS[turn.agentId].shortLabel}
                                </h2>
                                <span
                                  className="shrink-0 font-mono text-[11px]"
                                  style={{
                                    color: "var(--mode-accent)",
                                    ["--mode-accent" as string]: `var(--mode-${turn.learningMode})`,
                                  }}
                                >
                                  /{turn.learningMode}
                                </span>
                                {metaLine && (
                                  <span
                                    title={metaLine}
                                    className="min-w-0 truncate font-mono text-[11px] tabular-nums text-dim/85"
                                  >
                                    {metaLine}
                                  </span>
                                )}
                              </div>
                              {turn.isStreaming ? (
                                <LoadingState label="Working" elapsedSeconds={turn.elapsedSeconds} />
                              ) : (
                                <div className="flex shrink-0 items-center gap-1">
                                  {turn.checkpoint && turn.learningMode === "code" && (
                                    <button
                                      type="button"
                                      disabled={isStreaming}
                                      onClick={() => handleRevertCheckpointClick(turn)}
                                      title="Revert files to the hidden Git checkpoint captured before this turn"
                                      className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-40"
                                    >
                                      <span>Revert files</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={isStreaming}
                                    onClick={() => void runPrompt(turn.prompt, turn.learningMode)}
                                    title={`Retry with ${ACP_AGENTS[agentId].shortLabel}${activeModelLabel ? ` · ${activeModelLabel}` : ""}`}
                                    className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-40"
                                  >
                                    <span>Retry</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => forkFromTurn(turnIndex)}
                                    title="Fork track from this turn"
                                    className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                                  >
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

                            {(pendingPermissions[turn.id] ?? []).map((perm) => (
                              <PermissionApprovalCard
                                key={perm.requestId}
                                request={perm}
                                onResolve={(reqId, optionId) =>
                                  void handleResolvePermission(turn.id, reqId, optionId)
                                }
                              />
                            ))}

                            {turn.taskPlan && (
                              <TaskPlan
                                title={turn.taskPlan.title}
                                initialSteps={turn.taskPlan.steps}
                                onRunApprovedStep={(stepTitle) =>
                                  runPrompt(`/quiz Run checkpoint for: ${stepTitle}`, "quiz")
                                }
                              />
                            )}

                            <StreamingAnswer
                              markdown={turn.answerMarkdown}
                              sources={turn.sources}
                              followUps={turn.followUps}
                              isStreaming={turn.isStreaming}
                              onFollowUp={handleFollowUp}
                            />

                            {turn.codeSnippet && <CodeBlockDiff snippet={turn.codeSnippet} />}

                            <ContextCards chunks={turn.contextChunks} />

                            {turn.isStreaming && !turn.answerMarkdown && (
                              <p className="text-[13px] text-dim">Waiting for the first token…</p>
                            )}
                          </div>
                        </div>
                      </article>
                    </div>
                  );
                })}
              </div>

    </>
  );
}
