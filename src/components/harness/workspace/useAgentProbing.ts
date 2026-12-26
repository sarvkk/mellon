"use client";

import * as React from "react";
import { effortConfigFor, modelConfigFor, type AcpAgentId, type AcpBinaryStatus, type AcpSessionInfo} from "@/lib/acp/protocol";
import {isHttpAgentId, type HttpProviderConfig, type HttpProviderId} from "@/lib/llm/providers";
import {markModelReady} from "@/lib/perf-metrics";

interface UseAgentProbingParams {
  agentId: AcpAgentId;
  agentStatuses: AcpBinaryStatus[];
  effectiveCwd: string;
  httpProviders: Record<HttpProviderId, HttpProviderConfig>;
  setAgentSessions: React.Dispatch<React.SetStateAction<Partial<Record<AcpAgentId, AcpSessionInfo>>>>;
  setSelectedModels: (value: Partial<Record<AcpAgentId, string>> | ((prev: Partial<Record<AcpAgentId, string>>) => Partial<Record<AcpAgentId, string>>)) => void;
  setSelectedEfforts: (value: Partial<Record<AcpAgentId, string>> | ((prev: Partial<Record<AcpAgentId, string>>) => Partial<Record<AcpAgentId, string>>)) => void;
  setProbeErrors: React.Dispatch<React.SetStateAction<Partial<Record<AcpAgentId, string>>>>;
  setAgentStatuses: React.Dispatch<React.SetStateAction<AcpBinaryStatus[]>>;
}

export function useAgentProbing({
  agentId,
  agentStatuses,
  effectiveCwd,
  httpProviders,
  setAgentSessions,
  setSelectedModels,
  setSelectedEfforts,
  setProbeErrors,
  setAgentStatuses,
}: UseAgentProbingParams) {
  const [probingAgent, setProbingAgent] = React.useState<AcpAgentId | null>(null);
  const probedAgentsRef = React.useRef(new Map<AcpAgentId, {cwd: string}>());

  const warmRef = React.useRef<{
    cwd: string;
    sessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  } | null>(null);
  const hydrateWarmSessions = React.useCallback(
    (sessions: Partial<Record<AcpAgentId, AcpSessionInfo>>, cwd?: string) => {
      // Status can arrive before the saved project has hydrated. Defer use
      // until the selected agent and its effective directory are both known.
      warmRef.current = cwd ? {cwd, sessions} : null;
    }, [],
  );

  const probeHttpProvider = React.useCallback(
    async (id: HttpProviderId) => {
      const probeStartedAt = performance.now();
      setProbingAgent(id);
      try {
        const res = await fetch("/api/acp/models", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({agentId: id, providerConfig: httpProviders[id]}),
        });
        const data = (await res.json().catch(() => null)) as {
          session?: AcpSessionInfo;
          reachable?: boolean;
          error?: string;
        } | null;

        if (data?.session) {
          markModelReady(performance.now() - probeStartedAt);
          setAgentSessions((prev) => ({...prev, [id]: data.session!}));
          const firstModel = modelConfigFor(data.session)?.currentValue;
          if (firstModel) {
            setSelectedModels((prev) => (prev[id] ? prev : {...prev, [id]: firstModel}));
          }
        }
        setAgentStatuses((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  installed: Boolean(data?.reachable) || id === "api",
                  path: httpProviders[id].baseUrl,
                  version: httpProviders[id].standard,
                }
              : a,
          ),
        );
        if (!res.ok || !data || data.error || data.reachable === false) {
          setProbeErrors((prev) => ({...prev, [id]: data?.error || "Connection failed"}));
        } else {
          setProbeErrors((prev) => {
            if (!prev[id]) return prev;
            const next = {...prev};
            delete next[id];
            return next;
          });
        }
      } catch (err) {
        setProbeErrors((prev) => ({
          ...prev,
          [id]: err instanceof Error ? err.message : "Failed to reach provider",
        }));
      } finally {
        setProbingAgent((cur) => (cur === id ? null : cur));
      }
    },
    [httpProviders, setAgentSessions, setSelectedModels, setAgentStatuses, setProbeErrors],
  );

  const probeAgent = React.useCallback(
    (targetId: AcpAgentId, force = false) => {
      if (isHttpAgentId(targetId)) {
        if (!force && probedAgentsRef.current.has(targetId)) return;
        probedAgentsRef.current.set(targetId, {cwd: ""});
        void probeHttpProvider(targetId);
        return;
      }

      const status = agentStatuses.find((a) => a.id === targetId);
      if (!status?.installed || !effectiveCwd) return;
      if (!force && probedAgentsRef.current.get(targetId)?.cwd === effectiveCwd) return;
      const request = {cwd: effectiveCwd};
      probedAgentsRef.current.set(targetId, request);
      const isCurrent = () => probedAgentsRef.current.get(targetId) === request;

      const params = new URLSearchParams({agentId: targetId, cwd: effectiveCwd});
      const probeStartedAt = performance.now();
      const warm = warmRef.current;
      const session = !force && warm?.cwd === effectiveCwd ? warm.sessions[targetId] : undefined;
      const result = session
        ? Promise.resolve({ok: true, data: {session}})
        : fetch(`/api/acp/models?${params.toString()}`)
            .then(async (r) => ({ok: r.ok, data: await r.json().catch(() => null)}));

      setProbingAgent(targetId);
      result
        .then(({ok, data}) => {
          if (!isCurrent()) return;
          if (!ok || !data?.session) {
            const errMsg = typeof data?.error === "string" ? data.error : undefined;
            setProbeErrors((prev) => ({...prev, [targetId]: errMsg || "Connection failed"}));
            return;
          }
          markModelReady(performance.now() - probeStartedAt);
          setProbeErrors((prev) => {
            if (!prev[targetId]) return prev;
            const next = {...prev};
            delete next[targetId];
            return next;
          });
          const info = data.session as AcpSessionInfo;
          setAgentSessions((prev) => ({...prev, [targetId]: info}));
          const currentModel = modelConfigFor(info)?.currentValue;
          if (currentModel) {
            setSelectedModels((prev) => (prev[targetId] ? prev : {...prev, [targetId]: currentModel}));
          }
          const currentEffort = effortConfigFor(info)?.currentValue;
          if (currentEffort) {
            setSelectedEfforts((prev) => (prev[targetId] ? prev : {...prev, [targetId]: currentEffort}));
          }
        })
        .catch(() => {
          if (isCurrent()) setProbeErrors((prev) => ({...prev, [targetId]: "Connection failed"}));
        })
        .finally(() => {
          if (!probedAgentsRef.current.has(targetId) || isCurrent()) {
            setProbingAgent((cur) => (cur === targetId ? null : cur));
          }
        });
    },
    [agentStatuses, effectiveCwd, probeHttpProvider, setAgentSessions, setSelectedModels, setSelectedEfforts, setProbeErrors],
  );

  React.useEffect(() => {
    probeAgent(agentId);
  }, [agentId, probeAgent]);

  const clearProbeCache = React.useCallback(() => {
    warmRef.current = null;
    probedAgentsRef.current.clear();
  }, []);

  return {
    probingAgent,
    probeAgent,
    probeHttpProvider,
    clearProbeCache,
    hydrateWarmSessions,
  };
}
