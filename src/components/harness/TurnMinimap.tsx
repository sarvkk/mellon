"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import type { HarnessTurn } from "@/lib/acp/protocol";

function areMinimapPropsEqual(
  prev: {
    turns: HarnessTurn[];
    scrollRootRef: React.RefObject<HTMLDivElement | null>;
    onJumpToTurn?: (turnId: string) => void;
  },
  next: {
    turns: HarnessTurn[];
    scrollRootRef: React.RefObject<HTMLDivElement | null>;
    onJumpToTurn?: (turnId: string) => void;
  },
): boolean {
  if (
    prev.scrollRootRef !== next.scrollRootRef ||
    prev.onJumpToTurn !== next.onJumpToTurn ||
    prev.turns.length !== next.turns.length
  ) {
    return false;
  }
  for (let i = 0; i < prev.turns.length; i += 1) {
    const a = prev.turns[i];
    const b = next.turns[i];
    if (a.id !== b.id || a.prompt !== b.prompt || a.learningMode !== b.learningMode) {
      return false;
    }
  }
  return true;
}

export const TurnMinimap = React.memo(function TurnMinimap({
  turns,
  scrollRootRef,
  onJumpToTurn,
}: {
  turns: HarnessTurn[];
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  /** Used by virtualized feeds where off-screen turns are not mounted in the DOM. */
  onJumpToTurn?: (turnId: string) => void;
}) {
  const [activeId, setActiveId] = React.useState<string | null>(
    turns[turns.length - 1]?.id ?? null,
  );
  const [hoveredTurn, setHoveredTurn] = React.useState<{
    id: string;
    index: number;
    prompt: string;
    mode: HarnessTurn["learningMode"];
    top: number;
  } | null>(null);
  const railRef = React.useRef<HTMLDivElement | null>(null);
  const turnIdsKey = turns.map((t) => t.id).join("|");

  React.useEffect(() => {
    if (!turnIdsKey) {
      setActiveId(null);
      return;
    }
    const root = scrollRootRef.current;
    if (!root) return;
    let frame: number | null = null;
    const updateActive = () => {
      frame = null;
      const articles = Array.from(
        root.querySelectorAll<HTMLElement>('[id^="turn-"]'),
      );
      if (articles.length === 0) return;
      const rootRect = root.getBoundingClientRect();
      const anchor = rootRect.top + Math.min(180, rootRect.height * 0.25);
      let best: { id: string; distance: number } | null = null;
      for (const el of articles) {
        const rect = el.getBoundingClientRect();
        const distance = Math.abs(rect.top - anchor);
        if (!best || distance < best.distance) {
          best = { id: el.id.replace(/^turn-/, ""), distance };
        }
      }
      if (best) setActiveId(best.id);
    };
    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(updateActive);
    };
    updateActive();
    root.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      root.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [turnIdsKey, scrollRootRef]);

  if (turns.length < 2) return null;

  const scrollToTurn = (id: string) => {
    setActiveId(id);
    if (onJumpToTurn) {
      onJumpToTurn(id);
      return;
    }
    const el = document.getElementById(`turn-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <nav
      ref={railRef}
      data-turn-minimap=""
      aria-label="Jump to prompt"
      className="pointer-events-none absolute top-0 bottom-0 left-2 z-10 hidden items-center sm:flex"
      onMouseLeave={() => setHoveredTurn(null)}
    >
      <div className="pointer-events-auto relative flex max-h-[65%] flex-col items-start gap-[5px] overflow-y-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {turns.map((turn, index) => {
          const isActive = activeId === turn.id;
          const isHovered = hoveredTurn?.id === turn.id;
          return (
            <button
              key={turn.id}
              type="button"
              onClick={() => scrollToTurn(turn.id)}
              onMouseEnter={(e) => {
                const railRect = railRef.current?.getBoundingClientRect();
                const btnRect = e.currentTarget.getBoundingClientRect();
                setHoveredTurn({
                  id: turn.id,
                  index,
                  prompt: turn.prompt,
                  mode: turn.learningMode,
                  top: railRect ? btnRect.top - railRect.top + btnRect.height / 2 : 0,
                });
              }}
              aria-label={`Jump to prompt ${index + 1}`}
              className="group flex h-2.5 items-center rounded-sm py-1 pr-2 outline-none focus-visible:ring-2 focus-visible:ring-line-strong"
            >
              <span
                className={cn(
                  "block h-[2px] rounded-full transition-all duration-150",
                  isActive
                    ? "w-4 bg-brand"
                    : isHovered
                      ? "w-3.5 bg-ink"
                      : "w-2.5 bg-dim/35 group-hover:w-3.5 group-hover:bg-dim/80",
                )}
              />
            </button>
          );
        })}
      </div>

      {hoveredTurn && (
        <div
          className="pointer-events-none absolute left-7 z-20 w-[236px] -translate-y-1/2 rounded-lg border border-line bg-panel px-2.5 py-2 shadow-lg"
          style={{ top: hoveredTurn.top }}
        >
          <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-dim">
            <span>
              Prompt {hoveredTurn.index + 1} of {turns.length}
            </span>
            <span
              style={{
                color: `var(--mode-${hoveredTurn.mode})`,
              }}
            >
              /{hoveredTurn.mode}
            </span>
          </div>
          <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-ink">
            {hoveredTurn.prompt}
          </p>
        </div>
      )}
    </nav>
  );
}, areMinimapPropsEqual);
