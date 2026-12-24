"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Copy, Check } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { CodeDiffSnippet } from "@/lib/acp/protocol";

const PierreFileDiff = dynamic(() => import("@/components/beautiful-ui/PierreFileDiff"), {
  ssr: false,
  loading: () => (
    <div className="px-3 py-4 font-mono text-[11.5px] text-dim">Loading syntax diff…</div>
  ),
});

export function CodeBlockDiff({ snippet }: { snippet: CodeDiffSnippet }) {
  const [view, setView] = React.useState<"code" | "split" | "unified">("code");
  const [copied, setCopied] = React.useState(false);

  const raw = view !== "code" && snippet.diff ? snippet.diff : snippet.code;

  const copy = () => {
    navigator.clipboard.writeText(raw);
    setCopied(true);
    toast.success(`Copied ${snippet.filename}`);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="overflow-hidden rounded-md border border-line bg-panel">
      <div className="flex items-center justify-between border-b border-line bg-panel-2/60 px-3 py-1.5 text-xs">
        <span className="truncate font-mono text-[11px] text-dim">
          {snippet.filename}
          {snippet.language ? ` · ${snippet.language}` : ""}
        </span>
        <div className="flex items-center gap-2">
          {snippet.diff && (
            <div className="inline-flex items-center gap-0.5 rounded border border-line bg-canvas p-0.5">
              {(["code", "split", "unified"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setView(option)}
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[10.5px] capitalize transition-colors motion-reduce:transition-none",
                    view === option
                      ? "bg-panel-2 text-ink"
                      : "text-dim hover:text-ink",
                  )}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors motion-reduce:transition-none hover:bg-panel-2 hover:text-ink"
          >
            {copied ? <Check className="h-3 w-3 text-ok" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <div className="max-h-[420px] overflow-auto text-[12px]">
        <PierreFileDiff
          filename={snippet.filename}
          language={snippet.language}
          code={snippet.code}
          diff={snippet.diff}
          mode={view}
        />
      </div>
    </div>
  );
}
