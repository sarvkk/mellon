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

  const probeAgent = React.useCallback(
    (targetId: AcpAgentId, force = false) => {
      if (isHttpAgentId(targetId)) {
        if (!force && probedAgentsRef.current.has(targetId)) return;
        probedAgentsRef.current.add(targetId);
        void probeHttpProvider(targetId);
        return;
      }

      const status = agentStatuses.find((a) => a.id === targetId);
      if (!status?.installed) return;
      if (!force && probedAgentsRef.current.has(targetId)) return;
      probedAgentsRef.current.add(targetId);

      const params = new URLSearchParams({agentId: targetId});
      if (effectiveCwd) params.set("cwd", effectiveCwd);

      setProbingAgent(targetId);

      fetch(`/api/acp/models?${params.toString()}`)
        .then(async (r) => ({ok: r.ok, data: await r.json().catch(() => null)}))
        .then(({ok, data}) => {
          if (!ok || !data?.session) {
            const errMsg = typeof data?.error === "string" ? data.error : undefined;
            if (errMsg) setProbeErrors((prev) => ({...prev, [targetId]: errMsg}));
            return;
          }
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
          probedAgentsRef.current.delete(targetId);
        })
        .finally(() => {
          setProbingAgent((cur) => (cur === targetId ? null : cur));
        });
    },
    [agentStatuses, effectiveCwd, probeHttpProvider, setAgentSessions, setSelectedModels, setSelectedEfforts, setProbeErrors],
  );

  const hydrateWarmSessions = React.useCallback(
    (warmSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>, serverCwd?: string) => {
      if (effectiveCwd && serverCwd && effectiveCwd !== serverCwd) return;
      const entries = Object.entries(warmSessions) as Array<[AcpAgentId, AcpSessionInfo | undefined]>;
      const valid = entries.filter((pair): pair is [AcpAgentId, AcpSessionInfo] => Boolean(pair[1]));
      if (valid.length === 0) return;
      for (const [id] of valid) {
        probedAgentsRef.current.add(id);
      }
      setAgentSessions((prev) => {
        const next = {...prev};
        for (const [id, info] of valid) {
          if (!next[id]) next[id] = info;
        }
        return next;
      });
      setSelectedModels((prev) => {
        let next = prev;
        for (const [id, info] of valid) {
          const currentModel = modelConfigFor(info)?.currentValue;
          if (currentModel && !next[id]) {
            next = next === prev ? {...prev, [id]: currentModel} : {...next, [id]: currentModel};
          }
        }
        return next;
      });
      setSelectedEfforts((prev) => {
        let next = prev;
        for (const [id, info] of valid) {
          const currentEffort = effortConfigFor(info)?.currentValue;
          if (currentEffort && !next[id]) {
            next = next === prev ? {...prev, [id]: currentEffort} : {...next, [id]: currentEffort};
          }
        }
        return next;
      });
    },
    [effectiveCwd, setAgentSessions, setSelectedModels, setSelectedEfforts],
  );

  // Pre-load live models & effort options as soon as an installed runtime is selected
  React.useEffect(() => {
    probeAgent(agentId);
  }, [agentId, probeAgent]);

  const clearProbeCache = React.useCallback(() => {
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
