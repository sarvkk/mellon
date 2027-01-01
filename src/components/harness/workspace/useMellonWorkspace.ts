"use client";

import * as React from "react";
import { isHttpAgentId, DEFAULT_HTTP_PROVIDERS } from "@/lib/llm/providers";
import { activeTrack, trackContext } from "@/lib/track-context";
import { useContinuation } from "./useContinuation";
import type { StudyStarter } from "@/lib/study-starters";
import {toast} from "sonner";
import {ACP_AGENTS, type AcpAgentId} from "@/lib/acp/protocol";
import type {SidebarNav} from "@/components/beautiful-ui/SidebarNav";
import type {PromptBar} from "@/components/beautiful-ui/PromptBar";
import {createClientRuntime} from "@/lib/client-runtime/runtime";
import {hasWorkspaceContent} from "@/lib/client-runtime/reconcile";
import {createBrowserTransport} from "@/lib/client-runtime/browser-transport";
import {useWorkspaceUiState} from "./useWorkspaceUiState";
import {useWorkspaceRuntime} from "./useWorkspaceRuntime";
import {contextUsagePct, useWorkspaceDerived} from "./useWorkspaceDerived";
import {useWorkspaceActions} from "./useWorkspaceActions";
import {useFeedScroll} from "./useFeedScroll";
import {useKeyboardShortcuts} from "./useKeyboardShortcuts";
import {useDesktopNotifications} from "./useDesktopNotifications";
import {subscribeLabSubmission} from "@/lib/lab-events";
import {patchUrlNavState, readUrlNavState} from "@/lib/url-nav-state";
import {markComposerUsable, startTrackReopenMeasure} from "@/lib/perf-metrics";

export function useMellonWorkspace() {
  const [runtime] = React.useState(() => createClientRuntime(createBrowserTransport()));
  const ui = useWorkspaceUiState();
  const preservePromptRef = React.useRef(false);
  const ws = useWorkspaceRuntime({runtime, ui, preservePromptRef});
  const {runtimeState: rs, agentState, workspace} = ws;

  const derived = useWorkspaceDerived({
    agentId: ui.agentId,
    activeSessionId: rs.activeSessionId,
    turnsByTrack: rs.turnsByTrack,
    agentSessions: agentState.agentSessions,
    selectedModels: rs.selectedModels,
    selectedEfforts: rs.selectedEfforts,
    selectedSpeeds: rs.selectedSpeeds,
    activeProject: ws.activeProject,
    knowledgeGraph: workspace.knowledgeGraph,
    inspectorOpen: ui.inspectorOpen,
    agentStatuses: agentState.agentStatuses,
    statusLoaded: agentState.statusLoaded,
    statusError: agentState.statusError,
    probeErrors: agentState.probeErrors,
  });

  const actions = useWorkspaceActions({runtime, ui, ws, derived});

  useDesktopNotifications({
    ready:ws.serverHydrated, project:ws.activeProject?.id, open:ui.setMicroDrillOpen,
    isStreaming: derived.isStreaming,
    pendingPermissions: rs.pendingPermissions,
  });

  const feedScroll = useFeedScroll({
    turns: derived.turns,
    feedScrollRef: ui.feedScrollRef,
    activeSessionId: rs.activeSessionId,
  });

  const orderedSessions = React.useMemo(() =>
    rs.sessions.toSorted((a, b) => Number(!!b.pinned) - Number(!!a.pinned)), [rs.sessions]);
  const [filterOpen, setFilterOpen] = React.useState(false);

  const stashKey = rs.activeSessionId || "__new__";
  const [promptValueVersion, setPromptValueVersion] = React.useState(0);
  const [stashedByTrack, setStashedByTrack] = React.useState<Record<string, string[]>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const parsed = JSON.parse(window.localStorage.getItem("mellon-stashed:v1") || "{}");
      return parsed && typeof parsed === "object" ? (parsed as Record<string, string[]>) : {};
    } catch {
      return {};
    }
  });
  const stashedByTrackRef = React.useRef(stashedByTrack);
  stashedByTrackRef.current = stashedByTrack;

  const updateStashed = React.useCallback((next: Record<string, string[]>) => {
    stashedByTrackRef.current = next;
    setStashedByTrack(next);
    try {
      window.localStorage.setItem("mellon-stashed:v1", JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const setComposerForced = React.useCallback(
    (nextText: string) => {
      actions.handlePromptInputChange(nextText);
      setPromptValueVersion((v) => v + 1);
    },
    [actions],
  );

  React.useEffect(() => {
    return subscribeLabSubmission((promptText) => {
      setComposerForced(promptText);
      ui.promptTextareaRef.current?.focus();
    });
  }, [setComposerForced, ui.promptTextareaRef]);

  const urlHydratedRef = React.useRef(false);
  React.useEffect(() => {
    markComposerUsable();
  }, []);
  const activeTrackReady = Boolean(
    rs.activeSessionId &&
      !rs.loadingTrackIds[rs.activeSessionId] &&
      (Object.prototype.hasOwnProperty.call(rs.turnsByTrack, rs.activeSessionId) ||
        !rs.turnCountsByTrack[rs.activeSessionId]),
  );
  React.useEffect(() => {
    if (!rs.activeSessionId || !activeTrackReady) return;
    const count = (rs.turnsByTrack[rs.activeSessionId] ?? []).length;
    return startTrackReopenMeasure(rs.activeSessionId, count);
  }, [rs.activeSessionId, activeTrackReady]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (!urlHydratedRef.current) {
      urlHydratedRef.current = true;
      const nav = readUrlNavState();
      if (nav.panel === "packs") ui.setPacksOpen(true);
      else if (nav.panel === "graph") {
        if (nav.graphScope) ui.setGraphScope(nav.graphScope);
        ui.setGraphOpen(true);
      } else if (nav.panel === "review") {
        ui.setMicroDrillOpen(true);
      }
      return;
    }
    if (ui.microDrillOpen) {
      patchUrlNavState({panel: "review", packDifficulty: null, graphView: null, graphMastery: null, graphScope: null});
    } else if (!ui.packsOpen && !ui.graphOpen) {
      patchUrlNavState({panel: null, packDifficulty: null, graphView: null, graphMastery: null, graphScope: null});
    }
  }, [ui.packsOpen, ui.graphOpen, ui.microDrillOpen, ui.setPacksOpen, ui.setGraphOpen, ui.setGraphScope, ui.setMicroDrillOpen]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const queuedPrompt = sessionStorage.getItem("mellon-prompt-handoff") || params.get("prompt");
    sessionStorage.removeItem("mellon-prompt-handoff");
    if (queuedPrompt && queuedPrompt.trim()) {
      preservePromptRef.current = true;
      setComposerForced(queuedPrompt.trim());
      params.delete("prompt");
      const rest = params.toString();
      window.history.replaceState(null, "", rest ? `/?${rest}` : "/");
      window.requestAnimationFrame(() => ui.promptTextareaRef.current?.focus());
    }
  }, [setComposerForced, ui.promptTextareaRef]);

  React.useEffect(() => {
    const desktop = (
      window as unknown as {
        mellonDesktop?: {
          onInjectPrompt?: (handler: (prompt: string) => void) => () => void;
        };
      }
    ).mellonDesktop;
    if (!desktop?.onInjectPrompt) return;
    return desktop.onInjectPrompt((prompt) => {
      if (!prompt.trim()) return;
      preservePromptRef.current = true;
      setComposerForced(prompt.trim());
      window.requestAnimationFrame(() => ui.promptTextareaRef.current?.focus());
    });
  }, [setComposerForced, ui.promptTextareaRef]);

  const stashedMessages = stashedByTrack[stashKey] ?? [];

  const popStashedMessage = React.useCallback(
    (index: number) => {
      const current = stashedByTrackRef.current;
      const list = current[stashKey] ?? [];
      if (index < 0 || index >= list.length) return;
      const popped = list[index];
      const live = ui.promptInputRef.current.trim();
      let remaining = list.filter((_, i) => i !== index);
      // If the user clicks Pop while typing something else, swap the current text into the stash so nothing is lost.
      if (live && live !== popped && remaining[remaining.length - 1] !== live) {
        remaining = [...remaining, live].slice(-10);
      }
      const next =
        remaining.length > 0
          ? {...current, [stashKey]: remaining}
          : (() => {
              const copy = {...current};
              delete copy[stashKey];
              return copy;
            })();
      updateStashed(next);
      setComposerForced(popped);
      window.requestAnimationFrame(() => ui.promptTextareaRef.current?.focus());
      toast("Stashed message restored");
    },
    [setComposerForced, stashKey, ui.promptInputRef, ui.promptTextareaRef, updateStashed],
  );

  const discardStashedMessage = React.useCallback(
    (index: number) => {
      const current = stashedByTrackRef.current;
      const list = current[stashKey] ?? [];
      if (index < 0 || index >= list.length) return;
      const remaining = list.filter((_, i) => i !== index);
      const next =
        remaining.length > 0
          ? {...current, [stashKey]: remaining}
          : (() => {
              const copy = {...current};
              delete copy[stashKey];
              return copy;
            })();
      updateStashed(next);
    },
    [stashKey, updateStashed],
  );

  const stashOrPopCurrentMessage = React.useCallback(() => {
    const live = ui.promptInputRef.current.trim();
    const current = stashedByTrackRef.current;
    const list = current[stashKey] ?? [];
    if (live) {
      if (list[list.length - 1] !== live) {
        updateStashed({...current, [stashKey]: [...list, live].slice(-10)});
      }
      setComposerForced("");
      toast("Message stashed · Ctrl+S to pop");
      return;
    }
    if (list.length > 0) {
      popStashedMessage(list.length - 1);
    }
  }, [popStashedMessage, setComposerForced, stashKey, ui.promptInputRef, updateStashed]);

  const contextPct = contextUsagePct(derived.trackUsage);

  const composerNotice: React.ComponentProps<typeof PromptBar>["composerNotice"] = React.useMemo(() => {
    const shortLabel = ACP_AGENTS[ui.agentId]?.shortLabel ?? ui.agentId;
    if (derived.setupIssue) {
      return {
        blocksSend: derived.setupIssue !== "could not connect",
        tone: "danger",
        label: `${shortLabel} ${derived.setupIssue}`,
        actionLabel: "Choose a model",
        onAction: () => ui.setModelPickerOpen(true),
      };
    }
    if (derived.turns.length > 0 && contextPct >= 85) {
      return {
        tone: contextPct >= 95 ? "danger" : "warn",
        label:
          contextPct >= 95
            ? `Context window full (${contextPct}%)`
            : `Context window ${contextPct}% full`,
        actionLabel: "Hand off track",
        onAction: () => ui.setHandoffOpen(true),
      };
    }
    return null;
  }, [
    contextPct,
    derived.setupIssue,
    derived.turns.length,
    ui,
  ]);

  useKeyboardShortcuts({
    openTrackFilter: () => {
      ui.setSidebarCollapsed(false);
      setFilterOpen(true);
    },
    keybinds: workspace.keybinds,
    sessions: orderedSessions.filter(track => !ws.activeProject || track.projectId === ws.activeProject.id),
    activeSessionId: rs.activeSessionId,
    isStreaming: derived.isStreaming,
    cmdOpen: ui.cmdOpen,
    settingsOpen: ui.settingsOpen,
    usageOpen: ui.usageOpen,
    inspectorOpen: ui.inspectorOpen,
    setupOpen: ui.setupOpen,
    onboardingOpen: ui.onboarding === "welcome" || ui.onboarding === "exercise",
    graphOpen: ui.graphOpen,
    packsOpen: ui.packsOpen,
    scarCardOpen: ui.scarCardOpen,
    auditOpen: ui.auditOpen,
    microDrillOpen: ui.microDrillOpen,
    flightSimOpen: ui.flightSimOpen,
    handoffOpen: ui.handoffOpen,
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
    setMicroDrillOpen: ui.setMicroDrillOpen,
    setLearningMode: ui.setLearningMode,
    handleAgentChange: actions.handleAgentChange,
    handleSelectSession: actions.handleSelectSession,
    openNewDraft: actions.openNewDraft,
    onStashOrPopMessage: stashOrPopCurrentMessage,
    stopActiveTurn: actions.stopActiveTurn,
    runPrompt: actions.runPrompt,
    handlePromptInputChange: actions.handlePromptInputChange,
    promptTextareaRef: ui.promptTextareaRef,
  });

  const contexts = React.useMemo(() => rs.sessions.filter(t => activeTrack(t) &&
    (!ws.activeProject || t.projectId === ws.activeProject.id))
    .map(t => {
      const unloaded =
        !Object.prototype.hasOwnProperty.call(rs.turnsByTrack, t.id) &&
        (rs.turnCountsByTrack[t.id] ?? 0) > 0;
      return trackContext(t, rs.turnsByTrack[t.id] ?? [], rs.draftsByTrack[t.id], unloaded,
        unloaded ? rs.turnCountsByTrack[t.id] : undefined);
    })
    .sort((a,b) => b.at - a.at), [rs.sessions, rs.turnsByTrack, rs.turnCountsByTrack, rs.draftsByTrack, ws.activeProject]);
  const [arrival] = React.useState(Date.now);
  const [weeklyOpen, setWeeklyOpen] = React.useState(false);
  const openTrack = (track: typeof contexts[number]) => {
    const target = rs.sessions.find(s => s.id === track.trackId);
    if (target?.projectId && target.projectId !== ws.activeProject?.id && workspace.projects.some(p => p.id === target.projectId)) {
      workspace.handleSelectProject(target.projectId);
    }
    actions.handleSelectSession(track.trackId);
    if (track.mode) ui.setLearningMode(track.mode);
    if (target) ui.setAgentId(target.agentId);
    window.requestAnimationFrame(() => {
      if (track.turnId) feedScroll.scrollToTurn(track.turnId);
      ui.promptTextareaRef.current?.focus({preventScroll: true});
    });
  };
  const resume = useContinuation(ws.activeProject?.id ?? "all", rs.activeSessionId, contexts, openTrack, () => ui.setReaderOpen(true));

  // Decide once, after both stores have loaded. Deleting the last track or
  // finishing the tour shouldn't trigger another launch prompt.
  const [returning, setReturning] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    if (returning !== null || !ws.serverHydrated || !workspace.profileLoaded) return;
    const hasHistory = workspace.learnerProfile.onboardingCompleted || resume.hasMaterial ||
      workspace.projects.length > 0 || hasWorkspaceContent({ ...rs, composerDraft: ui.promptInputRef.current });
    setReturning(hasHistory);
    if (hasHistory || ui.onboarding || ui.graphOpen || ui.packsOpen || ui.microDrillOpen ||
        ui.settingsOpen || ui.cmdOpen || ui.modelPickerOpen || ui.readerOpen) return;
    ui.setOnboarding("welcome");
  }, [returning, ws.serverHydrated, workspace, resume.hasMaterial, rs, ui]);

  const closeMobileSidebar = () => {
    if (ui.narrow) ui.setSidebarCollapsed(true);
  };
  const openConnectionSettings = (section: "agents" | "providers") => {
    closeMobileSidebar();
    ui.setSettingsSection(section);
    ui.setSettingsOpen(true);
  };

  let recipient = ACP_AGENTS[ui.agentId]?.shortLabel ?? ui.agentId;
  if (isHttpAgentId(ui.agentId)) {
    const endpoint = workspace.httpProviders[ui.agentId]?.baseUrl || DEFAULT_HTTP_PROVIDERS[ui.agentId].baseUrl;
    try { recipient = new URL(endpoint).host; } catch { recipient = "an unconfigured provider"; }
  }
  if (derived.activeModel) recipient += " (" + derived.activeModel + ")";
  const modalContext = {
    returning,
    settingsSection: ui.settingsSection,
    openAnalyticsSettings: () => {
      ui.setSettingsSection("system");
      ui.setSettingsOpen(true);
    },
    onOpenLabs: () => {
      ui.setSettingsSection("labs");
      ui.setSettingsOpen(true);
    },
    weeklyOpen, setWeeklyOpen, activeTrackBusy: derived.isStreaming,
    weeklyGraph: derived.scoped, weeklyTracks: contexts, openTrack,
    recipient,
    triagePlan: derived.triagePlan,
    activeLiveLab: resume.activeLiveLab,
    setActiveLiveLab: resume.setActiveLiveLab,
    openLab: resume.openLab,
    drafts: rs.drafts,
    activeProjectId: workspace.activeProjectId,
    pendingPermissions: rs.pendingPermissions,
    activeEffort: derived.activeEffort,
    activeEfforts: derived.activeEfforts,
    learningMode: ui.learningMode,
    activeModel: derived.activeModel,
    activeModels: derived.activeModels,
    activeProject: workspace.activeProject,
    projects: workspace.projects,
    activeSessionId: rs.activeSessionId,
    agentId: ui.agentId,
    agentSessions: agentState.agentSessions,
    agentStatuses: agentState.agentStatuses,
    statusLoaded: agentState.statusLoaded,
    statusError: agentState.statusError,
    allWireEvents: derived.allWireEvents,
    cmdOpen: ui.cmdOpen,
    copyCommand: actions.copyCommand,
    effectiveCwd: workspace.effectiveCwd,
    exportActiveTrackMarkdown: actions.exportActiveTrackMarkdown,
    graphOpen: ui.graphOpen,
    graphScope: ui.graphScope,
    graphConceptId: ui.graphConceptId,
    packsOpen: ui.packsOpen,
    scarCardOpen: ui.scarCardOpen,
    readerOpen: ui.readerOpen,
    auditOpen: ui.auditOpen,
    microDrillOpen: ui.microDrillOpen,
    flightSimOpen: ui.flightSimOpen,
    handleAgentChange: actions.handleAgentChange,
    handleForkAndRevert: actions.handleForkAndRevert,
    handleHandoffConfirm: actions.handleHandoffConfirm,
    handleHttpProviderChange: workspace.handleHttpProviderChange,
    handleKeybindsChange: workspace.handleKeybindsChange,
    modelPickerOpen: ui.modelPickerOpen,
    handleLearnerProfileChange: workspace.handleLearnerProfileChange,
    handleRecheck: actions.handleRecheck,
    handleRevertOnly: actions.handleRevertOnly,
    handleSelectSession: actions.handleSelectSession,
    handleUpdateKnowledgeGraph: workspace.handleUpdateKnowledgeGraph,
    handoffOpen: ui.handoffOpen,
    httpProviders: workspace.httpProviders,
    inspectorOpen: ui.inspectorOpen,
    keybinds: workspace.keybinds,
    knowledgeGraph: workspace.knowledgeGraph,
    learnerProfile: workspace.learnerProfile,
    notesOpen: ui.notesOpen,
    onDeleteSession: actions.onDeleteSession,
    onRestoreSession: actions.onRestoreSession,
    onSnoozeSession: actions.onSnoozeSession,
    onboarding: ui.onboarding,
    sidebarCollapsed: ui.sidebarCollapsed,
    onUseTourExample: !rs.activeSessionId && !ui.promptInput && ws.serverHydrated
      ? (prompt: string) => prepareStarter({ prompt, mode: ui.learningMode })
      : undefined,
    focusPrompt: () => window.requestAnimationFrame(() => ui.promptTextareaRef.current?.focus()),
    openConnectionSettings,
    openNewDraft: actions.openNewDraft,
    probeErrors: agentState.probeErrors,
    probeHttpProvider: agentState.probeHttpProvider,
    rechecking: agentState.rechecking,
    revertTarget: ui.revertTarget,
    revertingCheckpoint: ui.revertingCheckpoint,
    runPrompt: actions.runPrompt,
    scrollToTurn: feedScroll.scrollToTurn,
    selectedEfforts: rs.selectedEfforts,
    selectedModels: rs.selectedModels,
    sessions: rs.sessions,
    setCmdOpen: ui.setCmdOpen,
    setGraphOpen: ui.setGraphOpen,
    setGraphScope: ui.setGraphScope,
    setGraphConceptId: ui.setGraphConceptId,
    setPacksOpen: ui.setPacksOpen,
    setScarCardOpen: ui.setScarCardOpen,
    setReaderOpen: ui.setReaderOpen,
    setAuditOpen: ui.setAuditOpen,
    setMicroDrillOpen: ui.setMicroDrillOpen,
    setFlightSimOpen: ui.setFlightSimOpen,
    setHandoffOpen: ui.setHandoffOpen,
    setInspectorOpen: ui.setInspectorOpen,
    setLearningMode: ui.setLearningMode,
    setNotesOpen: ui.setNotesOpen,
    setOnboarding: ui.setOnboarding,
    setRevertTarget: ui.setRevertTarget,
    setSelectedEfforts: rs.setSelectedEfforts,
    setSelectedModels: rs.setSelectedModels,
    setSettingsOpen: (open: boolean) => {
      if (!open) ui.setSettingsSection("learner");
      ui.setSettingsOpen(open);
    },
    setSetupOpen: ui.setSetupOpen,
    setShowCalibration: rs.setShowCalibration,
    setSnoozedOpen: ui.setSnoozedOpen,
    setUsageOpen: ui.setUsageOpen,
    settingsOpen: ui.settingsOpen,
    setupOpen: ui.setupOpen,
    snoozedOpen: ui.snoozedOpen,
    turns: derived.turns,
    turnsByTrack: rs.turnsByTrack,
    usageOpen: ui.usageOpen,
  };

  function prepareStarter({ prompt, mode }: Pick<StudyStarter, "prompt" | "mode">) {
    if (!ws.serverHydrated) return;
    // Switch drafts first. Writing through the current track's change handler
    // would replace the very draft we just put aside.
    actions.openNewDraft();
    ui.setLearningMode(mode);
    const text = prompt.replace(/^\/\w+\s+/, "");
    ui.promptInputRef.current = text;
    ui.setPromptInput(text);
    setPromptValueVersion(v => v + 1);
    window.requestAnimationFrame(() => ui.promptTextareaRef.current?.focus());
  }

  const shellContext = {
    saveRoadmap: (turnId:string, roadmapOverride:import("@/lib/roadmap").Roadmap) => {
      if(!rs.activeSessionId) return;
      runtime.updateTrackTurns(rs.activeSessionId, turns=>turns.map(t=>t.id===turnId?{...t,roadmapOverride}:t));
    },
    knowledgeGraph: workspace.knowledgeGraph,
    setWeeklyOpen,
    recipient,
    continuation: ws.serverHydrated && !ui.readerOpen ? resume.continuation : null,
    showReturn: !derived.isStreaming && (resume.hasMaterial || Date.parse(derived.turns.at(-1)?.createdAt ?? "") < arrival),
    readerStart: resume.readerStart,
    lastReading: resume.lastReading,
    rememberReader: resume.rememberReader,
    clearReaderStart: () => resume.setReaderStart(undefined),
    turnsByTrack: rs.turnsByTrack,
    activeTrackLoading: Boolean(rs.activeSessionId && rs.loadingTrackIds[rs.activeSessionId]),
    activeSessionId: rs.activeSessionId,
    activeModel: derived.activeModel,
    projects: workspace.projects,
    activeProject: workspace.activeProject,
    handleAddProject: workspace.handleAddProject,
    activeStatus: derived.activeStatus,
    agentId: ui.agentId,
    agentSessions: agentState.agentSessions,
    copyCommand: actions.copyCommand,
    forkFromTurn: actions.forkFromTurn,
    handleAgentChange: actions.handleAgentChange,
    handleFollowUp: actions.handleFollowUp,
    handleRecheck: actions.handleRecheck,
    handleResolvePermission: actions.handleResolvePermission,
    handleRevertCheckpointClick: actions.handleRevertCheckpointClick,
    isStreaming: derived.isStreaming,
    learnerProfile: workspace.learnerProfile,
    learningMode: ui.learningMode,
    setLearningMode: ui.setLearningMode,
    needsAuth: derived.needsAuth,
    setupRequired: Boolean(derived.setupIssue),
    prepareStarter,
    pendingPermissions: rs.pendingPermissions,
    probingAgent: agentState.probingAgent,
    rechecking: agentState.rechecking,
    runPrompt: actions.runPrompt,
    runtime,
    sessionMode: ui.sessionMode,
    sessions: rs.sessions,
    setHandoffOpen: ui.setHandoffOpen,
    setModelPickerOpen: ui.setModelPickerOpen,
    setUsageOpen: ui.setUsageOpen,
    setNotesOpen: ui.setNotesOpen,
    setGraphOpen: ui.setGraphOpen,
    setGraphScope: ui.setGraphScope,
    setGraphConceptId: ui.setGraphConceptId,
    setPacksOpen: ui.setPacksOpen,
    setScarCardOpen: ui.setScarCardOpen,
    readerOpen: ui.readerOpen,
    setReaderOpen: ui.setReaderOpen,
    setAuditOpen: ui.setAuditOpen,
    setMicroDrillOpen: ui.setMicroDrillOpen,
    setFlightSimOpen: ui.setFlightSimOpen,
    setOnboarding: ui.setOnboarding,
    setSidebarCollapsed: ui.setSidebarCollapsed,
    setSnoozedOpen: ui.setSnoozedOpen,
    sidebarCollapsed: ui.sidebarCollapsed,
    starterItems: derived.starterItems,
    dueReviewConcepts: derived.dueReviewConcepts,
    triagePlan: derived.triagePlan,
    trackUsage: derived.trackUsage,
    statusLoaded: agentState.statusLoaded,
    turns: derived.turns,
    turnsVirtualizer: feedScroll.turnsVirtualizer,
  };

  const agentIdsByTrack = React.useMemo(() => {
    const map: Record<string, AcpAgentId[]> = {};
    for (const track of orderedSessions) {
      const turns = rs.turnsByTrack[track.id] ?? [];
      const ids: AcpAgentId[] = [];
      for (const turn of turns) {
        if (turn.agentId) ids.push(turn.agentId);
      }
      if (track.agentId && ids[ids.length - 1] !== track.agentId) {
        ids.push(track.agentId);
      }
      map[track.id] = ids.length > 0 ? ids : [track.agentId];
    }
    return map;
  }, [orderedSessions, rs.turnsByTrack]);

  const sidebarProps: React.ComponentProps<typeof SidebarNav> = {
    focusTopics: workspace.learnerProfile.focusTopics,
    onChooseTopic: topic => {
      closeMobileSidebar();
      prepareStarter({ prompt: topic, mode: workspace.learnerProfile.defaultMode });
    },
    sessions: orderedSessions,
    agentIdsByTrack,
    trackContexts: contexts,
    keybinds: workspace.keybinds,
    filterOpen,
    setFilterOpen,
    onTogglePin: (id) => rs.setSessions(prev => prev.map(track =>
      track.id === id ? { ...track, pinned: !track.pinned } : track)),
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
    onPrefetchSession: (id) => {
      void runtime.ensureTrackLoaded(id);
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
      ui.setSettingsSection("learner");
      ui.setSettingsOpen(true);
    },
    onOpenKnowledgeGraph: () => {
      closeMobileSidebar();
      ui.setGraphConceptId(null);
      ui.setGraphScope("all");
      ui.setGraphOpen(true);
    },
    knowledgeNodeCount: derived.scoped.nodes.length,
    collapsed: ui.sidebarCollapsed,
    onCollapsedChange: ui.setSidebarCollapsed,
  };

  const promptBarProps: React.ComponentProps<typeof PromptBar> = {
    resetKey: rs.activeSessionId || ui.activeDraftId || "new",
    onAddProject: workspace.handleAddProject,
    compactNewThread: derived.turns.length === 0,
    workspaceLoading: !ws.serverHydrated,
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
    speeds: derived.activeSpeeds,
    speed: derived.activeSpeed,
    onSpeedChange: (s) => rs.setSelectedSpeeds((prev) => ({...prev, [ui.agentId]: s})),
    value: ui.promptInput,
    valueVersion: promptValueVersion,
    onValueChange: actions.handlePromptInputChange,
    valueRef: ui.promptInputRef,
    textareaRef: ui.promptTextareaRef,
    modelPickerOpen: ui.modelPickerOpen,
    onModelPickerOpenChange: ui.setModelPickerOpen,
    agentStatuses: agentState.statusLoaded && !agentState.statusError ? agentState.agentStatuses : [],
    agentSessions: agentState.agentSessions,
    selectedModels: rs.selectedModels,
    selectedEfforts: rs.selectedEfforts,
    probeErrors: agentState.probeErrors,
    probingAgent: agentState.probingAgent,
    onProbeAgent: agentState.probeAgent,
    onRecheck: actions.handleRecheck,
    onCopyCommand: actions.copyCommand,
    onOpenSettings: (browsedId) => openConnectionSettings(isHttpAgentId(browsedId) ? "providers" : "agents"),
    onSelectModelForAgent: (targetAgent, nextModel) =>
      rs.setSelectedModels((prev) => ({...prev, [targetAgent]: nextModel})),
    onSelectEffortForAgent: (targetAgent, nextEffort) =>
      rs.setSelectedEfforts((prev) => ({...prev, [targetAgent]: nextEffort})),
    onSubmit: (p, attachments) => actions.runPrompt(p, undefined, attachments),
    onStop: actions.stopActiveTurn,
    composerNotice,
    stashedMessages,
    onPopStashedMessage: popStashedMessage,
    onDiscardStashedMessage: discardStashedMessage,
  };

  return {
    loadError: ws.loadError,
    saveErrors: ws.saveErrors,
    runtime,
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
