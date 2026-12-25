"use client";

import * as React from "react";
import {toast} from "sonner";
import {useRuntimeState} from "@/lib/client-runtime/react";
import type {ClientRuntime} from "@/lib/client-runtime/runtime";
import type {ClientRuntimeHooks} from "@/lib/client-runtime/types";
import {ACP_AGENT_IDS, ACP_AGENTS, type AcpAgentId, type AcpBinaryStatus, type AcpSessionInfo} from "@/lib/acp/protocol";
import {EMPTY_KNOWLEDGE_GRAPH, extractConceptsFromAnswer, mergeConceptsIntoGraph, type KnowledgeGraphData} from "@/lib/knowledge-graph";
import type {HttpProviderId} from "@/lib/llm/providers";
import {useWorkspaceState} from "./useWorkspaceState";
import {useAgentProbing} from "./useAgentProbing";
import {useAgentStatus} from "./useAgentStatus";
import {useHydration} from "./useHydration";
import {useDraftsSync} from "./useDraftsSync";
import type {WorkspaceUiState} from "./useWorkspaceUiState";

interface UseWorkspaceRuntimeParams {
  runtime: ClientRuntime;
  ui: WorkspaceUiState;
  preservePromptRef?: React.RefObject<boolean>;
}

/**
 * Extracted from page.tsx: runtime state binding, workspace profile/projects,
 * agent probing/status, hydration, drafts sync, and runtime hooks.
 */
export function useWorkspaceRuntime({runtime, ui, preservePromptRef}: UseWorkspaceRuntimeParams) {
  const [sessions, setSessions] = useRuntimeState(runtime, "sessions");
  const [activeSessionId, setActiveSessionId] = useRuntimeState(runtime, "activeSessionId");
  const [drafts, setDrafts] = useRuntimeState(runtime, "drafts");
  const [draftsByTrack, setDraftsByTrack] = useRuntimeState(runtime, "draftsByTrack");
  const [turnsByTrack, setTurnsByTrack] = useRuntimeState(runtime, "turnsByTrack");
  const [showCalibration, setShowCalibration] = useRuntimeState(runtime, "showCalibration");
  const [selectedModels, setSelectedModels] = useRuntimeState(runtime, "selectedModels");
  const [selectedEfforts, setSelectedEfforts] = useRuntimeState(runtime, "selectedEfforts");
  const [pendingPermissions, setPendingPermissions] = useRuntimeState(runtime, "pendingPermissions");

  const [agentStatuses, setAgentStatuses] = React.useState<AcpBinaryStatus[]>(
    ACP_AGENT_IDS.map((id) => ({id, command: ACP_AGENTS[id].command, installed: false})),
  );
  const [statusLoaded, setStatusLoaded] = React.useState(false);
  const [statusError, setStatusError] = React.useState(false);
  const [rechecking, setRechecking] = React.useState(false);
  const [probeErrors, setProbeErrors] = React.useState<Partial<Record<AcpAgentId, string>>>({});
  const [cwd, setCwd] = React.useState("");
  const [agentSessions, setAgentSessions] = React.useState<
    Partial<Record<AcpAgentId, AcpSessionInfo>>
  >({});

  const activeProjectIdRef = React.useRef<string | null>(null);
  const effectiveCwdRef = React.useRef("");
  const knowledgeGraphRef = React.useRef<KnowledgeGraphData>(EMPTY_KNOWLEDGE_GRAPH);
  const handleUpdateKnowledgeGraphRef = React.useRef<(next: KnowledgeGraphData) => void>(() => {});
  const clearProbeCacheRef = React.useRef<() => void>(() => {});

  const workspaceState = useWorkspaceState({
    onDefaultModeChange: ui.setLearningMode,
    onHttpProviderModelChange: (id: HttpProviderId, model: string) => {
      setSelectedModels((prev) => ({...prev, [id]: model}));
    },
    onProbeCacheReset: () => clearProbeCacheRef.current(),
  });
  const {
    learnerProfile,
    profileLoaded,
    handleLearnerProfileChange,
    knowledgeGraph,
    handleUpdateKnowledgeGraph,
    httpProviders,
    handleHttpProviderChange,
    keybinds,
    handleKeybindsChange,
    projects,
    activeProjectId,
    handleAddProject,
    handleSelectProject,
    handleRemoveProject,
  } = workspaceState;
  knowledgeGraphRef.current = knowledgeGraph;
  handleUpdateKnowledgeGraphRef.current = handleUpdateKnowledgeGraph;

  const activeProject = React.useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );
  const effectiveCwd = activeProject?.path || cwd;
  activeProjectIdRef.current = activeProject?.id ?? null;
  effectiveCwdRef.current = effectiveCwd;

  const agentProbing = useAgentProbing({
    agentId: ui.agentId,
    agentStatuses,
    effectiveCwd,
    httpProviders,
    setAgentSessions,
    setSelectedModels,
    setSelectedEfforts,
    setProbeErrors,
    setAgentStatuses,
  });
  const {probingAgent, probeAgent, probeHttpProvider, clearProbeCache, hydrateWarmSessions} = agentProbing;
  clearProbeCacheRef.current = clearProbeCache;

  const {refreshAgentStatuses} = useAgentStatus({
    setAgentStatuses,
    setStatusLoaded,
    setStatusError,
    setRechecking,
    setCwd,
    setAgentId: ui.setAgentId,
    setSessions,
    onWarmSessions: hydrateWarmSessions,
  });

  const {hydrated} = useHydration({
    setSessions,
    setDrafts,
    setDraftsByTrack,
    setActiveSessionId,
    setTurnsByTrack,
    setSelectedModels,
    setSelectedEfforts,
    setShowCalibration,
    setPromptInput: ui.setPromptInput,
    promptInputRef: ui.promptInputRef,
  });

  useDraftsSync({
    runtime,
    hydrated,
    activeSessionId,
    activeDraftId: ui.activeDraftId,
    drafts,
    draftsByTrack,
    promptInputRef: ui.promptInputRef,
    promptInput: ui.promptInput,
  });

  const runtimeHooks = React.useMemo<ClientRuntimeHooks>(
    () => ({
      getProjectId: () => activeProjectIdRef.current ?? undefined,
      getCwd: () => effectiveCwdRef.current || undefined,
      onAgentSession: (aid, info) => setAgentSessions((prev) => ({...prev, [aid]: info})),
      onAssistantDone: ({trackId, turnId, mode, answer}) => {
        const {extracted} = extractConceptsFromAnswer(answer);
        if (!extracted) return;
        const merged = mergeConceptsIntoGraph(
          knowledgeGraphRef.current,
          extracted,
          {
            trackId,
            turnId,
            mode,
            projectId: runtime.getState().sessions.find((session) => session.id === trackId)?.projectId,
          },
        );
        handleUpdateKnowledgeGraphRef.current(merged);
      },
      onToast: (message, kind) => {
        if (kind === "error") toast.error(message);
        else toast(message);
      },
      onWorkspaceHydrated: (ws) => {
        if (preservePromptRef?.current) {
          preservePromptRef.current = false;
          return;
        }
        const activeId = typeof ws.activeSessionId === "string" ? ws.activeSessionId : "";
        const next = activeId ? (ws.draftsByTrack?.[activeId] ?? "") : (ws.composerDraft ?? "");
        ui.promptInputRef.current = next;
        ui.setPromptInput(next);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  React.useEffect(() => {
    runtime.setHooks(runtimeHooks);
    if (hydrated) void runtime.hydrate();
  }, [runtime, runtimeHooks, hydrated]);

  // Ensure previously saved projects from localStorage are registered in the server allowlist.
  const syncedProjectsRef = React.useRef(false);
  React.useEffect(() => {
    if (!hydrated || syncedProjectsRef.current || projects.length === 0) return;
    syncedProjectsRef.current = true;
    for (const proj of projects) {
      fetch("/api/projects/inspect", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({path: proj.path}),
      }).catch(() => {
        // best-effort registration
      });
    }
  }, [hydrated, projects]);

  React.useEffect(() => {
    if (hydrated && profileLoaded && !learnerProfile.onboardingCompleted) {
      ui.setOnboardingOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, profileLoaded, learnerProfile.onboardingCompleted]);

  const runtimeState = {
    sessions,
    setSessions,
    activeSessionId,
    setActiveSessionId,
    drafts,
    setDrafts,
    draftsByTrack,
    setDraftsByTrack,
    turnsByTrack,
    setTurnsByTrack,
    showCalibration,
    setShowCalibration,
    selectedModels,
    setSelectedModels,
    selectedEfforts,
    setSelectedEfforts,
    pendingPermissions,
    setPendingPermissions,
  };

  const agentState = {
    agentStatuses,
    statusLoaded,
    statusError,
    rechecking,
    probeErrors,
    setProbeErrors,
    cwd,
    agentSessions,
    setAgentSessions,
    probingAgent,
    probeAgent,
    probeHttpProvider,
    clearProbeCache,
    refreshAgentStatuses,
  };

  const workspace = {
    ...workspaceState,
    activeProject,
    effectiveCwd,
    handleLearnerProfileChange,
    handleUpdateKnowledgeGraph,
    handleHttpProviderChange,
    handleKeybindsChange,
    handleAddProject,
    handleSelectProject,
    handleRemoveProject,
  };

  return {
    workspace,
    runtimeState,
    agentState,
    learnerProfile,
    knowledgeGraph,
    httpProviders,
    keybinds,
    projects,
    activeProjectId,
    activeProject,
    effectiveCwd,
    hydrated,
  };
}

export type WorkspaceRuntime = ReturnType<typeof useWorkspaceRuntime>;
