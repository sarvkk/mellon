"use client";

import * as React from "react";
import {normalizeAcpAgentId, type HarnessTurn, type AcpAgentId} from "@/lib/acp/protocol";
import type {UnsavedDraft} from "@/components/beautiful-ui/SidebarNav";
import type {RuntimeSession} from "@/lib/client-runtime/types";

const STORAGE_KEY = "mellon:v1";
const LEGACY_STORAGE_KEY = "learnharness-acp:v1";
const DRAFTS_STORAGE_KEY = "mellon-drafts:v1";
const DRAFT_SESSION_ID = "";

interface PersistedState {
  sessions: RuntimeSession[];
  activeSessionId: string;
  drafts?: UnsavedDraft[];
  draftsByTrack?: Record<string, string>;
  composerDraft?: string;
  turnsByTrack: Record<string, HarnessTurn[]>;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  showCalibration: boolean;
}

interface UseHydrationParams {
  setSessions: (value: RuntimeSession[] | ((prev: RuntimeSession[]) => RuntimeSession[])) => void;
  setDrafts: (value: UnsavedDraft[] | ((prev: UnsavedDraft[]) => UnsavedDraft[])) => void;
  setDraftsByTrack: (value: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)) => void;
  setActiveSessionId: (value: string) => void;
  setTurnsByTrack: (value: Record<string, HarnessTurn[]> | ((prev: Record<string, HarnessTurn[]>) => Record<string, HarnessTurn[]>)) => void;
  setSelectedModels: (value: Partial<Record<AcpAgentId, string>> | ((prev: Partial<Record<AcpAgentId, string>>) => Partial<Record<AcpAgentId, string>>)) => void;
  setSelectedEfforts: (value: Partial<Record<AcpAgentId, string>> | ((prev: Partial<Record<AcpAgentId, string>>) => Partial<Record<AcpAgentId, string>>)) => void;
  setShowCalibration: (value: boolean | ((prev: boolean) => boolean)) => void;
  setPromptInput: (value: string) => void;
  promptInputRef: React.MutableRefObject<string>;
}

export function useHydration(params: UseHydrationParams) {
  const {
    setSessions,
    setDrafts,
    setDraftsByTrack,
    setActiveSessionId,
    setTurnsByTrack,
    setSelectedModels,
    setSelectedEfforts,
    setShowCalibration,
    setPromptInput,
    promptInputRef,
  } = params;

  const [hydrated, setHydrated] = React.useState(false);

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw || window.localStorage.getItem(DRAFTS_STORAGE_KEY)) {
        const saved = JSON.parse(raw ?? "{}") as Partial<PersistedState>;
        const cleanedTurns: Record<string, HarnessTurn[]> = {};
        if (saved.turnsByTrack && typeof saved.turnsByTrack === "object") {
          for (const [trackId, list] of Object.entries(saved.turnsByTrack)) {
            if (!Array.isArray(list)) continue;
            cleanedTurns[trackId] = list.map((t) => ({
              ...t,
              agentId: normalizeAcpAgentId(t?.agentId),
              isStreaming: false,
            }));
          }
          setTurnsByTrack(cleanedTurns);
        }
        const restoredSessions = Array.isArray(saved.sessions)
          ? saved.sessions
              .filter((s) => {
                const hasTurns = (cleanedTurns[s.id]?.length ?? 0) > 0;
                const isPlaceholder =
                  s.title === "New track" || (s.id === "track-1" && s.title === "Getting Started");
                return hasTurns || !isPlaceholder;
              })
              .map((s) => ({...s, agentId: normalizeAcpAgentId(s.agentId)}))
          : [];
        setSessions(restoredSessions);
        const restoredDraftsByTrack: Record<string, string> = {};
        let restoredDraftList: UnsavedDraft[] = [];
        let restoredComposerDraft = "";

        if (saved.draftsByTrack && typeof saved.draftsByTrack === "object") {
          for (const [trackId, text] of Object.entries(saved.draftsByTrack)) {
            if (typeof text === "string" && text.length > 0 && restoredSessions.some((s) => s.id === trackId)) {
              restoredDraftsByTrack[trackId] = text;
            }
          }
        }
        if (Array.isArray(saved.drafts)) {
          restoredDraftList = saved.drafts
            .filter((d) => d && typeof d.text === "string" && d.text.trim())
            .map((d) => ({...d, agentId: normalizeAcpAgentId(d.agentId)}));
        }
        if (typeof saved.composerDraft === "string") {
          restoredComposerDraft = saved.composerDraft;
        }

        // Prefer dedicated lightweight drafts store if present
        try {
          const rawDrafts = window.localStorage.getItem(DRAFTS_STORAGE_KEY);
          if (rawDrafts) {
            const parsedDrafts = JSON.parse(rawDrafts) as {
              drafts?: UnsavedDraft[];
              draftsByTrack?: Record<string, string>;
              composerDraft?: string;
            };
            if (Array.isArray(parsedDrafts.drafts)) {
              restoredDraftList = parsedDrafts.drafts
                .filter((d) => d && typeof d.text === "string" && d.text.trim())
                .map((d) => ({...d, agentId: normalizeAcpAgentId(d.agentId)}));
            }
            if (parsedDrafts.draftsByTrack && typeof parsedDrafts.draftsByTrack === "object") {
              for (const key of Object.keys(restoredDraftsByTrack)) {
                delete restoredDraftsByTrack[key];
              }
              for (const [trackId, text] of Object.entries(parsedDrafts.draftsByTrack)) {
                if (typeof text === "string" && text.length > 0 && restoredSessions.some((s) => s.id === trackId)) {
                  restoredDraftsByTrack[trackId] = text;
                }
              }
            }
            if (typeof parsedDrafts.composerDraft === "string") {
              restoredComposerDraft = parsedDrafts.composerDraft;
            }
          }
        } catch {
          // ignore corrupted drafts store
        }

        setDraftsByTrack(restoredDraftsByTrack);
        setDrafts(restoredDraftList);

        const restoredActiveId =
          typeof saved.activeSessionId === "string" && restoredSessions.some((s) => s.id === saved.activeSessionId)
            ? saved.activeSessionId
            : DRAFT_SESSION_ID;
        setActiveSessionId(restoredActiveId);
        const initialPrompt = restoredActiveId ? (restoredDraftsByTrack[restoredActiveId] ?? "") : restoredComposerDraft;
        setPromptInput(initialPrompt);
        promptInputRef.current = initialPrompt;
        if (saved.selectedModels && typeof saved.selectedModels === "object") {
          setSelectedModels(saved.selectedModels);
        }
        if (saved.selectedEfforts && typeof saved.selectedEfforts === "object") {
          setSelectedEfforts(saved.selectedEfforts);
        }
        if (typeof saved.showCalibration === "boolean") setShowCalibration(saved.showCalibration);
      }
    } catch {
      // corrupted storage; fall back to defaults
    }
    setHydrated(true);
  }, []);


  return {hydrated};
}
