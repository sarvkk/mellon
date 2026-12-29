"use client";

import * as React from "react";
import type {AcpAgentId, AcpBinaryStatus, AcpSessionInfo} from "@/lib/acp/protocol";
import type {RuntimeSession} from "@/lib/client-runtime/types";

export function useAgentStatus(params: {
  setAgentStatuses: (value: AcpBinaryStatus[] | ((prev: AcpBinaryStatus[]) => AcpBinaryStatus[])) => void;
  setStatusLoaded: (value: boolean) => void;
  setStatusError: (value: boolean) => void;
  setRechecking: (value: boolean) => void;
  setCwd: (value: string) => void;
  setAgentId: (value: AcpAgentId | ((prev: AcpAgentId) => AcpAgentId)) => void;
  setSessions: (value: RuntimeSession[] | ((prev: RuntimeSession[]) => RuntimeSession[])) => void;
  onWarmSessions?: (warmSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>, serverCwd?: string) => void;
}) {
  const {
    setAgentStatuses,
    setStatusLoaded,
    setStatusError,
    setRechecking,
    setCwd,
    setAgentId,
    setSessions,
    onWarmSessions,
  } = params;
  const onWarmSessionsRef = React.useRef(onWarmSessions);
  onWarmSessionsRef.current = onWarmSessions;

  const refreshAgentStatuses = React.useCallback(
    (autoPickInstalled = false) => {
      setRechecking(true);
      setStatusError(false);
      fetch(autoPickInstalled ? "/api/acp/status" : "/api/acp/status?refresh=1")
        .then(async (r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((data) => {
          if (data.warmSessions && typeof data.warmSessions === "object") {
            onWarmSessionsRef.current?.(
              data.warmSessions as Partial<Record<AcpAgentId, AcpSessionInfo>>,
              typeof data.cwd === "string" ? data.cwd : undefined,
            );
          }
          if (Array.isArray(data.agents)) {
            const list = data.agents as AcpBinaryStatus[];
            setAgentStatuses(list);
            if (autoPickInstalled) {
              let preferred: string | null = null;
              try { preferred = localStorage.getItem("mellon:default-agent"); } catch { /* Session only */ }
              setAgentId((current) => {
                // The API adapter is always present, even without credentials.
                const candidates = list.filter(a => a.installed && (a.id !== "api" || a.version === "env key"));
                return candidates.find(a => a.id === preferred)?.id ?? candidates.find(a => a.id === current)?.id ?? candidates[0]?.id ?? current;
              });
            }
          }
          if (data.cwd) setCwd(data.cwd);
        })
        .catch(() => {
          setStatusError(true);
        })
        .finally(() => {
          setStatusLoaded(true);
          setRechecking(false);
        });
    },
    [setAgentStatuses, setStatusLoaded, setStatusError, setRechecking, setCwd, setAgentId],
  );

  React.useEffect(() => {
    refreshAgentStatuses(true);
  }, [refreshAgentStatuses]);

  React.useEffect(() => {
    const expireSnoozed = () => {
      const now = Date.now();
      setSessions((prev) => {
        let changed = false;
        const next = prev.map((session) => {
          if (session.snoozedUntil && Date.parse(session.snoozedUntil) <= now) {
            changed = true;
            return {...session, snoozedUntil: undefined};
          }
          return session;
        });
        return changed ? next : prev;
      });
    };
    expireSnoozed();
    const timer = window.setInterval(expireSnoozed, 15_000);
    return () => window.clearInterval(timer);
  }, [setSessions]);

  return {refreshAgentStatuses};
}
