"use client";

import * as React from "react";
import {toast} from "sonner";
import {ACP_AGENTS, type AcpAgentId, type HarnessTurn} from "@/lib/acp/protocol";
import {buildHandoffPrompt} from "@/lib/agent-handoff";
import {formatTrackAsMarkdown, slugifyFilename} from "@/lib/track-export";
import type {ClientRuntime} from "@/lib/client-runtime/runtime";
import {usePromptExecution} from "./usePromptExecution";
import {useTrackController} from "./useTrackController";
import {useCheckpointActions} from "./useCheckpointActions";
import type {WorkspaceUiState} from "./useWorkspaceUiState";
import type {WorkspaceDerived} from "./useWorkspaceDerived";
import type {WorkspaceRuntime} from "./useWorkspaceRuntime";

interface UseWorkspaceActionsParams {
  runtime: ClientRuntime;
  ui: WorkspaceUiState;
  ws: WorkspaceRuntime;
  derived: WorkspaceDerived;
}

export function useWorkspaceActions({runtime, ui, ws, derived}: UseWorkspaceActionsParams) {
  const {runtimeState: rs, agentState, workspace} = ws;

  const handleAgentChange = (id: AcpAgentId) => {
    ui.setAgentId(id);
    toast.success(`Runtime switched to ${ACP_AGENTS[id].label}`);
  };

  const {runPrompt} = usePromptExecution({
    runtime,
    agentId: ui.agentId,
    sessionMode: ui.sessionMode,
    learningMode: ui.learningMode,
    activeSessionId: rs.activeSessionId,
    activeDraftId: ui.activeDraftId,
    sessions: rs.sessions,
    turnsByTrack: rs.turnsByTrack,
    selectedModels: rs.selectedModels,
    selectedEfforts: rs.selectedEfforts,
    selectedSpeeds: rs.selectedSpeeds,
    agentSessions: agentState.agentSessions,
    httpProviders: workspace.httpProviders,
    learnerProfile: workspace.learnerProfile,
    activeProject: ws.activeProject,
    effectiveCwd: ws.effectiveCwd,
    setSessions: rs.setSessions,
    setActiveSessionId: rs.setActiveSessionId,
    setDrafts: rs.setDrafts,
    setActiveDraftId: ui.setActiveDraftId,
    setDraftsByTrack: rs.setDraftsByTrack,
    setTurnsByTrack: rs.setTurnsByTrack,
    setQueuedFollowUps: ui.setQueuedFollowUps,
    pendingSteerRef: ui.pendingSteerRef,
    queuedFollowUpsRef: ui.queuedFollowUpsRef,
  });

  const handleFollowUp = React.useCallback(
    (q: string) => {
      void runPrompt(q);
    },
    [runPrompt],
  );

  const handleResolvePermission = React.useCallback(
    async (turnId: string, requestId: string, optionId: string | null) => {
      await runtime.resolvePermission(turnId, requestId, optionId);
    },
    [runtime],
  );

  const stopActiveTurn = () => {
    if (!rs.activeSessionId) return;
    runtime.stopTurn(rs.activeSessionId, {
      agentId: ui.agentId,
      cwd: ws.effectiveCwd || undefined,
    });
  };

  const trackActions = useTrackController({
    promptInputRef: ui.promptInputRef,
    activeDraftId: ui.activeDraftId,
    setDrafts: rs.setDrafts,
    setActiveDraftId: ui.setActiveDraftId,
    agentId: ui.agentId,
    setPromptInput: ui.setPromptInput,
    setDraftsByTrack: rs.setDraftsByTrack,
    activeSessionId: rs.activeSessionId,
    setActiveSessionId: rs.setActiveSessionId,
    draftsByTrack: rs.draftsByTrack,
    drafts: rs.drafts,
    sessions: rs.sessions,
    setSessions: rs.setSessions,
    projects: workspace.projects,
    turns: derived.turns,
    turnsByTrack: rs.turnsByTrack,
    setTurnsByTrack: rs.setTurnsByTrack,
    ensureTrackLoaded: (id: string) => runtime.ensureTrackLoaded(id),
    isTrackLoaded: (id: string) => runtime.isTrackLoaded(id),
    activeProject: ws.activeProject,
  });

  const exportActiveTrackMarkdown = React.useCallback(() => {
    if (!rs.activeSessionId || derived.turns.length === 0) return;
    const session = rs.sessions.find((s) => s.id === rs.activeSessionId);
    const title = session?.title || "Mellon Study Track";
    const markdown = formatTrackAsMarkdown(title, derived.turns);
    const blob = new Blob([markdown], {type: "text/markdown;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = slugifyFilename(title);
    a.href = url;
    a.download = `${slug}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${slug}.md`);
  }, [rs.activeSessionId, rs.sessions, derived.turns]);

  const {performCheckpointRevert} = useCheckpointActions({
    activeProject: ws.activeProject,
    effectiveCwd: ws.effectiveCwd,
  });

  const handleRevertCheckpointClick = React.useCallback(
    (turn: HarnessTurn) => {
      if (!turn.checkpoint) return;
      const capabilities = ACP_AGENTS[turn.agentId].capabilities;
      if (capabilities.supportsRollback) {
        void performCheckpointRevert(turn.checkpoint.id);
        return;
      }
      ui.setRevertTarget({turn, checkpoint: turn.checkpoint});
    },
    [performCheckpointRevert, ui],
  );

  const handleRevertOnly = React.useCallback(async () => {
    if (!ui.revertTarget) return;
    ui.setRevertingCheckpoint(true);
    const ok = await performCheckpointRevert(ui.revertTarget.checkpoint.id);
    ui.setRevertingCheckpoint(false);
    if (ok) ui.setRevertTarget(null);
  }, [ui, performCheckpointRevert]);

  const handleForkAndRevert = React.useCallback(async () => {
    if (!ui.revertTarget) return;
    ui.setRevertingCheckpoint(true);
    const ok = await performCheckpointRevert(ui.revertTarget.checkpoint.id);
    ui.setRevertingCheckpoint(false);
    if (ok) {
      trackActions.forkCurrentTrack("(fork)");
      ui.setRevertTarget(null);
    }
  }, [ui, trackActions, performCheckpointRevert]);

  const handleHandoffConfirm = React.useCallback(
    (toAgentId: AcpAgentId, promptOrNote: string) => {
      if (!rs.activeSessionId) {
        ui.setHandoffOpen(false);
        return;
      }
      const trackId = rs.activeSessionId;
      const sourceAgent = ui.agentId;
      const trackTurns = rs.turnsByTrack[trackId] ?? derived.turns;
      const concepts = workspace.knowledgeGraph.nodes.filter((node) =>
        node.trackIds.includes(trackId),
      );
      const trimmed = promptOrNote.trim();
      const prompt = trimmed || buildHandoffPrompt({
        fromAgentId: sourceAgent,
        toAgentId,
        learningMode: ui.learningMode,
        turns: trackTurns,
        concepts,
        note: "",
      });
      rs.setSessions((prev) =>
        prev.map((session) =>
          session.id === trackId
            ? {...session, agentId: toAgentId, updatedAt: "Just now"}
            : session,
        ),
      );
      ui.setAgentId(toAgentId);
      ui.setHandoffOpen(false);
      toast.success(`Handed off to ${ACP_AGENTS[toAgentId].shortLabel}.`);
      void runPrompt(prompt, undefined, undefined, toAgentId);
    },
    [rs, ui, workspace.knowledgeGraph, derived.turns, runPrompt],
  );

  const handleRecheck = () => {
    agentState.clearProbeCache();
    agentState.setProbeErrors({});
    agentState.refreshAgentStatuses(false);
    toast("Rechecking installed runtimes…");
  };

  const copyCommand = (cmd: string) => {
    navigator.clipboard?.writeText(cmd).then(
      () => toast.success("Copied command"),
      () => toast.error("Could not copy command"),
    );
  };

  return {
    ...trackActions,
    runPrompt,
    handleFollowUp,
    handleResolvePermission,
    stopActiveTurn,
    handleAgentChange,
    exportActiveTrackMarkdown,
    handleRevertCheckpointClick,
    handleRevertOnly,
    handleForkAndRevert,
    handleHandoffConfirm,
    handleRecheck,
    copyCommand,
  };
}
