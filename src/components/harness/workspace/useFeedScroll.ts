"use client";

import * as React from "react";
import {useVirtualizer} from "@tanstack/react-virtual";
import type {HarnessTurn} from "@/lib/acp/protocol";

/**
 * Extracted from page.tsx: feed scroll, virtualizer, and auto-scroll management
 */
export function useFeedScroll(params: {
  turns: HarnessTurn[];
  feedScrollRef: React.RefObject<HTMLDivElement | null>;
  activeSessionId: string;
}) {
  const {turns, feedScrollRef, activeSessionId} = params;
  const [isNearBottom, setIsNearBottom] = React.useState(true);
  const isNearBottomRef = React.useRef(true);
  const programmaticScrollRef = React.useRef(false);
  const turnsRef = React.useRef(turns);
  turnsRef.current = turns;

  const turnsVirtualizer = useVirtualizer({
    count: turns.length,
    getScrollElement: () => feedScrollRef.current,
    estimateSize: () => 420,
    overscan: 4,
    getItemKey: (index) => turns[index]?.id ?? index,
  });

  const scrollToTurn = React.useCallback(
    (turnId: string) => {
      const index = turnsRef.current.findIndex((turn) => turn.id === turnId);
      if (index < 0) return;
      turnsVirtualizer.scrollToIndex(index, {align: "start"});
    },
    [turnsVirtualizer],
  );

  const pinRafRef = React.useRef<number | null>(null);
  const pinToBottom = React.useCallback(() => {
    if (pinRafRef.current !== null) return;
    const run = () => {
      pinRafRef.current = null;
      const el = feedScrollRef.current;
      if (!el) return;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 1) return;
      programmaticScrollRef.current = true;
      el.scrollTop = el.scrollHeight;
    };
    if (typeof requestAnimationFrame === "function") {
      pinRafRef.current = requestAnimationFrame(run);
    } else {
      run();
    }
  }, [feedScrollRef]);

  React.useEffect(() => {
    return () => {
      if (pinRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(pinRafRef.current);
        pinRafRef.current = null;
      }
    };
  }, []);

  const handleFeedScroll = React.useCallback(() => {
    const el = feedScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 96;
    if (programmaticScrollRef.current) {
      programmaticScrollRef.current = false;
      if (isNearBottomRef.current) {
        // Content can remeasure between our scrollTop write and this scroll
        // event. Stay pinned instead of treating that growth as a user scroll.
        if (!nearBottom) pinToBottom();
        return;
      }
    }
    isNearBottomRef.current = nearBottom;
    setIsNearBottom(nearBottom);
  }, [feedScrollRef, pinToBottom]);

  const scrollToBottom = React.useCallback(
    (behavior: ScrollBehavior = "smooth") => {
      const el = feedScrollRef.current;
      if (!el) return;
      el.scrollTo({top: el.scrollHeight, behavior});
      if (turnsRef.current.length > 0) {
        turnsVirtualizer.scrollToIndex(turnsRef.current.length - 1, {align: "end"});
      }
      isNearBottomRef.current = true;
      setIsNearBottom(true);
    },
    [turnsVirtualizer, feedScrollRef],
  );

  const lastTurnTextLength = turns.length > 0 ? turns[turns.length - 1].answerMarkdown.length : 0;
  const hasTurns = turns.length > 0;

  // Reset auto-follow state before pinning effects run for the new track.
  React.useEffect(() => {
    isNearBottomRef.current = true;
    programmaticScrollRef.current = false;
    setIsNearBottom(true);
  }, [activeSessionId]);

  React.useEffect(() => {
    if (!hasTurns || !isNearBottomRef.current) return;
    pinToBottom();
  }, [activeSessionId, hasTurns, turns.length, lastTurnTextLength, pinToBottom]);

  React.useEffect(() => {
    if (!hasTurns) return;
    const el = feedScrollRef.current;
    if (!el) return;
    const content = el.firstElementChild;
    if (!content || typeof ResizeObserver === "undefined") return;
    // Virtualizer item measurements and streaming markdown change scrollHeight
    // asynchronously. Keep the feed pinned while the user is at the bottom so
    // trailing lines never sit hidden behind the floating prompt dock.
    const observer = new ResizeObserver(() => {
      if (isNearBottomRef.current) pinToBottom();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [hasTurns, feedScrollRef, pinToBottom]);

  return {
    isNearBottom,
    turnsVirtualizer,
    scrollToTurn,
    handleFeedScroll,
    scrollToBottom,
  };
}
