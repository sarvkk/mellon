"use client";

import * as React from "react";
import { ACP_AGENTS } from "@/lib/acp/protocol";
import { PanelLeftOpen } from "lucide-react";
import type { WorkspaceShellContext } from "./workspace-types";

export function WorkspaceHeader({ ctx }: { ctx: WorkspaceShellContext }) {
  const {
    activeProject,
    activeSessionId,
    activeStatus,
    agentId,
    isStreaming,
    learnerProfile,
    learningMode,
    needsAuth,
    needsInstall,
    probingAgent,
    rechecking,
    sessions,
    setHandoffOpen,
    setSidebarCollapsed,
    setSnoozedOpen,
    sidebarCollapsed,
    statusLoaded,
    turns,
  } = ctx;

  const hasTurns = turns.length > 0;
  const activeTrack = sessions.find((s) => s.id === activeSessionId);
  const title = hasTurns
    ? (activeTrack?.title ?? "New study track")
    : activeProject
      ? activeProject.name
      : "New study track";
  const subtitle = [
    hasTurns && activeProject ? activeProject.name : null,
    learnerProfile.name ? `Learning as ${learnerProfile.name}` : "Active learning",
    `/${learningMode}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Show sidebar"
              title="Show sidebar (⌘B)"
              className="-ml-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <PanelLeftOpen className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-[13px] font-medium text-ink">{title}</h1>
            <p className="truncate text-[11px] text-dim">{subtitle}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {turns.length > 0 && (
            <button
              type="button"
              disabled={isStreaming}
              onClick={() => setHandoffOpen(true)}
              title="Hand off this track to another agent"
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 text-[11px] text-dim transition-colors motion-reduce:transition-none hover:bg-panel-2 hover:text-ink disabled:opacity-40"
            >
              <span>Handoff</span>
            </button>
          )}
          {sessions.some(
            (s) => s.snoozedUntil && Date.parse(s.snoozedUntil) > Date.now() && !s.archived && !s.settled,
          ) && (
            <button
              type="button"
              onClick={() => setSnoozedOpen(true)}
              title="View snoozed tracks"
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <span>Snoozed</span>
              <span className="font-mono tabular-nums text-ink">
                {
                  sessions.filter(
                    (s) =>
                      s.snoozedUntil && Date.parse(s.snoozedUntil) > Date.now() && !s.archived && !s.settled,
                  ).length
                }
              </span>
            </button>
          )}

          {(() => {
            const isChecking = !statusLoaded || rechecking || probingAgent === agentId;
            const isConnected = !isChecking && Boolean(activeStatus?.installed) && !needsAuth;
            const statusLabel = isChecking
              ? `Checking ${ACP_AGENTS[agentId].shortLabel}…`
              : needsInstall
                ? `${ACP_AGENTS[agentId].shortLabel} not installed`
                : needsAuth
                  ? `${ACP_AGENTS[agentId].shortLabel} needs sign-in`
                  : `${ACP_AGENTS[agentId].shortLabel} connected`;
            return (
              <span
                role="status"
                aria-label={statusLabel}
                title={activeStatus?.path ? `${statusLabel} (${activeStatus.path})` : statusLabel}
                className="inline-flex shrink-0 items-center gap-2 text-xs text-dim"
              >
                <span
                  aria-hidden
                  className={
                    isChecking
                      ? "h-2 w-2 rounded-full bg-brand animate-pulse"
                      : isConnected
                        ? "h-2 w-2 rounded-full bg-ok"
                        : "h-2 w-2 rounded-full bg-danger"
                  }
                />
                <span className="hidden sm:inline">{statusLabel}</span>
              </span>
            );
          })()}
        </div>
      </header>
    </>
  );
}
