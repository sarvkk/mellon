"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import type { HarnessTurn } from "@/lib/acp/protocol";

export function TurnMinimap({
  turns,
  scrollRootRef,
}: {
  turns: HarnessTurn[];
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [activeId, setActiveId] = React.useState<string | null>(
    turns[turns.length - 1]?.id ?? null,
  );
  const [hoveredTurn, setHoveredTurn] = React.useState<{
    id: string;
    index: number;
    prompt: string;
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

    const elements = turnIdsKey
      .split("|")
      .map((id) => document.getElementById(`turn-${id}`))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          const id = visible[0].target.id.replace(/^turn-/, "");
          setActiveId(id);
        }
      },
      {
        root,
        rootMargin: "-12% 0px -65% 0px",
        threshold: [0, 0.1, 0.5],
      },
    );

    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [turnIdsKey, scrollRootRef]);

  if (turns.length < 2) return null;

  const scrollToTurn = (id: string) => {
    const el = document.getElementById(`turn-${id}`);
    if (!el) return;
    setActiveId(id);
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <nav
      ref={railRef}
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
                    ? "w-4 bg-ink"
                    : isHovered
                      ? "w-3.5 bg-brand"
                      : "w-2.5 bg-dim/35 group-hover:w-3.5 group-hover:bg-dim/80",
                )}
              />
            </button>
          );
        })}
      </div>

      {hoveredTurn && (
        <div
          className="pointer-events-none absolute left-7 z-20 w-[230px] -translate-y-1/2 rounded-md border border-line bg-panel px-2.5 py-2 shadow-lg"
          style={{ top: hoveredTurn.top }}
        >
          <p className="font-mono text-[10px] text-dim">
            Prompt {hoveredTurn.index + 1} of {turns.length}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-ink">
            {hoveredTurn.prompt}
          </p>
        </div>
      )}
    </nav>
  );
}
