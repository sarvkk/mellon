"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Check, Copy, CornerDownRight, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import type { SourceLink } from "@/lib/acp/protocol";
import { stripConceptsBlock } from "@/lib/knowledge-graph";
import { stripAgentControlTags } from "@/lib/markdown-preprocess";

const MarkdownBody = dynamic(() => import("./MarkdownRenderer"), {
  ssr: false,
  loading: () => (
    <div className="space-y-2.5 py-1" aria-hidden>
      <div className="h-3.5 w-3/4 animate-pulse rounded bg-panel-2 motion-reduce:animate-none" />
      <div className="h-3.5 w-full animate-pulse rounded bg-panel-2 motion-reduce:animate-none" />
      <div className="h-3.5 w-2/3 animate-pulse rounded bg-panel-2 motion-reduce:animate-none" />
    </div>
  ),
});

export const StreamingAnswer = React.memo(function StreamingAnswer({
  markdown,
  sources,
  followUps,
  isStreaming,
  onFollowUp,
}: {
  markdown: string;
  sources: SourceLink[];
  followUps: string[];
  isStreaming: boolean;
  onFollowUp: (prompt: string) => void;
}) {
  const [selectedText, setSelectedText] = React.useState("");
  const [copiedAnswer, setCopiedAnswer] = React.useState(false);

  if (!markdown) return null;

  const handleMouseUp = () => {
    const sel = window.getSelection()?.toString().trim() || "";
    setSelectedText(sel.length > 8 ? sel.slice(0, 140) : "");
  };

  const handleCopyAnswer = () => {
    navigator.clipboard.writeText(stripAgentControlTags(stripConceptsBlock(markdown))).then(
      () => {
        setCopiedAnswer(true);
        toast.success("Lesson copied as Markdown.");
        window.setTimeout(() => setCopiedAnswer(false), 1500);
      },
      () => toast.error("Could not copy lesson."),
    );
  };

  return (
    <div className="space-y-4" aria-live={isStreaming ? "polite" : "off"} onMouseUp={handleMouseUp}>
      <MarkdownBody markdown={markdown} isStreaming={isStreaming} />

      {selectedText && (
        <div
          role="region"
          aria-label="Selection study actions"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-brand/30 bg-panel-2/90 px-3 py-2 text-xs shadow-sm"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden />
          <span className="max-w-[220px] truncate text-[11px] text-dim">
            &ldquo;{selectedText}&rdquo;
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onFollowUp(`Explain this more simply: "${selectedText}"`);
                setSelectedText("");
              }}
              className="rounded-md bg-panel px-2 py-0.5 text-[11px] font-medium text-brand transition-colors hover:bg-brand-soft"
            >
              Explain simpler
            </button>
            <button
              type="button"
              onClick={() => {
                onFollowUp(`Give me a quick quiz question about: "${selectedText}"`);
                setSelectedText("");
              }}
              className="rounded-md bg-panel px-2 py-0.5 text-[11px] font-medium text-brand transition-colors hover:bg-brand-soft"
            >
              Quiz me
            </button>
            <button
              type="button"
              onClick={() => {
                onFollowUp(`Give me a counterexample or edge case for: "${selectedText}"`);
                setSelectedText("");
              }}
              className="rounded-md bg-panel px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:bg-canvas"
            >
              Edge case
            </button>
          </div>
          <button
            type="button"
            onClick={() => setSelectedText("")}
            aria-label="Dismiss selection actions"
            className="ml-auto rounded p-0.5 text-dim transition-colors hover:bg-panel hover:text-ink"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {(sources.length > 0 || !isStreaming) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/80 pt-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {sources.map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] text-dim transition-colors hover:border-line-strong hover:text-ink"
              >
                <span className="max-w-[180px] truncate">{src.title}</span>
                <span className="font-mono text-[10px] opacity-75">{src.domain}</span>
              </a>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopyAnswer}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            {copiedAnswer ? (
              <Check className="h-3 w-3 text-ok" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span className={copiedAnswer ? "text-ok" : undefined}>
              {copiedAnswer ? "Copied" : "Copy"}
            </span>
          </button>
        </div>
      )}

      {followUps.length > 0 && !isStreaming && (
        <div className="space-y-1.5 pt-0.5">
          <p className="text-[11px] font-medium text-dim">Continue exploring</p>
          <div className="flex flex-col gap-1">
            {followUps.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onFollowUp(q)}
                className="group flex w-full items-start gap-2 rounded-lg border border-line/70 bg-panel/60 px-3 py-2 text-left text-[13px] text-ink transition-colors hover:border-line-strong hover:bg-panel-2"
              >
                <CornerDownRight
                  aria-hidden
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim transition-colors group-hover:text-brand"
                />
                <span className="min-w-0 flex-1 leading-snug">{q}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
