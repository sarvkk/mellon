"use client";

import * as React from "react";
import type {SidebarNav} from "@/components/beautiful-ui/SidebarNav";
import type {PromptBar} from "@/components/beautiful-ui/PromptBar";
import {createClientRuntime} from "@/lib/client-runtime/runtime";
import {createBrowserTransport} from "@/lib/client-runtime/browser-transport";
import {useWorkspaceUiState} from "./useWorkspaceUiState";
import {useWorkspaceRuntime} from "./useWorkspaceRuntime";
import {useWorkspaceDerived} from "./useWorkspaceDerived";
import {useWorkspaceActions} from "./useWorkspaceActions";
import {useFeedScroll} from "./useFeedScroll";
import {useKeyboardShortcuts} from "./useKeyboardShortcuts";
import {buildModalContext, buildShellContext} from "./buildWorkspaceContexts";
import {useDesktopNotifications} from "./useDesktopNotifications";

/**
 * Composition root extracted from page.tsx: wires runtime state, workspace
 * hooks, feed scroll, shortcuts, and the sidebar/prompt/modal contexts.
 */
export function useMellonWorkspace() {
  const [runtime] = React.useState(() => createClientRuntime(createBrowserTransport()));
  const ui = useWorkspaceUiState();
  const ws = useWorkspaceRuntime({runtime, ui});
  const {runtimeState: rs, agentState, workspace} = ws;

  const derived = useWorkspaceDerived({
    agentId: ui.agentId,
    activeSessionId: rs.activeSessionId,
    turnsByTrack: rs.turnsByTrack,
    agentSessions: agentState.agentSessions,
    selectedModels: rs.selectedModels,
    selectedEfforts: rs.selectedEfforts,
    activeProject: ws.activeProject,
    learnerProfile: workspace.learnerProfile,
    agentStatuses: agentState.agentStatuses,
    statusLoaded: agentState.statusLoaded,
    statusError: agentState.statusError,
    probeErrors: agentState.probeErrors,
  });

  const actions = useWorkspaceActions({runtime, ui, ws, derived});

  useDesktopNotifications({
    isStreaming: derived.isStreaming,
    turns: derived.turns,
    pendingPermissions: rs.pendingPermissions,
  });

  const feedScroll = useFeedScroll({
    turns: derived.turns,
    feedScrollRef: ui.feedScrollRef,
    activeSessionId: rs.activeSessionId,
  });

  useKeyboardShortcuts({
    keybinds: workspace.keybinds,
    sessions: rs.sessions,
    activeSessionId: rs.activeSessionId,
    isStreaming: derived.isStreaming,
    cmdOpen: ui.cmdOpen,
    settingsOpen: ui.settingsOpen,
    usageOpen: ui.usageOpen,
    inspectorOpen: ui.inspectorOpen,
    setupOpen: ui.setupOpen,
    onboardingOpen: ui.onboardingOpen,
    graphOpen: ui.graphOpen,
    modelPickerOpen: ui.modelPickerOpen,
    snoozedOpen: ui.snoozedOpen,
    notesOpen: ui.notesOpen,
    setCmdOpen: ui.setCmdOpen,
    setSidebarCollapsed: ui.setSidebarCollapsed,
    setSettingsOpen: ui.setSettingsOpen,
    setUsageOpen: ui.setUsageOpen,
    setInspectorOpen: ui.setInspectorOpen,
    setModelPickerOpen: ui.setModelPickerOpen,
    setSetupOpen: ui.setSetupOpen,
    setLearningMode: ui.setLearningMode,
    handleAgentChange: actions.handleAgentChange,
    handleSelectSession: actions.handleSelectSession,
    openNewDraft: actions.openNewDraft,
    stopActiveTurn: actions.stopActiveTurn,
    runPrompt: actions.runPrompt,
    handlePromptInputChange: actions.handlePromptInputChange,
    promptTextareaRef: ui.promptTextareaRef,
  });

  const onSettingsOpenChange = (open: boolean) => {
    ui.setSettingsOpen(open);
    if (!open) ui.setInitialSettingsSection(undefined);
  };

  const modalContext = buildModalContext({
    ...ui,
    ...workspace,
    ...rs,
    ...agentState,
    ...derived,
    ...actions,
    initialSettingsSection: ui.initialSettingsSection,
    onSettingsOpenChange,
    scrollToTurn: feedScroll.scrollToTurn,
  });

  const shellContext = buildShellContext({
    ...ui,
    ...workspace,
    ...rs,
    ...agentState,
    ...derived,
    ...actions,
    runtime,
    turnsVirtualizer: feedScroll.turnsVirtualizer,
  });

  const closeMobileSidebar = () => {
    if (ui.narrow) ui.setSidebarCollapsed(true);
  };
  const sidebarProps: React.ComponentProps<typeof SidebarNav> = {
    sessions: rs.sessions,
    activeSessionId: rs.activeSessionId,
    projects: workspace.projects,
    activeProjectId: workspace.activeProjectId,
    onSelectProject: (id) => {
      workspace.handleSelectProject(id);
      closeMobileSidebar();
    },
    onAddProject: workspace.handleAddProject,
    onRemoveProject: workspace.handleRemoveProject,
    drafts: rs.drafts,
    draftsByTrack: rs.draftsByTrack,
    activeDraftId: ui.activeDraftId,
    onSelectDraft: (id) => {
      actions.handleSelectDraft(id);
      closeMobileSidebar();
    },
    onDeleteDraft: actions.handleDeleteDraft,
    onSelectSession: (id) => {
      actions.handleSelectSession(id);
      closeMobileSidebar();
    },
    onNewSession: () => {
      actions.openNewDraft();
      closeMobileSidebar();
    },
    onArchiveSession: actions.onArchiveSession,
    onSettleSession: actions.onSettleSession,
    onRestoreSession: actions.onRestoreSession,
    onRenameSession: actions.onRenameSession,
    onMoveSessionToProject: actions.onMoveSessionToProject,
    onSnoozeSession: actions.onSnoozeSession,
    onDeleteSession: actions.onDeleteSession,
    trackUsage: derived.trackUsage,
    onOpenUsage: () => {
      closeMobileSidebar();
      ui.setUsageOpen(true);
    },
    onOpenCommandPalette: () => {
      closeMobileSidebar();
      ui.setCmdOpen(true);
    },
    onOpenSettings: () => {
      closeMobileSidebar();
      ui.setSettingsOpen(true);
    },
    onOpenKnowledgeGraph: () => {
      closeMobileSidebar();
      ui.setGraphScope("all");
      ui.setGraphOpen(true);
    },
    knowledgeNodeCount: workspace.knowledgeGraph.nodes.length,
    collapsed: ui.sidebarCollapsed,
    onCollapsedChange: ui.setSidebarCollapsed,
  };

  const promptBarProps: React.ComponentProps<typeof PromptBar> = {
    resetKey: rs.activeSessionId || ui.activeDraftId || "new",
    compactNewThread: derived.turns.length === 0,
    agentId: ui.agentId,
    onAgentChange: actions.handleAgentChange,
    sessionMode: ui.sessionMode,
    onSessionModeChange: ui.setSessionMode,
    learningMode: ui.learningMode,
    onLearningModeChange: ui.setLearningMode,
    isStreaming: derived.isStreaming,
    queuedPrompt: rs.activeSessionId ? (ui.queuedFollowUps[rs.activeSessionId]?.prompt ?? null) : null,
    onClearQueued: () => {
      if (!rs.activeSessionId) return;
      ui.setQueuedFollowUps((prev) => {
        if (!(rs.activeSessionId in prev)) return prev;
        const next = {...prev};
        delete next[rs.activeSessionId];
        return next;
      });
    },
    onQueue: (prompt, attachments) => {
      if (!rs.activeSessionId) return;
      ui.setQueuedFollowUps((prev) => ({
        ...prev,
        [rs.activeSessionId]: {prompt, attachments},
      }));
    },
    onSteer: (prompt, attachments) => {
      if (!rs.activeSessionId) return;
      ui.pendingSteerRef.current[rs.activeSessionId] = {prompt, attachments};
      runtime.stopTurn(rs.activeSessionId, {
        agentId: ui.agentId,
        cwd: ws.effectiveCwd || undefined,
      });
    },
    models: derived.activeModels,
    model: derived.activeModel,
    onModelChange: (m) => rs.setSelectedModels((prev) => ({...prev, [ui.agentId]: m})),
    modelsLoading: agentState.probingAgent === ui.agentId,
    modelsLive: derived.liveModels.length > 0,
    efforts: derived.effectiveEfforts,
    effort: derived.effectiveEffort,
    onEffortChange: (e) => rs.setSelectedEfforts((prev) => ({...prev, [ui.agentId]: e})),
    value: ui.promptInput,
    onValueChange: actions.handlePromptInputChange,
    valueRef: ui.promptInputRef,
    textareaRef: ui.promptTextareaRef,
    modelPickerOpen: ui.modelPickerOpen,
    onModelPickerOpenChange: ui.setModelPickerOpen,
    agentStatuses: agentState.agentStatuses,
    agentSessions: agentState.agentSessions,
    selectedModels: rs.selectedModels,
    selectedEfforts: rs.selectedEfforts,
    probeErrors: agentState.probeErrors,
    probingAgent: agentState.probingAgent,
    onRecheck: actions.handleRecheck,
    onCopyCommand: actions.copyCommand,
    onOpenSettings: () => {
      closeMobileSidebar();
      ui.setSettingsOpen(true);
    },
    onSelectModelForAgent: (targetAgent, nextModel) =>
      rs.setSelectedModels((prev) => ({...prev, [targetAgent]: nextModel})),
    onSelectEffortForAgent: (targetAgent, nextEffort) =>
      rs.setSelectedEfforts((prev) => ({...prev, [targetAgent]: nextEffort})),
    onSubmit: (p, attachments) => actions.runPrompt(p, undefined, attachments),
    onStop: actions.stopActiveTurn,
  };

  return {
    modalContext,
    shellContext,
    narrow: ui.narrow,
    sidebarProps,
    promptBarProps,
    feedScrollRef: ui.feedScrollRef,
    isNearBottom: feedScroll.isNearBottom,
    scrollToBottom: feedScroll.scrollToBottom,
    scrollToTurn: feedScroll.scrollToTurn,
    handleFeedScroll: feedScroll.handleFeedScroll,
  };
}
