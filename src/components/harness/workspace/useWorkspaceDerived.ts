"use client";

import * as React from "react";
import {
  ACP_AGENTS,
  DEFAULT_EFFORT_OPTIONS,
  DEFAULT_MODELS_BY_AGENT,
  contextLimitForModel,
  type AcpAgentId,
  type AcpBinaryStatus,
  type AcpConfigOptionValue,
  type AcpSessionInfo,
  type HarnessTurn,
  type LearningMode,
} from "@/lib/acp/protocol";
import {aggregateTrackUsage} from "@/lib/acp/usage-analytics";
import {getDueConcepts, getGraphTriagePlan, type KnowledgeGraphData} from "@/lib/knowledge-graph";
import {buildProjectStarters, type StudyStarter} from "@/lib/study-starters";
import type {LearnerProfile} from "@/lib/learner-profile";
import type {ProjectSummary} from "@/lib/projects";

export const STARTER_TOPICS = [
  {
    title: "Plan a four-step introduction to AI coding agents",
    prompt: "/plan Build a 4-step study plan to understand how modern AI coding agents work under the hood",
    mode: "plan",
  },
  {
    title: "Build a streaming fetch hook in React",
    prompt: "/code Walk me through building a clean streaming fetch hook in React 19 with cancellation",
    mode: "code",
  },
  {
    title: "Explain KV caching in my own words",
    prompt: "/feynman Explain KV caching in LLM inference and quiz me on the memory bottlenecks",
    mode: "feynman",
  },
];

export function modelConfigFor(info?: AcpSessionInfo) {
  return info?.configOptions.find((c) => c.id === "model" || c.category === "model");
}

export function effortConfigFor(info?: AcpSessionInfo) {
  return info?.configOptions.find(
    (c) => c.id === "effort" || c.category === "thought_level" || c.category === "effort",
  );
}

interface UseWorkspaceDerivedParams {
  agentId: AcpAgentId;
  activeSessionId: string;
  turnsByTrack: Record<string, HarnessTurn[]>;
  agentSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  activeProject: ProjectSummary | null;
  learnerProfile: LearnerProfile;
  knowledgeGraph: KnowledgeGraphData;
  inspectorOpen: boolean;
  agentStatuses: AcpBinaryStatus[];
  statusLoaded: boolean;
  statusError: boolean;
  probeErrors: Partial<Record<AcpAgentId, string>>;
}

const EMPTY_WIRE_EVENTS: HarnessTurn["rawWireEvents"] = [];

/**
 * Extracted from page.tsx: turn/model/effort derivations and runtime header status.
 */
export function useWorkspaceDerived(params: UseWorkspaceDerivedParams) {
  const {
    agentId,
    activeSessionId,
    turnsByTrack,
    agentSessions,
    selectedModels,
    selectedEfforts,
    activeProject,
    learnerProfile,
    knowledgeGraph,
    inspectorOpen,
    agentStatuses,
    statusLoaded,
    statusError,
    probeErrors,
  } = params;

  const starterItems = React.useMemo<StudyStarter[]>(() => {
    const projectStarters = buildProjectStarters(activeProject);
    if (projectStarters.length > 0) return projectStarters;
    if (learnerProfile.focusTopics.length > 0) {
      const modes: LearningMode[] = ["explain", "plan", "feynman", "quiz"];
      return learnerProfile.focusTopics.slice(0, 4).map((topic, idx) => {
        const mode = idx === 0 ? learnerProfile.defaultMode : modes[idx % modes.length];
        const prompt =
          mode === "plan"
            ? `/plan Build a 4-step first-principles study roadmap for ${topic}`
            : mode === "feynman"
              ? `/feynman Ask me to explain a core concept in ${topic} in plain words and probe my gaps`
              : mode === "quiz"
                ? `/quiz Give me a prediction and transfer drill on ${topic}`
                : `/explain Start a Socratic session on the most important mental model in ${topic}`;
        return {title: topic, prompt, mode, basis: "profile" as const};
      });
    }
    return STARTER_TOPICS.map((item) => ({
      ...item,
      mode: item.mode as LearningMode,
      basis: "default" as const,
    }));
  }, [activeProject, learnerProfile.focusTopics, learnerProfile.defaultMode]);

  const turns = React.useMemo(
    () => (activeSessionId ? (turnsByTrack[activeSessionId] ?? []) : []),
    [activeSessionId, turnsByTrack],
  );
  const isStreaming = turns.some((t) => t.isStreaming);
  const allWireEvents = React.useMemo(
    () => (inspectorOpen ? turns.flatMap((t) => t.rawWireEvents) : EMPTY_WIRE_EVENTS),
    [inspectorOpen, turns],
  );
  const triagePlan = React.useMemo(() => {
    const scopeNodeIds = activeProject
      ? new Set(
          knowledgeGraph.nodes
            .filter((node) => node.projectIds.includes(activeProject.id))
            .map((node) => node.id),
        )
      : undefined;
    return getGraphTriagePlan(knowledgeGraph, { scopeNodeIds, maxTargets: 5 });
  }, [knowledgeGraph, activeProject]);

  const dueReviewConcepts = React.useMemo(
    () =>
      getDueConcepts(knowledgeGraph)
        .filter((node) => !activeProject || node.projectIds.includes(activeProject.id))
        .map(({ label }) => label),
    [knowledgeGraph, activeProject],
  );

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

  const trackUsage = React.useMemo(
    () => aggregateTrackUsage(turns, contextLimitForModel(agentId, activeModel)),
    [turns, agentId, activeModel],
  );

  const activeStatus = agentStatuses.find((a) => a.id === agentId);
  const installedRuntimes = agentStatuses.filter((a) => a.installed);
  const activeProbeError = probeErrors[agentId];
  const needsInstall = statusLoaded && !statusError && !activeStatus?.installed;
  const needsAuth =
    statusLoaded &&
    Boolean(activeStatus?.installed) &&
    Boolean(activeProbeError) &&
    /auth|login|sign/i.test(activeProbeError || "");

  return {
    starterItems,
    turns,
    isStreaming,
    allWireEvents,
    dueReviewConcepts,
    triagePlan,
    activeModelConfig,
    liveModels,
    activeModels,
    activeModel,
    activeEfforts,
    activeEffort,
    effectiveEfforts,
    effectiveEffort,
    trackUsage,
    activeStatus,
    installedRuntimes,
    activeProbeError,
    needsInstall,
    needsAuth,
  };
}

export type WorkspaceDerived = ReturnType<typeof useWorkspaceDerived>;
