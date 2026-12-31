import { EMPTY_KNOWLEDGE_GRAPH } from "@/lib/knowledge-graph";
import { ROADMAP_POLICY, roadmapContext } from "@/lib/roadmap";
import { type TutorContext } from "./tutor-context";
import crypto from "node:crypto";
import { cancelLiveAcpPrompt, estimateTurnCostUsdForAgent, runLiveAcpPrompt } from "@/lib/acp/manager";
import {
  ACP_AGENT_IDS,
  contextLimitForModel,
  type AcpAgentId,
  type AcpSessionMode,
  type LearningMode,
  type UsageSnapshot,
  type AcpAttachment,
  TEXT_ATTACHMENT_NAME_RE,
} from "@/lib/acp/protocol";
import {
  DEFAULT_HTTP_PROVIDERS,
  isHttpAgentId,
  runHttpProviderPrompt,
  type HttpProviderConfig,
  type HttpTurnHistoryItem,
} from "@/lib/llm/providers";
import { buildProjectContextPrompt } from "@/lib/projects-server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { getHttpToolDefinitions, executeHttpTool } from "@/lib/llm/tools";
import { buildStudySystemPrompt } from "@/lib/llm/providers/config";
import { hydrateProviderConfig } from "@/lib/secrets";
import { KNOWLEDGE_GRAPH_SYSTEM_INSTRUCTION } from "@/lib/knowledge-graph";
import { loadKnowledgeGraphFromStore } from "@/lib/knowledge-graph-store";
import { buildGraphMemoryContext } from "@/lib/learner-memory";
import {
  appendTurnEvent,
  cancelTurnForTrack,
  completeTurn,
  createTurn,
  getActiveTurnForTrack,
  getTurn,
  initializeTurnJournal,
  setTurnCancelHandler,
  type LiveTurn,
  type TurnStatus,
} from "@/lib/acp/turn-broker";
import { getWorkerLanes } from "@/lib/acp/worker-lanes";
import type { StreamRequest } from "@/lib/wire";
import { getMellonHome } from "@/lib/backup";
import { createWorkspaceCheckpoint } from "@/lib/checkpoints";
import { buildNotesSystemInstruction } from "@/lib/notes";

const VALID_AGENTS = new Set<AcpAgentId>(ACP_AGENT_IDS);

export class TurnStartError extends Error {
  readonly status: number;
  readonly activeTurnId?: string;
  constructor(message: string, status: number, activeTurnId?: string) {
    super(message);
    this.name = "TurnStartError";
    this.status = status;
    this.activeTurnId = activeTurnId;
  }
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/** `/explain` etc. are Mellon commands, not text for the agent's own prompt. */
export function stripLearningSlashCommand(prompt: string): string {
  const stripped = prompt.replace(/^\/(?:explain|plan|feynman|quiz|code|crucible)\b\s*/i, "").trim();
  return stripped || prompt.trim();
}



interface TurnContext {
  agentId: AcpAgentId;
  trackId: string;
  prompt: string;
  sessionMode: AcpSessionMode;
  learningMode: LearningMode;
  model?: string;
  effort?: string;
  projectId?: string;
  serviceTier?: string;
  cwd?: string;
  combinedExtraPrompt: string;
  tutorContext: TutorContext;
  providerConfig?: HttpProviderConfig;
  history: HttpTurnHistoryItem[];
  attachments: AcpAttachment[];
}

export function parseFromSeq(raw: unknown): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : 0;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

async function executeTurn(turn: LiveTurn, ctx: TurnContext): Promise<void> {
  const {
    agentId,
    trackId,
    prompt,
    sessionMode,
    learningMode,
    model,
    effort,
    cwd,
    combinedExtraPrompt,
    providerConfig,
    history,
    attachments,
  } = ctx;
  const turnId = turn.turnId;

  let terminal = false;
  let receivedLiveUsage = false;
  let lastUsage: Partial<UsageSnapshot> = {};
  const startedAt = performance.now();
  let waitingForText = true;
  let streamedChars = 0;
  let thinkingChars = 0;
  let liveModel = model;
  let textBoundary = false;
  const limit = contextLimitForModel(agentId, model);
  const providerPrompt = stripLearningSlashCommand(prompt);
  const studySystemPrompt = buildStudySystemPrompt(learningMode, undefined, combinedExtraPrompt);

  const finishCancelled = () => {
    if (terminal) return;
    terminal = true;
    appendTurnEvent(turnId, "done", { mode: "live", cancelled: true });
    completeTurn(turnId, "done");
  };

  // Keep consecutive chunks together, but close the step when the agent acts or replies.
  let thinkingStep = 0;
  let activeThinkingId: string | undefined;
  const finishThinking = () => {
    if (!activeThinkingId) return;
    appendTurnEvent(turnId, "thinking", {
      id: activeThinkingId,
      category: "reasoning",
      label: "",
      status: "done",
    });
    activeThinkingId = undefined;
  };

  const callbacks = {
    onWire: (direction: "out" | "in", payload: unknown) =>
      appendTurnEvent(turnId, "wire", {
        timestamp: new Date().toISOString(),
        direction,
        payload: JSON.stringify(payload)?.length > 65_536 ? { omitted: "Large ACP frame" } : payload,
      }),
    onThinking: (text: string) => {
      if (!text || (!activeThinkingId && !text.trim())) return;
      activeThinkingId ??= `live-thinking-${agentId}-${++thinkingStep}`;
      thinkingChars += text.length;
      if (streamedChars > 0) textBoundary = true;
      appendTurnEvent(turnId, "thinking", {
        id: activeThinkingId,
        category: "reasoning",
        label: text.slice(-8000),
        status: "running",
      });
    },
    onTextDelta: (chunk: string) => {
      if (!chunk) return;
      if (chunk.trim()) finishThinking();
      if (streamedChars > 0 && textBoundary && chunk.trim()) {
        appendTurnEvent(turnId, "delta", { text: "\n\n" });
      }
      if (chunk.trim()) textBoundary = false;
      streamedChars += chunk.length;
      if (waitingForText && chunk.trim()) {
        waitingForText = false;
        appendTurnEvent(turnId, "delta", {text: chunk, firstTextMs: Math.round(performance.now()-startedAt)});
      } else {
        appendTurnEvent(turnId, "delta", { text: chunk });
      }
    },
    onUsage: (partial: Partial<UsageSnapshot>) => {
      receivedLiveUsage = true;
      lastUsage = {
        ...lastUsage,
        ...partial,
      };
      const inputTokens = lastUsage.inputTokens ?? 0;
      const outputTokens = lastUsage.outputTokens ?? 0;
      const reasoningTokens = lastUsage.reasoningTokens ?? 0;
      const cachedReadTokens = lastUsage.cachedReadTokens ?? 0;
      const totalTokens = lastUsage.totalTokens ?? inputTokens + outputTokens + reasoningTokens;
      const contextLimit = lastUsage.contextLimit ?? contextLimitForModel(agentId, liveModel);
      const contextUsed = lastUsage.contextUsed ?? totalTokens;
      const snapshot: UsageSnapshot = {
        inputTokens,
        outputTokens,
        reasoningTokens,
        cachedReadTokens,
        totalTokens,
        contextUsed,
        contextLimit,
        costUsd:
          lastUsage.costUsd ??
          estimateTurnCostUsdForAgent(
            agentId, liveModel,
            // Match the analytics estimator's 10% cached-input weight.
            agentId === "codex" ? inputTokens - Math.min(inputTokens, cachedReadTokens) * 0.9 : inputTokens,
            outputTokens,
          ),
        currency: lastUsage.currency ?? "USD",
        estimated: false,
      };
      appendTurnEvent(turnId, "usage", snapshot);
    },
    onDone: () => {
      if (terminal) return;
      if (turn.cancelled) {
        finishCancelled();
        return;
      }
      terminal = true;
      if (!receivedLiveUsage) {
        const inputTokens = estimateTokens(prompt) + 320;
        const outputTokens = Math.max(1, Math.ceil(streamedChars / 4));
        const reasoningTokens = Math.ceil(thinkingChars / 4);
        const totalTokens = inputTokens + outputTokens + reasoningTokens;
        const snapshot: UsageSnapshot = {
          inputTokens,
          outputTokens,
          reasoningTokens,
          cachedReadTokens: 0,
          totalTokens,
          contextUsed: totalTokens,
          contextLimit: contextLimitForModel(agentId, liveModel) || limit,
          costUsd: estimateTurnCostUsdForAgent(agentId, liveModel, inputTokens, outputTokens),
          currency: "USD",
          estimated: true,
        };
        appendTurnEvent(turnId, "usage", snapshot);
      }
      appendTurnEvent(turnId, "done", { mode: "live" });
      completeTurn(turnId, "done");
    },
    onError: (message: string) => {
      if (terminal) return;
      if (turn.cancelled) {
        finishCancelled();
        return;
      }
      terminal = true;
      appendTurnEvent(turnId, "error", { message });
      completeTurn(turnId, "error");
    },
    onToolEvent: (event: {
      id: string;
      title: string;
      kind?: string;
      status: "running" | "done" | "error";
      detail?: string;
    }) => {
      finishThinking();
      if (streamedChars > 0) textBoundary = true;
      appendTurnEvent(turnId, "tool", {
        id: event.id,
        tool: event.kind || "tool",
        title: event.title,
        subtitle: event.detail,
        status: event.status,
      });
    },
    onPermissionRequest: (request: unknown) => appendTurnEvent(turnId, "permission", request),
    onSession: (info: {
      sessionId?: string;
      configOptions?: { id?: string; category?: string; currentValue?: string }[];
    }) => {
      const configOptions = Array.isArray(info.configOptions) ? info.configOptions : [];
      const mOpt = configOptions.find((c) => c.id === "model" || c.category === "model");
      if (mOpt?.currentValue) liveModel = mOpt.currentValue;
      appendTurnEvent(turnId, "session", info);
    },
  };

  try {
    // Hidden Git-ref checkpoints in /code mode so learners can revert agent edits
    // without polluting their branch history.
    if (learningMode === "code" && cwd) {
      try {
        const checkpoint = await createWorkspaceCheckpoint(cwd, {
          trackId,
          turnId,
          label: `Before /code turn`,
        });
        if (checkpoint) appendTurnEvent(turnId, "checkpoint", checkpoint);
      } catch {
        // Not a git repo, or git is unavailable: code turns still work.
      }
    }
    if (turn.cancelled || turn.status !== "running") {
      if (turn.cancelled) finishCancelled();
      return;
    }
    if (isHttpAgentId(agentId)) {
      const abortController = new AbortController();
      setTurnCancelHandler(turnId, () => {
        turn.cancelled = true;
        abortController.abort();
      });
      const projectContext = cwd ? buildProjectContextPrompt(cwd, learningMode) : undefined;
      await runHttpProviderPrompt({
        providerId: agentId,
        config: providerConfig ?? DEFAULT_HTTP_PROVIDERS[agentId],
        prompt: [
          ctx.tutorContext.roadmap,
          ctx.tutorContext.memory,
          ctx.tutorContext.notes,
          providerPrompt,
        ].filter(Boolean).join("\n\n"),
        model,
        learningMode,
        projectContext,
        extraSystemPrompt: combinedExtraPrompt,
        cwd,
        sessionMode,
        tools: getHttpToolDefinitions(sessionMode),
        executeTool: executeHttpTool,
        history,
        attachments,
        signal: abortController.signal,
        callbacks,
      });
    } else {
      setTurnCancelHandler(turnId, () => {
        cancelLiveAcpPrompt(agentId, trackId, cwd);
      });
      await runLiveAcpPrompt({
        agentId,
        trackId,
        prompt: providerPrompt,
        projectId: ctx.projectId,
        learningMode,
        serviceTier: ctx.serviceTier,
        systemContext: studySystemPrompt,
        tutorContext: ctx.tutorContext,
        sessionMode,
        model,
        effort,
        cwd,
        attachments,
        callbacks,
      });
    }
  } catch (err) {
    if (turn.cancelled) {
      finishCancelled();
    } else if (!terminal) {
      terminal = true;
      const message = err instanceof Error ? err.message : "Live ACP bridge error";
      appendTurnEvent(turnId, "error", { message });
      completeTurn(turnId, "error");
    }
  } finally {
    if (!terminal) {
      if (turn.cancelled) finishCancelled();
      else {
        terminal = true;
        appendTurnEvent(turnId, "error", { message: "Turn ended without a completion event." });
        completeTurn(turnId, "error");
      }
    }
  }
}

/**
 * Validates a turn request, replays/resumes when possible, or creates a new
 * server-owned turn that runs detached from the transport that opened it.
 */
export async function openAcpTurn(
  body: StreamRequest,
): Promise<{ turn: LiveTurn; attached: boolean; fromSeq: number }> {
  const fromSeq = parseFromSeq(body.cursor);

  const resumeTurnId = typeof body.resumeTurnId === "string" ? body.resumeTurnId.trim() : "";
  if (resumeTurnId) {
    initializeTurnJournal(getMellonHome());
    const existing = getTurn(resumeTurnId);
    if (!existing) {
      throw new TurnStartError("Turn not found or expired.", 404);
    }
    return { turn: existing, attached: true, fromSeq };
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    throw new TurnStartError("prompt is required.", 400);
  }

  const rawAgent = typeof body.agentId === "string" ? body.agentId : "agy";
  if (!VALID_AGENTS.has(rawAgent as AcpAgentId)) {
    throw new TurnStartError(`Unknown agentId: ${rawAgent}`, 400);
  }
  const agentId = rawAgent as AcpAgentId;
  const trackId = typeof body.trackId === "string" && body.trackId.trim() ? body.trackId.trim() : "default";
  const sessionMode: AcpSessionMode = body.sessionMode || "plan";
  const learningMode: LearningMode = body.learningMode || "explain";
  const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined;
  const effort = typeof body.effort === "string" && body.effort.trim() ? body.effort.trim() : undefined;
  const cwd = typeof body.cwd === "string" && body.cwd.trim() ? body.cwd.trim() : undefined;
  const learnerPrompt =
    typeof body.learnerPrompt === "string" && body.learnerPrompt.trim()
      ? body.learnerPrompt.trim().slice(0, 4000)
      : undefined;
  const history: HttpTurnHistoryItem[] = Array.isArray(body.history)
    ? body.history
        .filter((h) => h && typeof h.prompt === "string")
        .slice(-20)
        .map((h) => ({ prompt: h.prompt, answer: typeof h.answer === "string" ? h.answer : "" }))
    : [];
  const askingProgress = /\b(?:what(?:['’]s| is|s)? (?:left|next|remaining)|roadmap|my progress|where (?:were|are|am) (?:we|i)|what evidence)\b/i.test(prompt);
  const projectId =
    typeof body.projectId === "string" && body.projectId.trim() ? body.projectId.trim() : undefined;
  let graphMemorySection: string | undefined;
  try {
    const graph = askingProgress ? EMPTY_KNOWLEDGE_GRAPH : await loadKnowledgeGraphFromStore();
    const recent = graph.nodes.flatMap(node => {
      const last = node.evidence.findLast(e => e.trackId === trackId);
      return last ? [{node, at: last.timestamp}] : [];
    }).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3).map(entry => entry.node);
    const focus = body.roadmap?.current ?? recent.map(n => n.label).join(" ");
    const brief = buildGraphMemoryContext(graph, { prompt, projectId, objective: body.objective, focus });
    const evidence = recent.filter(n=>!body.roadmap || brief?.promptSection.includes(n.label)).flatMap(n => {
      const last = n.evidence.findLast(e => e.trackId === trackId && e.outcome);
      return last?.note ? [`${n.label} (${last.outcome}): ${last.note.slice(0, 140)}`] : [];
    });
    const learnerExcerpts = askingProgress && history.length > 0
      ? [
          "[Learner-only turns in this track — attribute understanding ONLY to what the learner actually wrote here, never to tutor explanations:]",
          ...history.slice(-8).map((h, i) => `Learner turn ${i + 1}: ${h.prompt.replace(/\s+/g, " ").trim().slice(0, 220)}`),
        ].join("\n")
      : undefined;
    graphMemorySection = [brief?.promptSection, ...evidence, learnerExcerpts].filter(Boolean).join("\n") || undefined;
  } catch {
    // Non-fatal: proceed without memory brief if graph store is unavailable.
  }

  // Scope notes to the selected project only; without a project, Study Notes reads ~/.mellon/notes.
  const notesScopeCwd = projectId ? cwd : undefined;
  const notes = /\b(?:save|write|create|make|export|record|store|update|take)\b.{0,80}\b(?:notes?|summar(?:y|ies)|flashcards?|gap log)\b|\bsave (?:this|it|that)\b/i.test(prompt)
    ? buildNotesSystemInstruction(notesScopeCwd) : undefined;
  const roadmap = roadmapContext(body.roadmap, body.objective);
  const tutorContext = {roadmap, memory: graphMemorySection, resume: body.resume, switched: body.switched, notes};
  const combinedExtraPrompt = [learnerPrompt, KNOWLEDGE_GRAPH_SYSTEM_INSTRUCTION,
    (learningMode === "explain" || learningMode === "plan" || body.roadmap) && ROADMAP_POLICY]
    .filter(Boolean).join("\n\n");
  if (cwd && !isAllowedProjectPath(cwd)) {
    throw new TurnStartError(
      "Forbidden: project directory is not registered. Re-open the project in Mellon first.",
      403,
    );
  }
  const providerConfig = isHttpAgentId(agentId)
    ? hydrateProviderConfig(agentId, body.providerConfig)
    : body.providerConfig;
  const attachments: AcpAttachment[] = [];
  let attachmentBytes = 0;
  if (Array.isArray(body.attachments)) {
    for (const item of body.attachments.slice(0, 4)) {
      if (
        !item ||
        typeof item.name !== "string" ||
        typeof item.mimeType !== "string" ||
        typeof item.data !== "string"
      ) continue;
      const isImage = item.mimeType.startsWith("image/");
      const isPdf = item.mimeType === "application/pdf";
      const isText =
        item.mimeType.startsWith("text/") ||
        TEXT_ATTACHMENT_NAME_RE.test(item.name);
      if (!isImage && !isPdf && !isText) continue;
      const bytes = Math.ceil(item.data.length * 0.75);
      const limit = isPdf ? 8 * 1024 * 1024 : isImage ? 5 * 1024 * 1024 : 2 * 1024 * 1024;
      if (bytes > limit) continue;
      attachmentBytes += bytes;
      if (attachmentBytes > 12 * 1024 * 1024) break;
      attachments.push(item);
    }
  }

  const requestedTurnId =
    typeof body.turnId === "string" && body.turnId.trim()
      ? body.turnId.trim().slice(0, 128)
      : `turn-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

  // Idempotent retry with the same turnId re-attaches to the buffered turn.
  initializeTurnJournal(getMellonHome());
  const existingTurn = getTurn(requestedTurnId);
  if (existingTurn) {
    if (existingTurn.trackId !== trackId || existingTurn.agentId !== agentId || existingTurn.prompt !== prompt) {
      throw new TurnStartError("This turn ID belongs to a different request.", 409);
    }
    return { turn: existingTurn, attached: true, fromSeq };
  }

  const activeTurn = getActiveTurnForTrack(trackId);
  if (activeTurn) {
    throw new TurnStartError("A turn is already running on this track.", 409, activeTurn.turnId);
  }

  const turn = createTurn({
    turnId: requestedTurnId,
    trackId,
    agentId,
    prompt,
    model,
    sessionMode,
    learningMode,
    projectId: body.projectId,
  });
  const ctx: TurnContext = {
    agentId,
    trackId,
    prompt,
    sessionMode,
    learningMode,
    model,
    effort,
    cwd,
    combinedExtraPrompt,
    projectId: body.projectId,
    serviceTier: body.serviceTier ?? body.speed,
    tutorContext,
    providerConfig,
    history,
    attachments,
  };

  // Run the provider turn detached from this request in its own lane. A hung
  // provider call only stalls its own lane; control endpoints stay responsive.
  const lanes = getWorkerLanes();
  void lanes
    .run(`turn:${agentId}:${trackId}`, () => executeTurn(turn, ctx))
    .catch((err) => {
      if (turn.status !== "running") return;
      appendTurnEvent(turn.turnId, "error", {
        message: err instanceof Error ? err.message : "Turn execution failed",
      });
      completeTurn(turn.turnId, "error" satisfies TurnStatus);
    });

  return { turn, attached: false, fromSeq };
}

export function cancelAcpTurn(agentId: AcpAgentId, trackId: string, cwd?: string): boolean {
  const turnCancelled = cancelTurnForTrack(trackId);
  if (isHttpAgentId(agentId)) return turnCancelled;
  if (turnCancelled) return true;
  const acpCancelled = cancelLiveAcpPrompt(agentId, trackId, cwd);
  return acpCancelled || turnCancelled;
}
