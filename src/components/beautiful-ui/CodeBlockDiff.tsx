"use client";

import * as React from "react";
import { Copy, Check } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { CodeDiffSnippet } from "@/lib/acp/protocol";

export function CodeBlockDiff({ snippet }: { snippet: CodeDiffSnippet }) {
  const [view, setView] = React.useState<"code" | "diff">("code");
  const [copied, setCopied] = React.useState(false);

  const raw = view === "diff" && snippet.diff ? snippet.diff : snippet.code;
  const lines = raw.split("\n");

  const copy = () => {
    navigator.clipboard.writeText(raw);
    setCopied(true);
    toast.success(`Copied ${snippet.filename}`);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="overflow-hidden rounded-md border border-line bg-[#171715] text-[#e6e3d9]">
      <div className="flex items-center justify-between border-b border-[#2b2b27] px-3 py-1.5 text-xs">
        <span className="truncate font-mono text-[11px] text-[#a5a297]">{snippet.filename}</span>
        <div className="flex items-center gap-2">
          {snippet.diff && (
            <div className="inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setView("code")}
                className={cn(
                  "rounded px-1.5 py-0.5 text-[11px] transition-colors",
                  view === "code" ? "bg-[#2b2b27] text-[#e6e3d9]" : "text-[#a5a297] hover:text-[#e6e3d9]",
                )}
              >
                Code
              </button>
              <button
                type="button"
                onClick={() => setView("diff")}
                className={cn(
                  "rounded px-1.5 py-0.5 text-[11px] transition-colors",
                  view === "diff" ? "bg-[#2b2b27] text-[#e6e3d9]" : "text-[#a5a297] hover:text-[#e6e3d9]",
                )}
              >
                Diff
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#a5a297] transition-colors hover:bg-[#2b2b27] hover:text-[#e6e3d9]"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      <pre className="overflow-x-auto py-2 font-mono text-[12px] leading-relaxed">
        {lines.map((line, idx) => {
          const isAdd = view === "diff" && line.startsWith("+");
          const isDel = view === "diff" && line.startsWith("-");
          return (
            <div
              key={idx}
              className={cn(
                "flex gap-3 px-3",
                isAdd && "bg-[#26301f] text-[#c4d9b7]",
                isDel && "bg-[#33211d] text-[#e6b2a6]",
              )}
            >
              <span className="w-5 shrink-0 select-none text-right text-[#67655d]">{idx + 1}</span>
              <span>{line}</span>
            </div>
          );
        })}
      </pre>
    </div>
  );
}
