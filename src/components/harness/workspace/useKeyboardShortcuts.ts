"use client";

import * as React from "react";
import {toast} from "sonner";
import {ACP_AGENT_IDS, type AcpAgentId, type LearningMode} from "@/lib/acp/protocol";
import {LEARNING_MODES_ORDER, getEffectiveCombo, matchesCombo, type KeybindConfig} from "@/lib/keybinds";
import {THEME_CHANGE_EVENT} from "@/lib/theme-presets";
import type {RuntimeSession} from "@/lib/client-runtime/types";

interface UseKeyboardShortcutsParams {
  keybinds: KeybindConfig;
  openTrackFilter: () => void;
  sessions: RuntimeSession[];
  activeSessionId: string;
  isStreaming: boolean;
  cmdOpen: boolean;
  settingsOpen: boolean;
  usageOpen: boolean;
  inspectorOpen: boolean;
  setupOpen: boolean;
  onboardingOpen: boolean;
  graphOpen: boolean;
  packsOpen: boolean;
  scarCardOpen: boolean;
  auditOpen: boolean;
  microDrillOpen: boolean;
  flightSimOpen: boolean;
  handoffOpen: boolean;
  modelPickerOpen: boolean;
  snoozedOpen: boolean;
  notesOpen: boolean;
  setCmdOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
  setSidebarCollapsed: (value: boolean | ((prev: boolean) => boolean)) => void;
  setSettingsOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
  setUsageOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
  setInspectorOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
  setModelPickerOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
  setSetupOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
  setMicroDrillOpen?: (value: boolean | ((prev: boolean) => boolean)) => void;
  setLearningMode: (value: LearningMode | ((prev: LearningMode) => LearningMode)) => void;
  handleAgentChange: (id: AcpAgentId) => void;
  handleSelectSession: (id: string) => void;
  openNewDraft: () => void;
  onStashOrPopMessage?: () => void;
  stopActiveTurn: () => void;
  runPrompt: (promptText: string, overrideMode?: LearningMode) => Promise<void>;
  handlePromptInputChange: (next: string) => void;
  promptTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

/**
 * Extracted from page.tsx: global keyboard shortcut handler
 */
export function useKeyboardShortcuts(params: UseKeyboardShortcutsParams) {
  const {
    keybinds,
    sessions,
    activeSessionId,
    isStreaming,
    cmdOpen,
    settingsOpen,
    usageOpen,
    inspectorOpen,
    setupOpen,
    onboardingOpen,
    graphOpen,
    packsOpen,
    scarCardOpen,
    auditOpen,
    microDrillOpen,
    flightSimOpen,
    handoffOpen,
    modelPickerOpen,
    snoozedOpen,
    notesOpen,
    setCmdOpen,
    setSidebarCollapsed,
    setSettingsOpen,
    setUsageOpen,
    setInspectorOpen,
    setModelPickerOpen,
    setSetupOpen,
    setMicroDrillOpen,
    setLearningMode,
    handleAgentChange,
    handleSelectSession,
    openNewDraft,
    onStashOrPopMessage,
    stopActiveTurn,
    runPrompt,
    handlePromptInputChange,
    promptTextareaRef,
  } = params;

  const keydownHandlerRef = React.useRef<(e: KeyboardEvent) => void>(() => {});

  keydownHandlerRef.current = (e: KeyboardEvent) => {
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    };

    const toggleQuickTheme = () => {
      const root = document.documentElement;
      const nextDark = !root.classList.contains("dark");
      const nextMode = nextDark ? "dark" : "light";
      root.classList.toggle("dark", nextDark);
      root.style.colorScheme = nextMode;
      try {
        window.localStorage.setItem("mellon-theme", nextMode);
      } catch {
        // ignore
      }
      window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, {detail: nextMode}));
      toast(nextDark ? "Switched to dark theme." : "Switched to light theme.");
    };

    const editable = isEditable(e.target);
    const anyOverlayOpen =
      cmdOpen ||
      settingsOpen ||
      usageOpen ||
      inspectorOpen ||
      setupOpen ||
      onboardingOpen ||
      graphOpen ||
      packsOpen ||
      scarCardOpen ||
      auditOpen ||
      microDrillOpen ||
      flightSimOpen ||
      handoffOpen ||
      modelPickerOpen ||
      snoozedOpen ||
      notesOpen ||
      Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'));

    // 1. Built-in shortcuts (user-configurable)
    if (matchesCombo(e, getEffectiveCombo(keybinds, "commandPalette"))) {
      e.preventDefault();
      setCmdOpen((o) => !o);
      return;
    }
    if (anyOverlayOpen) return;
    if (matchesCombo(e, getEffectiveCombo(keybinds, "filterTracks"))) {
      e.preventDefault();
      params.openTrackFilter();
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "toggleSidebar"))) {
      e.preventDefault();
      setSidebarCollapsed((c) => !c);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "newTrack")) || ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "o")) {
      e.preventDefault();
      openNewDraft();
      window.setTimeout(() => promptTextareaRef.current?.focus(), 0);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "openSettings"))) {
      e.preventDefault();
      setSettingsOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "openUsage"))) {
      e.preventDefault();
      setUsageOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "toggleInspector"))) {
      e.preventDefault();
      setInspectorOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "modelPicker"))) {
      e.preventDefault();
      setModelPickerOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "stashMessage"))) {
      if (anyOverlayOpen) return;
      e.preventDefault();
      if (e.repeat) return;
      onStashOrPopMessage?.();
      return;
    }
    if (matchesCombo(e, "Mod+Shift+M") && setMicroDrillOpen) {
      e.preventDefault();
      setMicroDrillOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "openSetup"))) {
      e.preventDefault();
      setSetupOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "cycleLearningMode"))) {
      e.preventDefault();
      setLearningMode((current) => {
        const next = LEARNING_MODES_ORDER[(LEARNING_MODES_ORDER.indexOf(current) + 1) % LEARNING_MODES_ORDER.length];
        toast(`Mode: /${next}`);
        return next;
      });
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "toggleTheme"))) {
      e.preventDefault();
      toggleQuickTheme();
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "focusPrompt")) || (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === "/" && !editable)) {
      e.preventDefault();
      promptTextareaRef.current?.focus();
      return;
    }
    if (
      !editable &&
      (matchesCombo(e, getEffectiveCombo(keybinds, "prevTrack")) || matchesCombo(e, getEffectiveCombo(keybinds, "nextTrack")))
    ) {
      const visibleTracks = sessions.filter((s) => !s.archived && !s.settled && !s.snoozedUntil);
      if (visibleTracks.length === 0) return;
      e.preventDefault();
      const isNext = matchesCombo(e, getEffectiveCombo(keybinds, "nextTrack"));
      const idx = visibleTracks.findIndex((s) => s.id === activeSessionId);
      const delta = isNext ? 1 : -1;
      const nextIdx =
        idx < 0 ? (delta > 0 ? 0 : visibleTracks.length - 1) : (idx + delta + visibleTracks.length) % visibleTracks.length;
      handleSelectSession(visibleTracks[nextIdx].id);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "stopGeneration")) && isStreaming && !editable) {
      e.preventDefault();
      stopActiveTurn();
      return;
    }

    // 2. User-defined custom shortcuts
    for (const custom of keybinds.custom) {
      if (!matchesCombo(e, custom.combo)) continue;
      const hasMod = custom.combo.includes("Mod+") || custom.combo.includes("Alt+");
      if (!hasMod && editable) continue;
      e.preventDefault();
      if (custom.kind === "prompt") {
        void runPrompt(custom.payload);
      } else if (custom.kind === "prefill") {
        handlePromptInputChange(custom.payload);
        window.setTimeout(() => promptTextareaRef.current?.focus(), 0);
      } else if (custom.kind === "mode") {
        const mode = custom.payload as LearningMode;
        if (LEARNING_MODES_ORDER.includes(mode)) {
          setLearningMode(mode);
          toast(`Mode: /${mode}`);
        }
      } else if (custom.kind === "runtime") {
        const targetAgent = custom.payload as AcpAgentId;
        if (ACP_AGENT_IDS.includes(targetAgent)) {
          handleAgentChange(targetAgent);
        }
      }
      return;
    }
  };

  React.useEffect(() => {
    const listener = (e: KeyboardEvent) => keydownHandlerRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}
