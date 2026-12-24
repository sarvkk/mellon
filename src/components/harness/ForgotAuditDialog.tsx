"use client";

import * as React from "react";
import { ArrowUpRight, Check, History, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  analyzeAiExportHistory,
  type AiHistoryAuditReport,
  type AuditTopicCluster,
} from "@/lib/mnemonic-reader";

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
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = typeof reader.result === "string" ? reader.result : "";
        const analyzed = analyzeAiExportHistory(text);
        setReport(analyzed);
        setSelectedIds(new Set(analyzed.clusters.slice(0, 6).map((c) => c.id)));
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not parse conversations.json.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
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
        <DialogHeader className="shrink-0 border-b border-line px-5 py-3.5 pr-12">
          <DialogTitle className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
            <History className="h-4 w-4 text-brand" />
            <span>&ldquo;What Did I Actually Forget?&rdquo; AI History Audit</span>
          </DialogTitle>
          <DialogDescription className="text-[11.5px] text-dim">
            Drop a ChatGPT or Claude <code className="font-mono">conversations.json</code> export. Parsed 100% locally in your browser to find topics you keep re-asking AI about.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-canvas/60 p-4">
            <div>
              <p className="text-[12.5px] font-medium text-ink">
                Select ChatGPT or Claude export (`conversations.json`)
              </p>
              <p className="text-[11px] text-dim">
                Nothing leaves your machine. Mellon clusters recurring technical terms across threads.
              </p>
            </div>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFile}
                className="hidden"
              />
              <Button
                type="button"
                size="sm"
                variant="accent"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                Choose conversations.json
              </Button>
            </div>
          </div>

          {error && (
            <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
              {error}
            </p>
          )}

          {report && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="text-dim">
                  Scanned <strong className="text-ink">{report.totalThreads}</strong> {report.sourceFormat} threads ({report.totalUserMessages} prompts)
                </span>
                <span className="font-mono text-[11px] text-brand">
                  {chosen.length} selected
                </span>
              </div>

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
                        onClick={() => toggleTopic(cluster.id)}
                        className={cn(
                          "rounded-lg border p-3 text-left transition-colors",
                          checked
                            ? "border-brand bg-brand-soft/40"
                            : "border-line bg-canvas/70 hover:border-line-strong",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-ink">{cluster.topic}</span>
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-dim">
                            {cluster.threadCount} threads
                            {checked && <Check className="h-3 w-3 text-brand" />}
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

              {chosen.length > 0 && (
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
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
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
