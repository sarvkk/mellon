import {trackTitle} from "@/lib/track-context";
import * as React from "react";
import {toast} from "sonner";
import {compileLearnerSystemPrompt} from "@/lib/learner-profile";
import {
  applyEconomyPromptHint,
  consumeEconomyBypassOnce,
  readLabsSettings,
  resolveEconomyEffort,
  resolveEconomySpeed,
} from "@/lib/labs";
import {isHttpAgentId} from "@/lib/llm/providers";
import {markAnswerReceived} from "@/lib/perf-metrics";
import {
  effortConfigFor,
  modelConfigFor,
  resolveSpeedForSession,
  ACP_AGENTS,
  DEFAULT_MODELS_BY_AGENT,
} from "@/lib/acp/protocol";
import {httpStudyHistory, learningState, studyHistory} from "@/lib/agent-handoff";
import type {
  AcpAgentId,
  AcpAttachment,
  AcpSessionInfo,
  AcpSessionMode,
  HarnessTurn,
  LearningMode,
} from "@/lib/acp/protocol";
import type {LearnerProfile} from "@/lib/learner-profile";
import type {HttpProviderConfig} from "@/lib/llm/providers";
import type {StudySessionSummary} from "@/components/beautiful-ui/SidebarNav";
import type {ClientRuntime} from "@/lib/client-runtime/runtime";
import type {ProjectSummary} from "@/lib/projects";

function newWorkspaceId(prefix: "track" | "turn"): string {
  const entropy = crypto.getRandomValues(new Uint8Array(16));
  return `${prefix}-${Array.from(entropy, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

interface FollowUpOrigin {
  trackId?: string;
  createNewTrackTitle?: string;
  activateTrack?: boolean;
  agentId: AcpAgentId;
  sessionMode: AcpSessionMode;
  learningMode: LearningMode;
  cwd?: string;
  projectId?: string;
}

interface UsePromptExecutionParams {
  runtime: ClientRuntime;
  agentId: AcpAgentId;
  sessionMode: AcpSessionMode;
  learningMode: LearningMode;
  activeSessionId: string;
  activeDraftId: string | null;
  sessions: StudySessionSummary[];
  turnsByTrack: Record<string, HarnessTurn[]>;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  selectedSpeeds: Partial<Record<AcpAgentId, string>>;
  agentSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  httpProviders: Partial<Record<AcpAgentId, HttpProviderConfig>>;
  learnerProfile: LearnerProfile;
  activeProject: ProjectSummary | null;
  effectiveCwd: string;
  setSessions: React.Dispatch<React.SetStateAction<StudySessionSummary[]>>;
  setActiveSessionId: (id: string) => void;
  setDrafts: React.Dispatch<React.SetStateAction<import("@/components/beautiful-ui/SidebarNav").UnsavedDraft[]>>;
  setActiveDraftId: React.Dispatch<React.SetStateAction<string | null>>;
  setDraftsByTrack: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setTurnsByTrack: React.Dispatch<React.SetStateAction<Record<string, HarnessTurn[]>>>;
  setQueuedFollowUps: React.Dispatch<
    React.SetStateAction<Record<string, {prompt: string; attachments?: AcpAttachment[]} | undefined>>
  >;
  pendingSteerRef: React.MutableRefObject<
    Record<string, {prompt: string; attachments?: AcpAttachment[]} | undefined>
  >;
  queuedFollowUpsRef: React.MutableRefObject<
    Record<string, {prompt: string; attachments?: AcpAttachment[]} | undefined>
  >;
}

export function usePromptExecution(params: UsePromptExecutionParams) {
  const {
    runtime,
    agentId,
    sessionMode,
    learningMode,
    activeSessionId,
    activeDraftId,
    sessions,
    turnsByTrack,
    selectedModels,
    selectedEfforts,
    selectedSpeeds,
    agentSessions,
    httpProviders,
    learnerProfile,
    activeProject,
    effectiveCwd,
    setSessions,
    setActiveSessionId,
    setDrafts,
    setActiveDraftId,
    setDraftsByTrack,
    setTurnsByTrack,
    setQueuedFollowUps,
    pendingSteerRef,
    queuedFollowUpsRef,
  } = params;

  const updateTrackTurns = React.useCallback(
    (trackId: string, updater: (prev: HarnessTurn[]) => HarnessTurn[]) => {
      setTurnsByTrack((prev) => ({...prev, [trackId]: updater(prev[trackId] ?? [])}));
    },
    [setTurnsByTrack],
  );

  const runPrompt = React.useCallback(
    async (
      promptText: string,
      overrideMode?: LearningMode,
      attachments?: AcpAttachment[],
      overrideAgent?: AcpAgentId,
      origin?: FollowUpOrigin,
    ) => {
      const trimmedPrompt = promptText.trim();
      if (!trimmedPrompt) return;

      const modeFromSlash = trimmedPrompt.match(/^\/(explain|plan|feynman|quiz|code|crucible)\b/)?.[1] as
        | LearningMode
        | undefined;
      const modeToUse = overrideMode || modeFromSlash || origin?.learningMode || learningMode;
      const agentForTurn = origin?.agentId ?? overrideAgent ?? agentId;
      const sessionModeForTurn = origin?.sessionMode ?? sessionMode;
      const cwdForTurn = origin ? origin.cwd : effectiveCwd || undefined;
      const projectId = origin ? origin.projectId : activeProject?.id;
      if (origin?.trackId && !origin.createNewTrackTitle && !runtime.getState().sessions.some((s) => s.id === origin.trackId)) return;
      const isDraft = Boolean(origin?.createNewTrackTitle) || (!origin && (!activeSessionId || !sessions.some((s) => s.id === activeSessionId)));
      const trackId = origin?.createNewTrackTitle
        ? newWorkspaceId("track")
        : (origin?.trackId ?? (isDraft ? newWorkspaceId("track") : activeSessionId));
      if (!isDraft && runtime.isTrackActive(trackId)) {
        toast("A turn is already running on this track.");
        return;
      }
      if (!isDraft && !runtime.isTrackLoaded(trackId)) {
        await runtime.ensureTrackLoaded(trackId);
        if (!runtime.isTrackLoaded(trackId)) {
          toast.error("Could not load track history. Please try again.");
          return;
        }
        if (!runtime.getState().sessions.some((s) => s.id === trackId)) return;
        if (runtime.isTrackActive(trackId)) {
          toast("A turn is already running on this track.");
          return;
        }
      }
      const turnId = newWorkspaceId("turn");
      const modelForTurn =
        selectedModels[agentForTurn] ||
        modelConfigFor(agentSessions[agentForTurn])?.currentValue ||
        DEFAULT_MODELS_BY_AGENT[agentForTurn][0]?.value;
      const economyMode = readLabsSettings().economyMode && !consumeEconomyBypassOnce();
      const effortConfig = effortConfigFor(agentSessions[agentForTurn]);
      const effortForTurn = ACP_AGENTS[agentForTurn].capabilities.supportsEffort
        ? economyMode
          ? resolveEconomyEffort(effortConfig?.options)
          : selectedEfforts[agentForTurn] || effortConfig?.currentValue
        : undefined;
      const resolvedSpeed = resolveSpeedForSession(
        agentSessions[agentForTurn],
        selectedSpeeds[agentForTurn],
      );
      const speedForTurn = economyMode
        ? resolveEconomySpeed(resolvedSpeed.options, resolvedSpeed.value)
        : resolvedSpeed.value;
      const startedAt = performance.now();

      const derivedTitle = origin?.createNewTrackTitle?.trim() || trackTitle(trimmedPrompt);
      if (isDraft) {
        if (!origin && activeDraftId) {
          setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
          setActiveDraftId(null);
        }
        setSessions((prev) => [
          {
            id: trackId,
            title: derivedTitle,
            agentId: agentForTurn,
            updatedAt: "Just now",
            projectId,
          },
          ...prev,
        ]);
        setActiveSessionId(trackId);
      } else {
        if (!origin) setDraftsByTrack((prev) => {
          if (!(trackId in prev)) return prev;
          const next = {...prev};
          delete next[trackId];
          return next;
        });
        const existingTurns = runtime.getState().turnsByTrack[trackId] ?? [];
        const shouldTitle =
          existingTurns.length === 0 &&
          (activeSessionId === "track-1" ||
            (runtime.getState().sessions.find((s) => s.id === trackId)?.title ?? "").startsWith("New track"));
        if (shouldTitle) {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === trackId
                ? {...s, title: derivedTitle, agentId: agentForTurn, updatedAt: "Just now"}
                : s,
            ),
          );
        } else {
          setSessions((prev) =>
            prev.map((s) => (s.id === trackId ? {...s, updatedAt: "Just now"} : s)),
          );
        }
      }

      const newTurn: HarnessTurn = {
        id: turnId,
        role: "assistant",
        agentId: agentForTurn,
        model: modelForTurn,
        sessionMode: sessionModeForTurn,
        learningMode: modeToUse,
        prompt: promptText,
        attachments,
        createdAt: new Date().toISOString(),
        elapsedSeconds: 0,
        isStreaming: true,
        thinkingSteps: [],
        toolCalls: [],
        answerMarkdown: "",
        sources: [],
        followUps: [],
        contextChunks: [],
        rawWireEvents: [],
      };

      updateTrackTurns(trackId, (prev) => [...prev, newTurn]);

      const priorTurns = studyHistory((runtime.getState().turnsByTrack[trackId] ?? []).filter(
        t => t.id !== turnId,
      ));
      const {objective, resume, roadmap} = learningState(priorTurns);
      const explicitHandoff = trimmedPrompt.startsWith("[Mellon track handoff:");
      const switched = priorTurns.at(-1)?.agentId !== agentForTurn;

      const followUpOrigin: FollowUpOrigin = {
        trackId, agentId: agentForTurn, sessionMode: sessionModeForTurn,
        learningMode: modeToUse, cwd: cwdForTurn, projectId,
      };
      try {
        await runtime.executeTurn(
          {
            prompt: promptText,
            objective,
            roadmap,
            resume: explicitHandoff || isHttpAgentId(agentForTurn) ? undefined : resume,
            switched,
            agentId: agentForTurn,
            trackId,
            turnId,
            sessionMode: sessionModeForTurn,
            learningMode: modeToUse,
            model: modelForTurn,
            effort: effortForTurn,
            speed: speedForTurn,
            serviceTier: speedForTurn,
            attachments,
            cwd: cwdForTurn,
            projectId,
            learnerPrompt: applyEconomyPromptHint(
              compileLearnerSystemPrompt(learnerProfile),
              economyMode,
            ),
            providerConfig: isHttpAgentId(agentForTurn) ? httpProviders[agentForTurn] : undefined,
            history: isHttpAgentId(agentForTurn) && !explicitHandoff
              ? httpStudyHistory(priorTurns)
              : priorTurns.length > 0
                ? priorTurns.slice(-8).map((t) => ({ prompt: t.prompt, answer: "" }))
                : undefined,
          },
          {trackId, turnId, agentForTurn, modeToUse},
        );
      } finally {
        const elapsedMs = performance.now() - startedAt;
        markAnswerReceived(elapsedMs);
        const finalElapsed = Math.max(0.1, Math.round((elapsedMs / 1000) * 10) / 10);
        updateTrackTurns(trackId, (prev) =>
          prev.map((t) => (t.id === turnId ? {...t, elapsedSeconds: finalElapsed} : t)),
        );
        const steer = pendingSteerRef.current[trackId];
        if (steer) {
          delete pendingSteerRef.current[trackId];
          void runPromptRef.current(steer.prompt, undefined, steer.attachments, undefined, followUpOrigin);
        } else {
          const queued = queuedFollowUpsRef.current[trackId];
          if (queued) {
            delete queuedFollowUpsRef.current[trackId];
            setQueuedFollowUps((prev) => {
              if (!(trackId in prev)) return prev;
              const next = {...prev};
              delete next[trackId];
              return next;
            });
            void runPromptRef.current(queued.prompt, undefined, queued.attachments, undefined, followUpOrigin);
          }
        }
      }
    },
    [
      agentId,
      sessionMode,
      learningMode,
      activeSessionId,
      activeDraftId,
      sessions,
      turnsByTrack,
      selectedModels,
      selectedEfforts,
      selectedSpeeds,
      agentSessions,
      httpProviders,
      learnerProfile,
      activeProject,
      effectiveCwd,
      runtime,
      setSessions,
      setActiveSessionId,
      setDrafts,
      setActiveDraftId,
      setDraftsByTrack,
      setQueuedFollowUps,
      updateTrackTurns,
      pendingSteerRef,
      queuedFollowUpsRef,
    ],
  );

  const runPromptRef = React.useRef(runPrompt);
  runPromptRef.current = runPrompt;

  return {runPrompt};
}
