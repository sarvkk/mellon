"use client";

import * as React from "react";
import type {ClientRuntime} from "@/lib/client-runtime/runtime";
import type {UnsavedDraft} from "@/components/beautiful-ui/SidebarNav";

/**
 * Extracted from page.tsx: drafts persistence and beforeunload flush
 */
export function useDraftsSync(params: {
  runtime: ClientRuntime;
  hydrated: boolean;
  activeSessionId: string;
  activeDraftId: string | null;
  drafts: UnsavedDraft[];
  draftsByTrack: Record<string, string>;
  promptInputRef: React.MutableRefObject<string>;
  promptInput: string;
}) {
  const {runtime, hydrated, activeSessionId, activeDraftId, drafts, draftsByTrack, promptInputRef, promptInput} = params;

  const saveDraftsNow = React.useCallback(
    (overrideText?: string) => {
      if (!hydrated) return;
      const liveText = overrideText ?? promptInputRef.current;
      const nextDraftsByTrack = {...draftsByTrack};
      if (activeSessionId) {
        if (liveText.length > 0) nextDraftsByTrack[activeSessionId] = liveText;
        else delete nextDraftsByTrack[activeSessionId];
      }
      const nextDrafts =
        activeDraftId && !activeSessionId
          ? liveText.trim().length > 0
            ? drafts.map((d) => (d.id === activeDraftId ? {...d, text: liveText} : d))
            : drafts.filter((d) => d.id !== activeDraftId)
          : drafts;
      runtime.saveDraftsNow({
        drafts: nextDrafts,
        draftsByTrack: nextDraftsByTrack,
        composerDraft: !activeSessionId && !activeDraftId ? liveText : "",
      });
    },
    [hydrated, activeSessionId, activeDraftId, drafts, draftsByTrack, runtime, promptInputRef],
  );

  React.useEffect(() => {
    saveDraftsNow(promptInput);
  }, [saveDraftsNow, promptInput]);

  React.useEffect(() => {
    const onBeforeUnload = () => {
      saveDraftsNow();
      runtime.flushDraftsBeacon();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveDraftsNow, runtime]);

  return {saveDraftsNow};
}
