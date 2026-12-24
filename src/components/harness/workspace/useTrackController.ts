"use client";

import * as React from "react";
import {toast} from "sonner";
import type {AcpAgentId, HarnessTurn} from "@/lib/acp/protocol";
import type {ProjectSummary} from "@/lib/projects";
import type {RuntimeDraft, RuntimeSession} from "@/lib/client-runtime/types";

export interface TrackControllerContext {
  promptInputRef: React.MutableRefObject<string>;
  activeDraftId: string | null;
  setDrafts: (value: RuntimeDraft[] | ((prev: RuntimeDraft[]) => RuntimeDraft[])) => void;
  setActiveDraftId: (value: string | null) => void;
  agentId: AcpAgentId;
  setPromptInput: (value: string) => void;
  setDraftsByTrack: (
    value: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>),
  ) => void;
  activeSessionId: string;
  setActiveSessionId: (value: string) => void;
  draftsByTrack: Record<string, string>;
  drafts: RuntimeDraft[];
  sessions: RuntimeSession[];
  setSessions: (
    value: RuntimeSession[] | ((prev: RuntimeSession[]) => RuntimeSession[]),
  ) => void;
  projects: ProjectSummary[];
  turns: HarnessTurn[];
  turnsByTrack: Record<string, HarnessTurn[]>;
  setTurnsByTrack: (
    value:
      | Record<string, HarnessTurn[]>
      | ((prev: Record<string, HarnessTurn[]>) => Record<string, HarnessTurn[]>),
  ) => void;
  activeProject: ProjectSummary | null;
}

const DRAFT_SESSION_ID = "";

/**
 * Track/draft controller extracted from page.tsx: selection, drafts, fork,
 * archive/settle/snooze/restore/delete, and next-track fallback logic.
 */
export function useTrackController(ctx: TrackControllerContext) {
  const {
    promptInputRef,
    activeDraftId,
    setDrafts,
    setActiveDraftId,
    agentId,
    setPromptInput,
    setDraftsByTrack,
    activeSessionId,
    setActiveSessionId,
    draftsByTrack,
    drafts,
    sessions,
    setSessions,
    projects,
    turns,
    turnsByTrack,
    setTurnsByTrack,
    activeProject,
  } = ctx;

  const stashCurrentInputAsDraft = () => {
    const liveInput = promptInputRef.current;
    const trimmed = liveInput.trim();
    if (!trimmed) {
      if (activeDraftId) {
        setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
        setActiveDraftId(null);
      }
      return;
    }
    if (activeDraftId) {
      setDrafts((prev) =>
        prev.map((d) =>
          d.id === activeDraftId
            ? { ...d, text: liveInput, agentId, updatedAt: "Just now" }
            : d,
        ),
      );
    } else {
      const draftId = `draft-${Date.now()}`;
      setDrafts((prev) => [
        { id: draftId, text: liveInput, agentId, updatedAt: "Just now" },
        ...prev,
      ]);
    }
    promptInputRef.current = "";
    setPromptInput("");
    setActiveDraftId(null);
  };

  const flushTrackDraft = (trackId: string) => {
    if (!trackId) return;
    const liveInput = promptInputRef.current;
    setDraftsByTrack((prev) => {
      if (liveInput.length === 0) {
        if (!(trackId in prev)) return prev;
        const copy = { ...prev };
        delete copy[trackId];
        return copy;
      }
      if (prev[trackId] === liveInput) return prev;
      return { ...prev, [trackId]: liveInput };
    });
  };

  const openNewDraft = () => {
    // If inside an existing track, keep its per-thread draft saved in draftsByTrack and open a fresh composer.
    if (activeSessionId) {
      flushTrackDraft(activeSessionId);
      setActiveSessionId(DRAFT_SESSION_ID);
      setActiveDraftId(null);
      promptInputRef.current = "";
      setPromptInput("");
      return;
    }

    const hasInput = promptInputRef.current.trim().length > 0;
    if (hasInput) {
      stashCurrentInputAsDraft();
      setActiveSessionId(DRAFT_SESSION_ID);
      return;
    }

    if (activeDraftId) {
      setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
      setActiveDraftId(null);
    }
  };

  const handleSelectSession = (id: string) => {
    if (id === activeSessionId) return;
    if (activeSessionId) {
      flushTrackDraft(activeSessionId);
    } else if (promptInputRef.current.trim().length > 0) {
      stashCurrentInputAsDraft();
    } else {
      if (activeDraftId && !promptInputRef.current.trim()) {
        setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
      }
      setActiveDraftId(null);
    }
    setActiveSessionId(id);
    const nextText = draftsByTrack[id] ?? "";
    promptInputRef.current = nextText;
    setPromptInput(nextText);
  };

  const handleSelectDraft = (id: string) => {
    const target = drafts.find((d) => d.id === id);
    if (!target) return;
    if (activeDraftId === id && !activeSessionId) return;
    if (activeSessionId) {
      flushTrackDraft(activeSessionId);
    } else if (promptInputRef.current.trim().length > 0 && activeDraftId !== id) {
      stashCurrentInputAsDraft();
    }
    setActiveSessionId(DRAFT_SESSION_ID);
    setActiveDraftId(target.id);
    promptInputRef.current = target.text;
    setPromptInput(target.text);
  };

  const handleDeleteDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    if (activeDraftId === id) {
      setActiveDraftId(null);
      promptInputRef.current = "";
      setPromptInput("");
    }
  };

  const handlePromptInputChange = React.useCallback(
    (next: string) => {
      promptInputRef.current = next;
      setPromptInput(next);
      if (activeSessionId) {
        setDraftsByTrack((prev) => {
          if (next.length === 0) {
            if (!(activeSessionId in prev)) return prev;
            const copy = { ...prev };
            delete copy[activeSessionId];
            return copy;
          }
          if (prev[activeSessionId] === next) return prev;
          return { ...prev, [activeSessionId]: next };
        });
        return;
      }
      if (activeDraftId) {
        if (next.trim().length === 0) {
          setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
          setActiveDraftId(null);
        } else {
          setDrafts((prev) =>
            prev.map((d) =>
              d.id === activeDraftId ? { ...d, text: next, updatedAt: "Just now" } : d,
            ),
          );
        }
      }
    },
    [activeSessionId, activeDraftId],
  );

  const selectNextActiveSession = (excludingId: string) => {
    const nextSession = sessions.find(
      (s) => s.id !== excludingId && !s.archived && !s.settled && !s.snoozedUntil,
    );
    if (nextSession) {
      setActiveSessionId(nextSession.id);
      setPromptInput(draftsByTrack[nextSession.id] ?? "");
      return;
    }

    setActiveSessionId(DRAFT_SESSION_ID);
    setPromptInput("");
  };

  const onArchiveSession = (id: string) => {
    if (!sessions.some((s) => s.id === id)) return;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, archived: true, settled: false, snoozedUntil: undefined }
          : s,
      ),
    );
    if (activeSessionId === id) selectNextActiveSession(id);
    toast("Track archived.");
  };

  const onSettleSession = (id: string) => {
    if (!sessions.some((s) => s.id === id)) return;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, settled: true, archived: false, snoozedUntil: undefined }
          : s,
      ),
    );
    if (activeSessionId === id) selectNextActiveSession(id);
    toast("Track settled.");
  };

  const onRestoreSession = (id: string) => {
    if (!sessions.some((s) => s.id === id)) return;
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, archived: false, settled: false, snoozedUntil: undefined } : s)),
    );
    setActiveSessionId(id);
    setPromptInput(draftsByTrack[id] ?? "");
    toast("Track restored.");
  };

  const onRenameSession = (id: string, title: string) => {
    setSessions((prev) =>
      prev.map((session) =>
        session.id === id ? { ...session, title, updatedAt: "Just now" } : session,
      ),
    );
    toast.success("Track renamed.");
  };

  const onMoveSessionToProject = (id: string, projectId: string | undefined) => {
    setSessions((prev) =>
      prev.map((session) =>
        session.id === id ? { ...session, projectId, updatedAt: "Just now" } : session,
      ),
    );
    const projName = projectId ? projects.find((p) => p.id === projectId)?.name : undefined;
    toast.success(projName ? `Moved track to ${projName}.` : "Removed track from project.");
  };

  const onSnoozeSession = (id: string, until: string) => {
    setSessions((prev) =>
      prev.map((session) =>
        session.id === id
          ? { ...session, snoozedUntil: until, archived: false, settled: false }
          : session,
      ),
    );
    if (activeSessionId === id) selectNextActiveSession(id);
    const wakeLabel = new Date(until).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    toast(`Track snoozed until ${wakeLabel}.`);
  };

  const onDeleteSession = (id: string) => {
    const deletedSession = sessions.find((s) => s.id === id);
    const deletedIndex = sessions.findIndex((s) => s.id === id);
    const deletedTurns = turnsByTrack[id];
    const deletedDraft = draftsByTrack[id];
    const wasActive = activeSessionId === id;

    setSessions((prev) => prev.filter((s) => s.id !== id));
    setTurnsByTrack((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setDraftsByTrack((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (wasActive) selectNextActiveSession(id);
    toast(deletedSession ? `Deleted "${deletedSession.title}".` : "Track deleted.", {
      duration: 6000,
      action: deletedSession
        ? {
            label: "Undo",
            onClick: () => {
              setSessions((prev) => {
                if (prev.some((s) => s.id === deletedSession.id)) return prev;
                const copy = prev.slice();
                copy.splice(Math.min(Math.max(0, deletedIndex), copy.length), 0, deletedSession);
                return copy;
              });
              if (deletedTurns) {
                setTurnsByTrack((prev) => ({ ...prev, [id]: deletedTurns }));
              }
              if (deletedDraft !== undefined) {
                setDraftsByTrack((prev) => ({ ...prev, [id]: deletedDraft }));
              }
              if (wasActive) setActiveSessionId(id);
            },
          }
        : undefined,
    });
  };

  const forkFromTurn = React.useCallback(
    (turnIndex: number) => {
      if (!activeSessionId) return;
      const sourceSession = sessions.find((s) => s.id === activeSessionId);
      const slicedTurns = turns.slice(0, turnIndex + 1).map((t) => ({
        ...t,
        isStreaming: false,
      }));
      if (slicedTurns.length === 0) return;
      const forkId = `track-${Date.now()}`;
      const baseTitle = sourceSession?.title || "Track";
      const forkTitle = baseTitle.endsWith("(fork)") ? baseTitle : `${baseTitle} (fork)`;
      setSessions((prev) => [
        {
          id: forkId,
          title: forkTitle,
          agentId,
          updatedAt: "Just now",
          projectId: sourceSession?.projectId ?? activeProject?.id,
        },
        ...prev,
      ]);
      setTurnsByTrack((prev) => ({ ...prev, [forkId]: slicedTurns }));
      setActiveSessionId(forkId);
      toast.success(`Forked into "${forkTitle}".`);
    },
    [activeSessionId, sessions, turns, agentId, activeProject],
  );

  const forkCurrentTrack = React.useCallback(
    (suffix = "(fork)") => {
      if (!activeSessionId) return null;
      const sourceSession = sessions.find((s) => s.id === activeSessionId);
      const forkTurns = (turnsByTrack[activeSessionId] ?? []).map((t) => ({
        ...t,
        isStreaming: false,
      }));
      const forkId = `track-${Date.now()}`;
      const baseTitle = sourceSession?.title || "Track";
      const forkTitle = baseTitle.endsWith(suffix) ? baseTitle : `${baseTitle} ${suffix}`;
      setSessions((prev) => [
        {
          id: forkId,
          title: forkTitle,
          agentId: sourceSession?.agentId ?? agentId,
          updatedAt: "Just now",
          projectId: sourceSession?.projectId ?? activeProject?.id,
        },
        ...prev,
      ]);
      setTurnsByTrack((prev) => ({ ...prev, [forkId]: forkTurns }));
      setActiveSessionId(forkId);
      toast.success(`Forked into "${forkTitle}".`);
      return forkId;
    },
    [activeSessionId, sessions, turnsByTrack, agentId, activeProject],
  );

  return {
    stashCurrentInputAsDraft,
    flushTrackDraft,
    openNewDraft,
    handleSelectSession,
    handleSelectDraft,
    handleDeleteDraft,
    handlePromptInputChange,
    selectNextActiveSession,
    onArchiveSession,
    onSettleSession,
    onRestoreSession,
    onRenameSession,
    onMoveSessionToProject,
    onSnoozeSession,
    onDeleteSession,
    forkFromTurn,
    forkCurrentTrack,
  };
}
