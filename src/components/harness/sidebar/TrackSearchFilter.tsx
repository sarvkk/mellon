"use client";

import * as React from "react";
import { Search, X } from "lucide-react";

export function TrackSearchFilter({
  value, onChange, resultCount, onClose, onStep, onPick,
}: {
  value: string;
  onChange: (value: string) => void;
  resultCount: number;
  onClose: () => void;
  onStep: (step: number) => void;
  onPick: () => void;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  return (
    <div className="mb-1 flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-line bg-canvas px-2 focus-within:border-brand">
      <Search aria-hidden className="size-3.5 shrink-0 text-dim" />
      <input
        ref={input}
        autoFocus
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
          if (!["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Escape") onClose();
          else if (event.key === "Enter") onPick();
          else onStep(event.key === "ArrowDown" ? 1 : -1);
        }}
        placeholder="Filter tracks…"
        aria-label="Filter tracks"
        aria-description="Match title, agent, project or draft. Use arrows to select, Enter to open and Escape to close."
        className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none! placeholder:text-dim"
      />
      <span role="status" className="text-[11px] tabular-nums text-dim">
        {resultCount}<span className="sr-only"> matching tracks</span>
      </span>
      <button type="button" className="rounded p-0.5 text-dim hover:bg-panel-2 hover:text-ink"
        aria-label={value ? "Clear track filter" : "Close track filter"}
        onClick={() => {
          if (!value) return onClose();
          onChange("");
          input.current?.focus();
        }}>
        <X className="size-3.5" />
      </button>
    </div>
  );
}
