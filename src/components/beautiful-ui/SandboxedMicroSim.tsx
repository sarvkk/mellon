"use client";

import * as React from "react";
import { Code2, Eye, RotateCcw, Sparkles } from "lucide-react";
import { buildSandboxedSimDocument } from "@/lib/interactive-labs";

export function SandboxedMicroSim({ codeText }: { codeText: string }) {
  const [showSource, setShowSource] = React.useState(false);
  const [runKey, setRunKey] = React.useState(0);
  const [tall, setTall] = React.useState(false);

  const srcDoc = React.useMemo(() => buildSandboxedSimDocument(codeText), [codeText]);

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-brand/30 bg-panel shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel-2/70 px-3 py-1.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-brand" />
          <span className="font-mono text-[11px] font-semibold text-ink">
            Interactive Micro-Simulation
          </span>
          <span className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-dim">
            sandboxed
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTall((t) => !t)}
            className="rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            {tall ? "Compact" : "Expand"}
          </button>
          <button
            type="button"
            onClick={() => setRunKey((k) => k + 1)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            title="Reset simulation state"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => setShowSource((s) => !s)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            {showSource ? <Eye className="h-3 w-3" /> : <Code2 className="h-3 w-3" />}
            {showSource ? "Preview" : "Source"}
          </button>
        </div>
      </div>

      {showSource ? (
        <pre className="max-h-[380px] overflow-auto bg-canvas p-3.5 font-mono text-[12px] leading-relaxed text-ink">
          <code>{codeText}</code>
        </pre>
      ) : (
        <iframe
          key={runKey}
          title="Mellon interactive micro-simulation"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={srcDoc}
          className={`block w-full border-0 bg-canvas transition-all ${tall ? "h-[460px]" : "h-[300px]"}`}
        />
      )}
    </div>
  );
}
