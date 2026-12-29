"use client";

import * as React from "react";
import {
  effortConfigFor, modelConfigFor, resolveSpeedForSession,
  ACP_AGENTS,
  DEFAULT_EFFORT_OPTIONS,
  DEFAULT_MODELS_BY_AGENT,
  contextLimitForModel,
  type AcpAgentId,
  type AcpBinaryStatus,
  type AcpConfigOptionValue,
  type AcpSessionInfo,
  type HarnessTurn,
} from "@/lib/acp/protocol";
import {aggregateTrackUsage} from "@/lib/acp/usage-analytics";
import {useReviewBatch} from "../useReviewBatch";
import {reviewQueue, type KnowledgeGraphData} from "@/lib/knowledge-graph";
import {buildProjectStarters, type StudyStarter} from "@/lib/study-starters";
import type {ProjectSummary} from "@/lib/projects";

const STARTER_TOPICS: StudyStarter[] = [
  { title: "Understand how transformers work", prompt: "How do transformers work?", mode: "explain", basis: "default" },
  { title: "Learn calculus from first principles", prompt: "Help me learn calculus from first principles.", mode: "plan", basis: "default" },
  { title: "Test my understanding of operating systems", prompt: "Test my understanding of operating systems.", mode: "quiz", basis: "default" },
];

export function contextUsagePct(trackUsage?: { contextUsed: number; contextLimit: number } | null) {
  if (!trackUsage || trackUsage.contextLimit <= 0 || trackUsage.contextUsed <= 0) return 0;
  return Math.min(100, Math.round((trackUsage.contextUsed / trackUsage.contextLimit) * 100));
}

interface UseWorkspaceDerivedParams {
  agentId: AcpAgentId;
  activeSessionId: string;
  turnsByTrack: Record<string, HarnessTurn[]>;
  agentSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  selectedSpeeds: Partial<Record<AcpAgentId, string>>;
  activeProject: ProjectSummary | null;
  knowledgeGraph: KnowledgeGraphData;
  inspectorOpen: boolean;
  agentStatuses: AcpBinaryStatus[];
  statusLoaded: boolean;
  statusError: boolean;
  probeErrors: Partial<Record<AcpAgentId, string>>;
}

const EMPTY_WIRE_EVENTS: HarnessTurn["rawWireEvents"] = [];

export function useWorkspaceDerived(params: UseWorkspaceDerivedParams) {
  const {
    agentId,
    activeSessionId,
    turnsByTrack,
    agentSessions,
    selectedModels,
    selectedEfforts,
    selectedSpeeds,
    activeProject,
    knowledgeGraph,
    inspectorOpen,
    agentStatuses,
    statusLoaded,
    statusError,
    probeErrors,
  } = params;

  const starterItems = React.useMemo(() =>
    activeProject ? buildProjectStarters(activeProject) : STARTER_TOPICS, [activeProject]);

  const turns = React.useMemo(
    () => (activeSessionId ? (turnsByTrack[activeSessionId] ?? []) : []),
    [activeSessionId, turnsByTrack],
  );
  const isStreaming = turns.some((t) => t.isStreaming);
  const allWireEvents = React.useMemo(
    () => (inspectorOpen ? turns.flatMap((t) => t.rawWireEvents) : EMPTY_WIRE_EVENTS),
    [inspectorOpen, turns],
  );
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 60_000);
    window.addEventListener("focus", tick);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", tick); };
  }, []);
  const {triage, scoped, due} = React.useMemo(
    () => reviewQueue(knowledgeGraph, activeProject?.id, undefined, now),
    [knowledgeGraph, activeProject, now],
  );
  const triagePlan = useReviewBatch(triage, activeProject?.id);
  const dueReviewConcepts = due.map(node => node.label);

  const activeModelConfig = modelConfigFor(agentSessions[agentId]);
  const liveModels: AcpConfigOptionValue[] = activeModelConfig?.options ?? [];
  const activeModels: AcpConfigOptionValue[] =
    liveModels.length > 0 ? liveModels : DEFAULT_MODELS_BY_AGENT[agentId];
  const activeModel =
    selectedModels[agentId] || activeModelConfig?.currentValue || activeModels[0]?.value;

  const activeCapabilities = ACP_AGENTS[agentId].capabilities;
  const activeEffortConfig = effortConfigFor(agentSessions[agentId]);
  const activeEfforts: AcpConfigOptionValue[] =
    activeEffortConfig?.options && activeEffortConfig.options.length > 0
      ? activeEffortConfig.options
      : DEFAULT_EFFORT_OPTIONS;
  const activeEffort =
    selectedEfforts[agentId] || activeEffortConfig?.currentValue || activeEfforts[0]?.value;
  const effectiveEfforts = activeCapabilities.supportsEffort ? activeEfforts : [];
  const effectiveEffort = activeCapabilities.supportsEffort ? activeEffort : undefined;
  const {options: activeSpeeds, value: activeSpeed} = resolveSpeedForSession(
    agentSessions[agentId],
    selectedSpeeds[agentId],
  );

  const trackUsage = React.useMemo(
    () => aggregateTrackUsage(turns, contextLimitForModel(agentId, activeModel)),
    [turns, agentId, activeModel],
  );

  const activeStatus = agentStatuses.find((a) => a.id === agentId);
  const activeProbeError = probeErrors[agentId];
  const needsInstall = statusLoaded && !statusError && agentId !== "api" && agentId !== "local" && !activeStatus?.installed;
  const needsAuth = /auth|login|sign[ -]?in|api key|unauthorized|401/i.test(activeProbeError ?? "");
  const setupIssue = needsInstall ? "is not installed"
    : needsAuth ? "needs sign-in"
    : activeProbeError ? "could not connect"
    : undefined;

  return {
    starterItems,
    turns,
    isStreaming,
    allWireEvents,
    dueReviewConcepts,
    triagePlan,
    scoped,
    liveModels,
    activeModels,
    activeModel,
    activeEfforts,
    activeEffort,
    effectiveEfforts,
    effectiveEffort,
    activeSpeeds,
    activeSpeed,
    trackUsage,
    activeStatus,
    setupIssue,
    needsAuth,
  };
}

export type WorkspaceDerived = ReturnType<typeof useWorkspaceDerived>;
