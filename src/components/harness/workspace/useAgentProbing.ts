"use client";

import * as React from "react";
import {type AcpAgentId, type AcpBinaryStatus, type AcpSessionInfo} from "@/lib/acp/protocol";
import {isHttpAgentId, type HttpProviderConfig, type HttpProviderId} from "@/lib/llm/providers";

function modelConfigFor(info?: AcpSessionInfo) {
  return info?.configOptions.find((c) => c.id === "model" || c.category === "model");
}

function effortConfigFor(info?: AcpSessionInfo) {
  return info?.configOptions.find(
    (c) => c.id === "effort" || c.category === "thought_level" || c.category === "effort",
  );
}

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

/**
 * Extracted from page.tsx: ACP agent session probing and model/effort discovery.
 */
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
  const probedAgentsRef = React.useRef<Set<AcpAgentId>>(new Set());

  const probeHttpProvider = React.useCallback(
    async (id: HttpProviderId) => {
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
        if (data?.error) {
          setProbeErrors((prev) => ({...prev, [id]: data.error}));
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

  // Pre-load live models & effort options as soon as an installed runtime is selected
  React.useEffect(() => {
    if (isHttpAgentId(agentId)) {
      if (probedAgentsRef.current.has(agentId)) return;
      probedAgentsRef.current.add(agentId);
      void probeHttpProvider(agentId);
      return;
    }

    const status = agentStatuses.find((a) => a.id === agentId);
    if (!status?.installed) return;
    if (probedAgentsRef.current.has(agentId)) return;
    probedAgentsRef.current.add(agentId);

    const params = new URLSearchParams({agentId});
    if (effectiveCwd) params.set("cwd", effectiveCwd);

    let cancelled = false;
    setProbingAgent(agentId);

    fetch(`/api/acp/models?${params.toString()}`)
      .then(async (r) => ({ok: r.ok, data: await r.json().catch(() => null)}))
      .then(({ok, data}) => {
        if (cancelled) return;
        if (!ok || !data?.session) {
          const errMsg = typeof data?.error === "string" ? data.error : undefined;
          if (errMsg) setProbeErrors((prev) => ({...prev, [agentId]: errMsg}));
          return;
        }
        setProbeErrors((prev) => {
          if (!prev[agentId]) return prev;
          const next = {...prev};
          delete next[agentId];
          return next;
        });
        const info = data.session as AcpSessionInfo;
        setAgentSessions((prev) => ({...prev, [agentId]: info}));
        const currentModel = modelConfigFor(info)?.currentValue;
        if (currentModel) {
          setSelectedModels((prev) => (prev[agentId] ? prev : {...prev, [agentId]: currentModel}));
        }
        const currentEffort = effortConfigFor(info)?.currentValue;
        if (currentEffort) {
          setSelectedEfforts((prev) => (prev[agentId] ? prev : {...prev, [agentId]: currentEffort}));
        }
      })
      .catch(() => {
        probedAgentsRef.current.delete(agentId);
      })
      .finally(() => {
        if (!cancelled) setProbingAgent((cur) => (cur === agentId ? null : cur));
      });

    return () => {
      cancelled = true;
    };
  }, [agentId, agentStatuses, effectiveCwd, probeHttpProvider, setAgentSessions, setSelectedModels, setSelectedEfforts, setProbeErrors]);

  const clearProbeCache = React.useCallback(() => {
    probedAgentsRef.current.clear();
  }, []);

  return {
    probingAgent,
    probeHttpProvider,
    clearProbeCache,
  };
}
