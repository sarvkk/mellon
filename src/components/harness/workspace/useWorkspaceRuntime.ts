"use client";

import * as React from "react";
import {toast} from "sonner";
import {getCachedPreference, retryPreferences, setPreference} from "@/lib/preferences-sync";
import {hydrateLabsSettings} from "@/lib/labs";
import {useRuntimeState} from "@/lib/client-runtime/react";
import type {ClientRuntime} from "@/lib/client-runtime/runtime";
import type {ClientRuntimeHooks} from "@/lib/client-runtime/types";
import {ACP_AGENT_IDS, ACP_AGENTS, type AcpAgentId, type AcpBinaryStatus, type AcpSessionInfo} from "@/lib/acp/protocol";
import { MasteryProgress } from "../MasteryProgress";
import { promotions } from "@/lib/learning-insights";
import { DAY, feedbackEvents, recordLearning } from "@/lib/learning-insights";
import {studyHistory} from "@/lib/agent-handoff";
import {visibleAnswerMarkdown} from "@/lib/answer-markdown";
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

const SELECTED_SPEEDS_STORAGE_KEY = "mellon-selected-speeds:v1";

function parseSelectedSpeeds(raw: unknown): Partial<Record<AcpAgentId, string>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Partial<Record<AcpAgentId, string>> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string" && v.trim() && (ACP_AGENT_IDS as readonly string[]).includes(k)) {
      result[k as AcpAgentId] = v;
    }
  }
  return result;
}

export function useWorkspaceRuntime({runtime, ui, preservePromptRef}: UseWorkspaceRuntimeParams) {
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [saveErrors, setSaveErrors] = React.useState<{
    workspace?: string | null;
    draft?: string | null;
    preferences?: string | null;
  }>({});

  React.useEffect(() => {
    const saved = () => {
      toast.dismiss("preferences-save");
      setSaveErrors((prev) => (prev.preferences ? {...prev, preferences: null} : prev));
    };
    const failed = () => {
      setSaveErrors((prev) => ({...prev, preferences: "Could not sync preferences to this workspace."}));
      toast.error("Could not sync changes to this workspace.", {
        id: "preferences-save",
        duration: Infinity,
        action: {label: "Retry", onClick: retryPreferences},
      });
    };
    window.addEventListener("mellon:preferences-saved", saved);
    window.addEventListener("mellon:preferences-failed", failed);
    return () => {
      window.removeEventListener("mellon:preferences-saved", saved);
      window.removeEventListener("mellon:preferences-failed", failed);
    };
  }, []);
  const [serverHydrated] = useRuntimeState(runtime, "serverHydrated");
  const [sessions, setSessions] = useRuntimeState(runtime, "sessions");
  const [activeSessionId, setActiveSessionId] = useRuntimeState(runtime, "activeSessionId");
  const [drafts, setDrafts] = useRuntimeState(runtime, "drafts");
  const [draftsByTrack, setDraftsByTrack] = useRuntimeState(runtime, "draftsByTrack");
  const [turnsByTrack, setTurnsByTrack] = useRuntimeState(runtime, "turnsByTrack");
  const [turnCountsByTrack] = useRuntimeState(runtime, "turnCountsByTrack");
  const [loadingTrackIds] = useRuntimeState(runtime, "loadingTrackIds");
  const [showCalibration, setShowCalibration] = useRuntimeState(runtime, "showCalibration");
  const [selectedModels, setSelectedModels] = useRuntimeState(runtime, "selectedModels");
  const [selectedEfforts, setSelectedEfforts] = useRuntimeState(runtime, "selectedEfforts");
  const [selectedSpeeds, setSelectedSpeedsState] = React.useState<
    Partial<Record<AcpAgentId, string>>
  >({});
  const selectedSpeedsRef = React.useRef<Partial<Record<AcpAgentId, string>>>({});
  const persistSelectedSpeeds = React.useCallback((next: Partial<Record<AcpAgentId, string>>) => {
    setPreference("selectedSpeeds", next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(SELECTED_SPEEDS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    }
  }, []);
  const setSelectedSpeeds = React.useCallback(
    (
      value:
        | Partial<Record<AcpAgentId, string>>
        | ((prev: Partial<Record<AcpAgentId, string>>) => Partial<Record<AcpAgentId, string>>),
    ) => {
      const prev = selectedSpeedsRef.current;
      const next = typeof value === "function" ? value(prev) : value;
      if (next === prev) return;
      selectedSpeedsRef.current = next;
      setSelectedSpeedsState(next);
      persistSelectedSpeeds(next);
    },
    [persistSelectedSpeeds],
  );
  React.useEffect(() => {
    let initial = parseSelectedSpeeds(getCachedPreference("selectedSpeeds", null));
    if (Object.keys(initial).length === 0) {
      try {
        const raw = window.localStorage.getItem(SELECTED_SPEEDS_STORAGE_KEY);
        if (raw) initial = parseSelectedSpeeds(JSON.parse(raw));
      } catch {
        // ignore corrupted storage
      }
    }
    if (Object.keys(initial).length > 0) {
      selectedSpeedsRef.current = initial;
      setSelectedSpeedsState(initial);
    }
  }, []);
  const [pendingPermissions] = useRuntimeState(runtime, "pendingPermissions");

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
    handleLearnerProfileChange,
    knowledgeGraph,
    handleUpdateKnowledgeGraph,
    httpProviders,
    handleHttpProviderChange,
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
  effectiveCwdRef.current = effectiveCwd;

  const agentProbing = useAgentProbing({
    agentId: ui.agentId,
    agentStatuses,
    effectiveCwd,
    httpProviders,
    setAgentSessions,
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
      getCwd: () => effectiveCwdRef.current || undefined,
      onAgentSession: (aid, info) => setAgentSessions((prev) => ({...prev, [aid]: info})),
      onAssistantDone: ({trackId, turnId, mode, answer}) => {
        const turns = runtime.getState().turnsByTrack[trackId] ?? [];
        const index = turns.findIndex(t => t.id === turnId);
        if (index < 0 || turns[index].incomplete) return;
        const previous = studyHistory(turns.slice(0, index)).at(-1);
        if (answer.trim() && previous && Date.now() - Date.parse(previous.createdAt) >= DAY) {
          recordLearning(["returns"]);
        }
        const {extracted} = extractConceptsFromAnswer(answer);
        if (!extracted) return;
        const merged = mergeConceptsIntoGraph(
          knowledgeGraphRef.current,
          extracted,
          {
            trackId,
            turnId,
            mode,
            attempt: turns[index].prompt,
            previousAnswer: previous && visibleAnswerMarkdown(previous.answerMarkdown),
            projectId: runtime.getState().sessions.find((session) => session.id === trackId)?.projectId,
          },
        );
        const before = knowledgeGraphRef.current;
        const changes = promotions(before, merged, turnId);
        if (changes.length && runtime.getState().activeSessionId === trackId) {
          toast(React.createElement(MasteryProgress, {changes, key: turnId}), {
            id: "concept-progress",
            duration: 6000,
          });
        }
        recordLearning(feedbackEvents(merged, turnId, before));
        knowledgeGraphRef.current = merged;
        handleUpdateKnowledgeGraphRef.current(merged);
      },
      onFirstTurnFailed: (trackId) => {
        const state = runtime.getState();
        const turns = state.turnsByTrack[trackId];
        if (turns?.length !== 1 || state.activeSessionId !== trackId || ui.promptInputRef.current) return;
        const topic = turns[0].prompt;
        ui.promptInputRef.current = topic;
        ui.setPromptInput(topic);
        setDraftsByTrack(prev => ({...prev, [trackId]: topic}));
      },
      onLoadError: setLoadError,
      onSaveStatus: (scope, error) => {
        setSaveErrors(previous => (previous[scope] ?? null) === error
          ? previous : { ...previous, [scope]: error });
      },
      onToast: (message, kind) => {
        if (kind === "error") toast.error(message);
        else toast(message);
      },
      onWorkspaceHydrated: (ws) => {
        if (ws.preferences && "selectedSpeeds" in ws.preferences) {
          const hydratedSpeeds = parseSelectedSpeeds(ws.preferences.selectedSpeeds);
          selectedSpeedsRef.current = hydratedSpeeds;
          setSelectedSpeedsState(hydratedSpeeds);
          try {
            window.localStorage.setItem(SELECTED_SPEEDS_STORAGE_KEY, JSON.stringify(hydratedSpeeds));
          } catch {
            // ignore storage errors
          }
        }
        if (ws.preferences && "labs" in ws.preferences) {
          hydrateLabsSettings(ws.preferences.labs);
        }
        if (preservePromptRef?.current) {
          preservePromptRef.current = false;
          return;
        }
        // The server can still reference a removed track. Use the reconciled selection.
        const activeId = runtime.getState().activeSessionId;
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
    turnCountsByTrack,
    loadingTrackIds,
    showCalibration,
    setShowCalibration,
    selectedModels,
    setSelectedModels,
    selectedEfforts,
    setSelectedEfforts,
    selectedSpeeds,
    setSelectedSpeeds,
    pendingPermissions,
  };

  const agentState = {
    agentStatuses,
    statusLoaded,
    statusError,
    rechecking,
    probeErrors,
    setProbeErrors,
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
    loadError,
    serverHydrated,
    saveErrors,
    workspace,
    runtimeState,
    agentState,
    activeProject,
    effectiveCwd,
  };
}

export type WorkspaceRuntime = ReturnType<typeof useWorkspaceRuntime>;
