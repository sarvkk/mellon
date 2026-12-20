"use client";

import { FileText, Code2, BookOpen, StickyNote } from "lucide-react";
import type { ContextChunk } from "@/lib/acp/protocol";

const ICONS = {
  DOC: FileText,
  CODE: Code2,
  PAPER: BookOpen,
  NOTE: StickyNote,
};

export function ContextCards({ chunks }: { chunks: ContextChunk[] }) {
  if (!chunks.length) return null;

  return (
    <section>
      <div className="mb-1.5 flex items-baseline justify-between text-[11px] text-dim">
        <span className="font-medium">Context</span>
        <span className="font-mono">{chunks.length} chunks</span>
      </div>
      <div className="divide-y divide-line overflow-hidden rounded-md border border-line bg-panel">
        {chunks.map((chunk) => {
          const Icon = ICONS[chunk.sourceType];
          return (
            <div key={chunk.id} className="flex items-start gap-3 px-3 py-2.5">
              <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[12px] font-medium text-ink">{chunk.title}</span>
                  <span className="shrink-0 font-mono text-[10px] text-dim">
                    {chunk.sourceName} · {chunk.chars}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-dim">
                  {chunk.excerpt}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
