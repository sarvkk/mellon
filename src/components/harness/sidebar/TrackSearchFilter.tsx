"use client";

import * as React from "react";
import { Search, X } from "lucide-react";

/** Sidebar track search/filter input (keyboard-friendly, quiet chrome). */
export function TrackSearchFilter({
  value,
  onChange,
  resultCount,
  totalCount,
}: {
  value: string;
  onChange: (value: string) => void;
  resultCount: number;
  totalCount: number;
}) {
  return (
    <div className="relative flex items-center">
      <Search className="pointer-events-none absolute left-2.5 h-3 w-3 text-dim" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Filter tracks…"
        aria-label="Filter tracks"
        className="h-7 w-full rounded-md border border-line bg-canvas pr-14 pl-7 text-[11.5px] text-ink outline-none placeholder:text-dim focus:border-line-strong"
      />
      {value.trim() ? (
        <div className="absolute right-1.5 flex items-center gap-1">
          <span className="font-mono text-[9.5px] tabular-nums text-dim">
            {resultCount}/{totalCount}
          </span>
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear track filter"
            className="rounded p-0.5 text-dim hover:bg-panel-2 hover:text-ink"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
