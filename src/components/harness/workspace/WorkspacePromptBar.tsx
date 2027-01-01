"use client";

import * as React from "react";
import { ArrowDown } from "lucide-react";
import { PromptBar } from "@/components/beautiful-ui/PromptBar";

export interface WorkspacePromptBarProps {
  children?: React.ReactNode;
  bar: React.ComponentProps<typeof PromptBar>;
  showJump: boolean;
  onJumpToLatest: () => void;
  dockRef?: React.Ref<HTMLDivElement>;
}

export const WorkspacePromptBar = React.memo(function WorkspacePromptBar({
  bar, children,
  showJump,
  onJumpToLatest,
  dockRef,
}: WorkspacePromptBarProps) {
  return (
    <div
      ref={dockRef}
      data-prompt-dock=""
      className="relative z-10 shrink-0 bg-canvas px-3 pb-3 pt-1.5 sm:px-8 sm:pb-4"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-full left-0 right-3 h-8 bg-gradient-to-t from-canvas via-canvas/75 to-transparent"
      />
      {showJump && (
        <div className="pointer-events-none absolute inset-x-0 bottom-full z-10 mb-2 flex justify-center">
          <button
            type="button"
            onClick={onJumpToLatest}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-line bg-panel/95 px-3 py-1 text-[11.5px] font-medium text-ink shadow-md backdrop-blur-sm transition-colors hover:border-line-strong hover:bg-panel-2"
          >
            <ArrowDown className="h-3 w-3 text-brand" aria-hidden />
            <span>Jump to latest</span>
          </button>
        </div>
      )}
      <div
        className="mx-auto w-full"
        style={{ maxWidth: "var(--chat-width, 900px)" }}
      >
        {children}
        <PromptBar {...bar} />
      </div>
    </div>
  );
});
