"use client";

import * as React from "react";
import type {AcpAgentId, AcpAttachment, AcpSessionMode, HarnessTurn, LearningMode} from "@/lib/acp/protocol";
import type {SettingsSection} from "@/components/harness/SettingsSheet";

export interface QueuedPrompt {
  prompt: string;
  attachments?: AcpAttachment[];
}

export type RevertTarget = {
  turn: HarnessTurn;
  checkpoint: NonNullable<HarnessTurn["checkpoint"]>;
};

/**
 * Extracted from page.tsx: workspace-level UI state (modals, prompt input,
 * queued/steer refs, and transient agent/session settings).
 */
export function useWorkspaceUiState() {
  const [agentId, setAgentId] = React.useState<AcpAgentId>("opencode");
  const [sessionMode, setSessionMode] = React.useState<AcpSessionMode>("default");
  const [learningMode, setLearningMode] = React.useState<LearningMode>("explain");

  const [activeDraftId, setActiveDraftId] = React.useState<string | null>(null);
  const [promptInput, setPromptInput] = React.useState("");
  const promptInputRef = React.useRef("");

  const [queuedFollowUps, setQueuedFollowUps] = React.useState<
    Record<string, QueuedPrompt | undefined>
  >({});
  const queuedFollowUpsRef = React.useRef(queuedFollowUps);
  queuedFollowUpsRef.current = queuedFollowUps;
  const pendingSteerRef = React.useRef<Record<string, QueuedPrompt | undefined>>({});

  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  const [usageOpen, setUsageOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [initialSettingsSection, setInitialSettingsSection] = React.useState<
    SettingsSection | undefined
  >(undefined);
  const [snoozedOpen, setSnoozedOpen] = React.useState(false);
  const [notesOpen, setNotesOpen] = React.useState(false);
  const [setupOpen, setSetupOpen] = React.useState(false);
  const [onboardingOpen, setOnboardingOpen] = React.useState(false);
  const [graphOpen, setGraphOpen] = React.useState(false);
  const [graphScope, setGraphScope] = React.useState<"track" | "all">("all");
  const [packsOpen, setPacksOpen] = React.useState(false);
  const [scarCardOpen, setScarCardOpen] = React.useState(false);
  const [readerOpen, setReaderOpen] = React.useState(false);
  const [auditOpen, setAuditOpen] = React.useState(false);
  const [microDrillOpen, setMicroDrillOpen] = React.useState(false);
  const [flightSimOpen, setFlightSimOpen] = React.useState(false);
  const [handoffOpen, setHandoffOpen] = React.useState(false);
  const [revertTarget, setRevertTarget] = React.useState<RevertTarget | null>(null);
  const [revertingCheckpoint, setRevertingCheckpoint] = React.useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [narrow, setNarrow] = React.useState(false);
  React.useEffect(() => {
    const viewport = window.matchMedia("(max-width: 767px)");
    const sync = () => {
      setNarrow(viewport.matches);
      setSidebarCollapsed(viewport.matches);
    };
    sync();
    viewport.addEventListener("change", sync);
    return () => viewport.removeEventListener("change", sync);
  }, []);
  React.useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncSystemTheme = () => {
      try {
        const mode = window.localStorage.getItem("mellon-theme");
        if (mode && mode !== "system") return;
      } catch {
        // ignore storage errors
      }
      const root = document.documentElement;
      root.classList.toggle("dark", media.matches);
      root.style.colorScheme = media.matches ? "dark" : "light";
    };
    media.addEventListener("change", syncSystemTheme);
    return () => media.removeEventListener("change", syncSystemTheme);
  }, []);
  const [modelPickerOpen, setModelPickerOpen] = React.useState(false);

  const promptTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const feedScrollRef = React.useRef<HTMLDivElement | null>(null);

  return {
    agentId,
    setAgentId,
    sessionMode,
    setSessionMode,
    learningMode,
    setLearningMode,
    activeDraftId,
    setActiveDraftId,
    promptInput,
    setPromptInput,
    promptInputRef,
    queuedFollowUps,
    setQueuedFollowUps,
    queuedFollowUpsRef,
    pendingSteerRef,
    cmdOpen,
    setCmdOpen,
    inspectorOpen,
    setInspectorOpen,
    usageOpen,
    setUsageOpen,
    settingsOpen,
    setSettingsOpen,
    initialSettingsSection,
    setInitialSettingsSection,
    snoozedOpen,
    setSnoozedOpen,
    notesOpen,
    setNotesOpen,
    setupOpen,
    setSetupOpen,
    onboardingOpen,
    setOnboardingOpen,
    graphOpen,
    setGraphOpen,
    graphScope,
    setGraphScope,
    packsOpen,
    setPacksOpen,
    scarCardOpen,
    setScarCardOpen,
    readerOpen,
    setReaderOpen,
    auditOpen,
    setAuditOpen,
    microDrillOpen,
    setMicroDrillOpen,
    flightSimOpen,
    setFlightSimOpen,
    handoffOpen,
    setHandoffOpen,
    revertTarget,
    setRevertTarget,
    revertingCheckpoint,
    setRevertingCheckpoint,
    narrow,
    sidebarCollapsed,
    setSidebarCollapsed,
    modelPickerOpen,
    setModelPickerOpen,
    promptTextareaRef,
    feedScrollRef,
  };
}

export type WorkspaceUiState = ReturnType<typeof useWorkspaceUiState>;
