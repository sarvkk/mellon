"use client";

import * as React from "react";
import { ArrowDown } from "lucide-react";
import { PromptBar } from "@/components/beautiful-ui/PromptBar";

export interface WorkspacePromptBarProps {
  bar: React.ComponentProps<typeof PromptBar>;
  showJump: boolean;
  onJumpToLatest: () => void;
  dockRef?: React.Ref<HTMLDivElement>;
}

/**
 * Extracted from page.tsx: floating prompt dock with the jump-to-latest pill.
 */
export const WorkspacePromptBar = React.memo(function WorkspacePromptBar({
  bar,
  showJump,
  onJumpToLatest,
  dockRef,
}: WorkspacePromptBarProps) {
  return (
    <div
      ref={dockRef}
      data-prompt-dock=""
      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-canvas via-canvas/95 to-transparent px-3 pb-3 pt-6 sm:px-8 sm:pb-4"
    >
      {showJump && (
        <div className="pointer-events-auto mb-2 flex justify-center">
          <button
            type="button"
            onClick={onJumpToLatest}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel/95 px-3 py-1 text-[11.5px] font-medium text-ink shadow-md backdrop-blur-sm transition-colors hover:border-line-strong hover:bg-panel-2"
          >
            <ArrowDown className="h-3 w-3 text-brand" aria-hidden />
            <span>Jump to latest</span>
          </button>
        </div>
      )}
      <div
        className="pointer-events-auto mx-auto w-full"
        style={{ maxWidth: "var(--chat-width, 900px)" }}
      >
        <PromptBar {...bar} />
      </div>
    </div>
  );
});
