"use client";

import * as React from "react";
import { ArrowUpRight, Check, FileCode2, History, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  analyzeAiExportHistory,
  type AiHistoryAuditReport,
  type AuditTopicCluster,
} from "@/lib/mnemonic-reader";

function formatSourceLabel(format: AiHistoryAuditReport["sourceFormat"]): string {
  if (format === "chatgpt") return "ChatGPT";
  if (format === "claude") return "Claude";
  return "JSON";
}

export function ForgotAuditDialog({
  open,
  onOpenChange,
  onSeedTopics,
  onLaunchTriage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSeedTopics: (clusters: AuditTopicCluster[]) => void;
  onLaunchTriage: (clusters: AuditTopicCluster[]) => void;
}) {
  const [report, setReport] = React.useState<AiHistoryAuditReport | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [error, setError] = React.useState<string | null>(null);
  const [pasteMode, setPasteMode] = React.useState(false);
  const [rawPaste, setRawPaste] = React.useState("");
  const [dragging, setDragging] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const runAnalysis = (text: string) => {
    try {
      const analyzed = analyzeAiExportHistory(text);
      setReport(analyzed);
      // Preselect only high-confidence multi-thread phrases (up to 3); leave others opt-in.
      const highConfidence = analyzed.clusters
        .filter((c) => c.isPhrase && c.threadCount >= 2)
        .slice(0, 3)
        .map((c) => c.id);
      setSelectedIds(new Set(highConfidence));
      setPasteMode(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not parse conversations.json.");
    }
  };

  const readFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      runAnalysis(text);
    };
    reader.readAsText(file);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    readFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    readFile(e.dataTransfer.files?.[0]);
  };

  const toggleTopic = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const chosen = report ? report.clusters.filter((c) => selectedIds.has(c.id)) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex max-h-[88vh] max-w-[760px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[760px]"
      >
        <DialogHeader className="shrink-0 border-b border-line px-5 py-3 pr-12">
          <DialogTitle className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
            <History className="h-4 w-4 text-brand" aria-hidden />
            <span>AI History Audit</span>
          </DialogTitle>
          <DialogDescription className="text-[11.5px] text-dim">
            Drop or choose a ChatGPT or Claude <code className="font-mono text-ink">conversations.json</code> export to surface topics you keep re-asking about. Parsed 100% locally.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFile}
          className="hidden"
        />

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {!report ? (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-4 transition-colors",
                  dragging
                    ? "border-brand bg-brand-soft/25"
                    : "border-line bg-canvas/60",
                )}
              >
                <div>
                  <p className="text-[12.5px] font-medium text-ink">
                    Drop <code className="font-mono text-[11.5px]">conversations.json</code> here or choose a file
                  </p>
                  <p className="mt-0.5 text-[11px] text-dim">
                    Nothing leaves your machine. Clusters recurring technical terms across threads.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setPasteMode((v) => !v)}
                  >
                    <FileCode2 className="h-3.5 w-3.5" aria-hidden />
                    {pasteMode ? "Hide JSON input" : "Paste JSON"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden />
                    Choose file
                  </Button>
                </div>
              </div>

              {pasteMode && (
                <div className="space-y-2 rounded-xl border border-line bg-canvas/50 p-3">
                  <Textarea
                    value={rawPaste}
                    onChange={(e) => setRawPaste(e.target.value)}
                    aria-label="Paste conversations JSON"
                    placeholder='[{"title":"Thread 1","messages":[{"role":"user","content":"..."}]}]'
                    className="min-h-[120px] resize-y border-line bg-panel font-mono text-[11.5px] text-ink"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="xs"
                      variant="accent"
                      disabled={!rawPaste.trim()}
                      onClick={() => runAnalysis(rawPaste)}
                    >
                      Analyze pasted export
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas/60 px-3 py-2 text-[12px]">
                <span className="text-dim">
                  Scanned <strong className="text-ink">{report.totalThreads}</strong>{" "}
                  {formatSourceLabel(report.sourceFormat)} threads ({report.totalUserMessages} prompts)
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setReport(null);
                    setError(null);
                  }}
                  className="text-dim hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden />
                  Replace export
                </Button>
              </div>

              {report.clusters.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="text-xs font-medium text-dim">
                    Recurring topics ({report.clusters.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set(report.clusters.map((c) => c.id)))}
                      className="text-dim transition-colors hover:text-ink"
                    >
                      Select all
                    </button>
                    <span className="text-dim/50" aria-hidden>·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="text-dim transition-colors hover:text-ink"
                    >
                      Clear
                    </button>
                    <span className="font-mono text-[11px] tabular-nums text-brand">
                      {chosen.length} selected
                    </span>
                  </div>
                </div>
              )}

              {report.clusters.length === 0 ? (
                <p className="rounded-lg border border-line bg-canvas p-4 text-[12px] text-dim">
                  No recurring multi-thread technical topics found in that export.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {report.clusters.map((cluster) => {
                    const checked = selectedIds.has(cluster.id);
                    return (
                      <button
                        key={cluster.id}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggleTopic(cluster.id)}
                        className={cn(
                          "rounded-lg border p-3 text-left transition-colors",
                          checked
                            ? "border-line-strong bg-panel-2"
                            : "border-line bg-canvas/55 hover:border-line-strong hover:bg-panel-2/40",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-medium text-ink">{cluster.topic}</span>
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums text-dim">
                            {cluster.threadCount} threads
                            {checked && <Check className="h-3 w-3 text-brand" aria-hidden />}
                          </span>
                        </div>
                        {cluster.sampleQuestions[0] && (
                          <p className="mt-1 line-clamp-2 text-[11px] text-dim">
                            &ldquo;{cluster.sampleQuestions[0]}&rdquo;
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
              {error}
            </p>
          )}
        </div>

        {report && chosen.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-panel px-5 py-3">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onSeedTopics(chosen);
                toast.success(`Added ${chosen.length} recurring topics to Knowledge Graph`);
                onOpenChange(false);
              }}
            >
              Seed Knowledge Graph ({chosen.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant="accent"
              onClick={() => {
                onSeedTopics(chosen);
                onOpenChange(false);
                onLaunchTriage(chosen);
              }}
            >
              <span>Test my retention now</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
