"use client";

import * as React from "react";
import { effortConfigFor, modelConfigFor, ACP_AGENT_IDS, type AcpAgentId, type AcpBinaryStatus, type AcpSessionInfo} from "@/lib/acp/protocol";
import {type HttpProviderConfig, type HttpProviderId} from "@/lib/llm/providers";
import {eventToCombo, type BuiltinShortcutAction, type CustomShortcutKind, type KeybindConfig} from "@/lib/keybinds";
import type {ReleaseInfo} from "@/lib/changelog";
import {type LearnerProfile} from "@/lib/learner-profile";
import {useThemeManagement} from "./useThemeManagement";
import {NAV_ITEMS, probeErrorNeedsAuth} from "./settings-constants";
import {THEME_PRESETS} from "@/lib/theme-presets";
import type {SettingsPanelContext, SettingsSection, UpdateStatus} from "./settings-types";

export interface SettingsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentStatuses: AcpBinaryStatus[];
  probeErrors: Partial<Record<AcpAgentId, string>>;
  handleRecheck: () => void;
  copyCommand: (cmd: string) => void;
  agentSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  onSelectedModelsChange: (models: Partial<Record<AcpAgentId, string>>) => void;
  onSelectedEffortsChange: (efforts: Partial<Record<AcpAgentId, string>>) => void;
  httpProviders: Record<HttpProviderId, HttpProviderConfig>;
  onHttpProviderChange: (id: HttpProviderId, next: HttpProviderConfig) => void;
  onProbeHttpProvider: (id: HttpProviderId) => Promise<void>;
  keybinds: KeybindConfig;
  onKeybindsChange: (next: KeybindConfig) => void;
  learnerProfile?: LearnerProfile;
  onLearnerProfileChange?: (next: LearnerProfile) => void;
  onReplayWalkthrough?: () => void;
  onOpenUsage: () => void;
  onOpenInspector: () => void;
  initialSection?: SettingsSection;
}

export function useSettingsSheetController({
  open,
  onOpenChange,
  agentStatuses,
  probeErrors,
  handleRecheck,
  copyCommand,
  agentSessions,
  selectedModels,
  selectedEfforts,
  onSelectedModelsChange,
  onSelectedEffortsChange,
  httpProviders,
  onHttpProviderChange,
  onProbeHttpProvider,
  keybinds,
  onKeybindsChange,
  learnerProfile,
  onLearnerProfileChange,
  onReplayWalkthrough,
  onOpenUsage,
  onOpenInspector,
  initialSection = "learner",
}: SettingsSheetProps) {
  const [section, setSection] = React.useState<SettingsSection>(initialSection);

  const themeState = useThemeManagement();

  const [copiedCmd, setCopiedCmd] = React.useState<string | null>(null);
  const [rechecking, setRechecking] = React.useState(false);
  const [testingProvider, setTestingProvider] = React.useState<HttpProviderId | null>(null);
  const [showApiKey, setShowApiKey] = React.useState(false);
  const [releaseInfo, setReleaseInfo] = React.useState<ReleaseInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = React.useState(false);
  const [updateStatus, setUpdateStatus] = React.useState<UpdateStatus | null>(null);

  const checkForUpdates = React.useCallback(() => {
    setCheckingUpdate(true);
    fetch("/api/release?check=1")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: (ReleaseInfo & { update?: typeof updateStatus }) | null) => {
        if (data) {
          setReleaseInfo(data);
          if (data.update) setUpdateStatus(data.update);
        }
      })
      .catch(() => {
        setUpdateStatus({checked: false, hasUpdate: false, error: "Update check failed"});
      })
      .finally(() => setCheckingUpdate(false));
  }, []);

  const [recordingTarget, setRecordingTarget] = React.useState<
    { type: "builtin"; id: BuiltinShortcutAction } | { type: "custom-new" } | null
  >(null);
  const [newShortcutLabel, setNewShortcutLabel] = React.useState("");
  const [newShortcutCombo, setNewShortcutCombo] = React.useState("");
  const [newShortcutKind, setNewShortcutKind] = React.useState<CustomShortcutKind>("prompt");
  const [newShortcutPayload, setNewShortcutPayload] = React.useState("/feynman ");

  React.useEffect(() => {
    if (!open || releaseInfo) return;
    let cancelled = false;
    fetch("/api/release")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ReleaseInfo | null) => {
        if (!cancelled && data) setReleaseInfo(data);
      })
      .catch(() => {
        // release info is decorative; ignore failures
      });
    return () => {
      cancelled = true;
    };
  }, [open, releaseInfo]);

  React.useEffect(() => {
    if (!recordingTarget) return;
    const onCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingTarget(null);
        return;
      }
      if (e.key === "Backspace" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (recordingTarget.type === "builtin") {
          onKeybindsChange({
            ...keybinds,
            overrides: {...keybinds.overrides, [recordingTarget.id]: ""},
          });
        } else {
          setNewShortcutCombo("");
        }
        setRecordingTarget(null);
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return;
      if (recordingTarget.type === "builtin") {
        onKeybindsChange({
          ...keybinds,
          overrides: {...keybinds.overrides, [recordingTarget.id]: combo},
        });
      } else {
        setNewShortcutCombo(combo);
      }
      setRecordingTarget(null);
    };
    window.addEventListener("keydown", onCapture, {capture: true});
    return () => window.removeEventListener("keydown", onCapture, {capture: true});
  }, [recordingTarget, keybinds, onKeybindsChange]);

  const handleCopy = (cmd: string) => {
    copyCommand(cmd);
    setCopiedCmd(cmd);
    window.setTimeout(() => {
      setCopiedCmd((curr) => (curr === cmd ? null : curr));
    }, 1500);
  };

  const triggerRecheck = () => {
    setRechecking(true);
    handleRecheck();
    window.setTimeout(() => setRechecking(false), 650);
  };

  const liveModelsFor = (id: AcpAgentId) => modelConfigFor(agentSessions[id])?.options ?? [];
  const liveEffortsFor = (id: AcpAgentId) => effortConfigFor(agentSessions[id])?.options ?? [];

  const handleModelChange = (id: AcpAgentId, value: string) => {
    onSelectedModelsChange({...selectedModels, [id]: value});
  };

  const handleEffortChange = (id: AcpAgentId, value: string) => {
    onSelectedEffortsChange({...selectedEfforts, [id]: value});
  };

  const readyCount = ACP_AGENT_IDS.filter((id) => {
    const status = agentStatuses.find((a) => a.id === id);
    const error = probeErrors[id];
    const needsAuth = probeErrorNeedsAuth(error);
    return Boolean(status?.installed) && !needsAuth;
  }).length;

  const activeNav = NAV_ITEMS.find((item) => item.id === section) ?? NAV_ITEMS[0];

  const panelContext: SettingsPanelContext = {
    handleRecheck,
    keybinds,
    onKeybindsChange,
    agentStatuses,
    checkForUpdates,
    checkingUpdate,
    copiedCmd,
    handleCopy,
    httpProviders,
    learnerProfile,
    onHttpProviderChange,
    onLearnerProfileChange,
    onOpenChange,
    onOpenInspector,
    onOpenUsage,
    onProbeHttpProvider,
    onReplayWalkthrough,
    probeErrors,
    recordingTarget,
    releaseInfo,
    selectedEfforts,
    selectedModels,
    setRecordingTarget,
    setSection,
    setShowApiKey,
    setTestingProvider,
    showApiKey,
    testingProvider,
    updateStatus,
    liveModelsFor,
    currentModelFor: (id: AcpAgentId) => modelConfigFor(agentSessions[id])?.currentValue,
    liveEffortsFor,
    handleModelChange,
    handleEffortChange,
    newShortcutCombo,
    newShortcutKind,
    newShortcutLabel,
    newShortcutPayload,
    setNewShortcutCombo,
    setNewShortcutKind,
    setNewShortcutLabel,
    setNewShortcutPayload,
    ...themeState,
    openThemeCreator: () => themeState.openThemeCreator(themeState.themePreset, THEME_PRESETS),
  };

  return {
    section,
    setSection,
    themeState,
    rechecking,
    triggerRecheck,
    readyCount,
    activeNav,
    panelContext,
  };
}
