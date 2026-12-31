"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {PromptBar} from "@/components/beautiful-ui/PromptBar";
import {TurnMinimap} from "@/components/harness/TurnMinimap";
import {Continuation} from "./Continuation";
import {TrackRoadmap} from "./TrackRoadmap";
import {EmptyStudyState} from "./EmptyStudyState";
import {WorkspacePromptBar} from "./WorkspacePromptBar";
import type {WorkspaceShellContext} from "./workspace-types";

const TurnList = dynamic(() => import("./TurnList").then((m) => m.TurnList), {
  ssr: false,
});

let feedChunksPreloaded = false;
function preloadStudyFeedChunks() {
  if (feedChunksPreloaded) return;
  feedChunksPreloaded = true;
  void import("./TurnList");
  void import("@/components/beautiful-ui/MarkdownRenderer");
  void import("@/components/beautiful-ui/MathMarkdownBlock");
}

export function WorkspaceFeed({
  ctx,
  feedScrollRef,
  isNearBottom,
  scrollToBottom,
  scrollToTurn,
  handleFeedScroll,
  promptBar,
}: {
  ctx: WorkspaceShellContext;
  feedScrollRef: React.RefObject<HTMLDivElement | null>;
  isNearBottom: boolean;
  scrollToBottom: (behavior?: ScrollBehavior) => void;
  scrollToTurn: (turnId: string) => void;
  handleFeedScroll: () => void;
  promptBar: React.ComponentProps<typeof WorkspacePromptBar>["bar"];
}) {
  const turns = ctx.turns;
  const promptDockRef = React.useRef<HTMLDivElement | null>(null);
  const [promptDockHeight, setPromptDockHeight] = React.useState(0);

  // Warm the study-turn renderer chunks during post-paint idle time (e.g. while
  // ACP status/models handshake runs or the learner types their first prompt)
  // so submitting a turn doesn't hit a sequential dynamic-import waterfall.
  React.useEffect(() => {
    if (feedChunksPreloaded) return;
    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    }).requestIdleCallback;
    const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    if (typeof ric === "function") {
      const id = ric(preloadStudyFeedChunks, { timeout: 250 });
      return () => {
        if (typeof cic === "function") cic(id);
      };
    }
    const timer = window.setTimeout(preloadStudyFeedChunks, 50);
    return () => window.clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    const el = promptDockRef.current;
    if (!el) return;
    const update = () => setPromptDockHeight(Math.ceil(el.getBoundingClientRect().height));
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [turns.length === 0]);

  if (!turns.length) {
    if (ctx.activeTrackLoading) {
      return (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-8 sm:px-8" aria-busy="true" aria-live="polite">
          <div className="mx-auto w-full space-y-6" style={{ maxWidth: "var(--chat-width, 900px)" }}>
            <div className="space-y-2.5">
              <div className="h-3 w-24 animate-pulse rounded bg-panel-2 motion-reduce:animate-none" />
              <div className="h-4 w-2/3 animate-pulse rounded bg-panel-2 motion-reduce:animate-none" />
            </div>
            <div className="space-y-2.5">
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-panel-2 motion-reduce:animate-none" />
              <div className="h-3.5 w-full animate-pulse rounded bg-panel-2 motion-reduce:animate-none" />
              <div className="h-3.5 w-5/6 animate-pulse rounded bg-panel-2 motion-reduce:animate-none" />
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-8">
        <EmptyStudyState ctx={ctx}><PromptBar {...promptBar} /></EmptyStudyState>
      </div>
    );
  }

  return (
    <div className="relative min-h-0 flex-1">
      <TurnMinimap turns={turns} scrollRootRef={feedScrollRef} onJumpToTurn={scrollToTurn} />
      <div ref={feedScrollRef} onScroll={handleFeedScroll} role="region" aria-label="Conversation" tabIndex={0} className="h-full overflow-y-auto">
        <div
          className="w-full px-4 pt-5 sm:px-8 sm:pt-8"
          style={{
            paddingBottom: Math.max(160, promptDockHeight + 16),
          }}
        >
          <div className="mx-auto w-full" style={{ maxWidth: "var(--chat-width, 900px)" }}>
            <TurnList ctx={ctx} />
          </div>
        </div>
      </div>
      <WorkspacePromptBar
        bar={promptBar}
        dockRef={promptDockRef}
        showJump={!isNearBottom && turns.length > 0}
        onJumpToLatest={() => scrollToBottom("smooth")}
      >
        <TrackRoadmap key={ctx.activeSessionId} turns={turns} onSave={ctx.saveRoadmap} />
        {ctx.showReturn && <Continuation ctx={ctx} />}
      </WorkspacePromptBar>
    </div>
  );
}
