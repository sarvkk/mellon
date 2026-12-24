"use client";

import * as React from "react";
import {
  ArrowUpRight,
  Brain,
  CheckCircle2,
  Clock3,
  Eye,
  Inbox,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import NumberFlow from "@number-flow/react";
import { toast } from "sonner";
import { useDesktopPlatform } from "./workspace/DesktopWindowControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { FSRS_RATING_OPTIONS, type FsrsRating, type TriagePlan } from "@/lib/fsrs";
import {
  broadcastKnowledgeGraphUpdate,
  type KnowledgeGraphData,
} from "@/lib/knowledge-graph";

interface CaptureItem {
  id: string;
  text: string;
  sourceTitle?: string;
  sourceUrl?: string;
  status: "inbox" | "promoted" | "archived";
  createdAt: string;
}

const CONFIDENCE_OPTIONS: ReadonlyArray<{ level: 1 | 2 | 3 | 4; label: string }> = [
  { level: 1, label: "Guess" },
  { level: 2, label: "Shaky" },
  { level: 3, label: "Solid" },
  { level: 4, label: "Bet money" },
];

export function MicroDrillSurface({
  initialTab = "drill",
  initialClip = "",
  compact = false,
  inDialog = false,
  onOpenInWorkspace,
}: {
  initialTab?: "drill" | "capture";
  initialClip?: string;
  compact?: boolean;
  inDialog?: boolean;
  onOpenInWorkspace?: (prompt?: string) => void;
}) {
  const [tab, setTab] = React.useState<"drill" | "capture">(initialTab);
  const [triage, setTriage] = React.useState<TriagePlan | null>(null);
  const [totalConcepts, setTotalConcepts] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [attempt, setAttempt] = React.useState("");
  const [confidence, setConfidence] = React.useState<1 | 2 | 3 | 4>(3);
  const [revealed, setRevealed] = React.useState(false);
  const [grading, setGrading] = React.useState(false);
  const [lastFireNotice, setLastFireNotice] = React.useState<string | null>(null);

  const [captures, setCaptures] = React.useState<CaptureItem[]>([]);
  const [captureText, setCaptureText] = React.useState(initialClip);
  const [captureSource, setCaptureSource] = React.useState("");
  const [savingCapture, setSavingCapture] = React.useState(false);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  React.useEffect(() => {
    if (initialClip) setCaptureText(initialClip);
  }, [initialClip]);

  const loadTriage = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/review/triage?max=5");
      if (!res.ok) return;
      const data = (await res.json()) as { triage?: TriagePlan; totalConcepts?: number };
      if (data.triage) setTriage(data.triage);
      if (typeof data.totalConcepts === "number") setTotalConcepts(data.totalConcepts);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCaptures = React.useCallback(async () => {
    try {
      const res = await fetch("/api/captures?status=inbox");
      if (!res.ok) return;
      const data = (await res.json()) as { captures?: CaptureItem[] };
      if (Array.isArray(data.captures)) setCaptures(data.captures);
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    void loadTriage();
    void loadCaptures();
  }, [loadTriage, loadCaptures]);

  const currentTarget = triage?.targets[0] ?? null;

  const { isDesktop } = useDesktopPlatform();
  const nativeWindow = isDesktop && !inDialog;
  React.useEffect(() => {
    if (!nativeWindow) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) window.close();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [nativeWindow]);

  const handleGrade = async (rating: FsrsRating) => {
    if (!currentTarget || grading) return;
    setGrading(true);
    try {
      const res = await fetch("/api/review/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conceptId: currentTarget.conceptId,
          rating,
          confidence,
          note: attempt.trim().slice(0, 300) || undefined,
        }),
      });
      if (!res.ok) {
        toast.error("Failed to record recall grade.");
        return;
      }
      const data = (await res.json()) as {
        triage?: TriagePlan;
        knockedOutIds?: string[];
        graph?: KnowledgeGraphData;
      };
      if (data.graph) {
        broadcastKnowledgeGraphUpdate(data.graph);
      }
      if (data.triage) setTriage(data.triage);
      const ko = data.knockedOutIds?.length ?? 0;
      if (ko > 0) {
        setLastFireNotice(
          `FIRe cleared ${ko} overdue prerequisite${ko === 1 ? "" : "s"} automatically.`,
        );
      } else {
        setLastFireNotice(null);
      }
      setAttempt("");
      setRevealed(false);
      setConfidence(3);
    } catch {
      toast.error("Could not save your grade. Try again.");
    } finally {
      setGrading(false);
    }
  };

  const handleSaveCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!captureText.trim() || savingCapture) return;
    setSavingCapture(true);
    try {
      const res = await fetch("/api/captures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: captureText.trim(),
          sourceTitle: captureSource.trim() || undefined,
        }),
      });
      if (!res.ok) {
        toast.error("Could not save capture.");
        return;
      }
      setCaptureText("");
      setCaptureSource("");
      await loadCaptures();
      toast.success("Saved to Mellon inbox");
    } finally {
      setSavingCapture(false);
    }
  };

  const handleDeleteCapture = async (id: string) => {
    await fetch(`/api/captures?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadCaptures();
  };

  const handlePromoteCapture = async (item: CaptureItem) => {
    try {
      await fetch("/api/captures", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, status: "promoted" }),
      });
      await loadCaptures();
    } catch {
      // still open the workspace study prompt even if status update fails
    }
    openWorkspace(
      `/explain Help me truly understand this captured snippet from first principles (don't give the full answer away upfront):\n\n${item.text}`,
    );
  };

  const openWorkspace = (prompt?: string) => {
    if (onOpenInWorkspace) {
      onOpenInWorkspace(prompt);
      return;
    }
    const desktop = (window as unknown as { mellonDesktop?: { focusMainWindow?: (p?: string) => void } })
      .mellonDesktop;
    if (desktop?.focusMainWindow) {
      desktop.focusMainWindow(prompt);
      return;
    }
    window.location.href = prompt ? `/?prompt=${encodeURIComponent(prompt)}` : "/";
  };

  return (
    <div
      className={cn(
        "flex h-full flex-col bg-panel text-ink",
        compact ? "p-3 sm:p-4" : "mx-auto max-w-[540px] p-5",
      )}
    >
      <div className={cn("flex items-center justify-between gap-2 border-b border-line pb-2.5", inDialog && "pr-9", nativeWindow && "app-drag-region")}>
        <div
          role="tablist"
          aria-label="Micro-drill mode"
          className="inline-flex shrink-0 rounded-lg border border-line bg-canvas p-0.5 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "drill"}
            onClick={() => setTab("drill")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 transition-colors",
              tab === "drill" ? "bg-brand-soft font-semibold text-ink" : "text-dim hover:text-ink",
            )}
          >
            <Brain className="h-3.5 w-3.5 text-brand" aria-hidden />
            <span>60s Drill</span>
            {triage && triage.targets.length > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-brand">
                {triage.targets.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "capture"}
            onClick={() => setTab("capture")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 transition-colors",
              tab === "capture" ? "bg-brand-soft font-semibold text-ink" : "text-dim hover:text-ink",
            )}
          >
            <Inbox className="h-3.5 w-3.5 text-brand" aria-hidden />
            <span>Capture</span>
            {captures.length > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-dim">
                {captures.length}
              </span>
            )}
          </button>
        </div>

        {!inDialog && (
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Open workspace" onClick={() => openWorkspace()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-2 text-xs text-dim hover:bg-panel-2 hover:text-ink">
              <span className="hidden min-[430px]:inline">Workspace</span>
              <ArrowUpRight className="size-4" aria-hidden />
            </button>
            {nativeWindow && (
              <button type="button" aria-label="Close window" aria-keyshortcuts="Escape"
                onClick={() => window.close()}
                className="rounded-md p-2 text-dim hover:bg-panel-2 hover:text-ink">
                <X className="size-4" aria-hidden />
              </button>
            )}
          </div>
        )}
      </div>

      {tab === "drill" ? (
        <>
          <div key={currentTarget?.conceptId} className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-1 pb-1 [overflow-wrap:anywhere] [scrollbar-width:thin]">
            {lastFireNotice && (
              <div className="rounded-lg border border-ok/40 bg-ok/10 px-3 py-2 text-[11.5px] font-medium text-ink">
                {lastFireNotice}
              </div>
            )}

            {loading ? (
              <div className="py-10 text-center text-[12px] text-dim">Loading frontier queue…</div>
            ) : currentTarget ? (
              <>
                <div className="py-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">
                      {currentTarget.label}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums text-dim">
                      <Clock3 className="h-3 w-3 text-brand" />
                      <NumberFlow value={Math.round(currentTarget.retrievability * 100)} suffix="%" /> recall
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-dim">{currentTarget.reason}</p>
                  <p className="mt-3 text-[16px] font-medium leading-snug text-ink">
                    {currentTarget.prompt.question}
                  </p>
                </div>

                {revealed ? (
                  <div className="space-y-3" role="status">
                    {attempt.trim() && (
                      <div className="border-l-2 border-line pl-3">
                        <h3 className="text-xs font-medium text-dim">Your answer</h3>
                        <p className="mt-1 whitespace-pre-wrap text-sm">{attempt}</p>
                      </div>
                    )}
                    <div className="rounded-lg border border-brand/25 bg-brand-soft/35 p-3">
                      <h3 className="text-xs font-semibold text-brand">Target invariant</h3>
                      <p className="mt-1 text-sm leading-relaxed">
                        {currentTarget.prompt.expectedInvariant || currentTarget.summary ||
                          "Check whether your answer explained both the invariant and a failure case."}
                      </p>
                    </div>
                  </div>
                ) : (
                  <Textarea
                    value={attempt}
                    onChange={(e) => setAttempt(e.target.value)}
                    aria-label="Recall attempt from memory"
                    placeholder="Write what you remember in one or two sentences…"
                    className="min-h-24 max-h-40 resize-none border-line bg-canvas text-sm text-ink"
                  />
                )}
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-line bg-canvas/50 px-5 py-10 text-center">
                <CheckCircle2 className="h-7 w-7 text-ok" />
                <p className="mt-2.5 text-sm font-semibold text-ink">
                  {totalConcepts === 0 ? "No concepts tracked yet" : "All caught up"}
                </p>
                <p className="mt-1 text-[12px] text-dim">
                  {totalConcepts === 0
                    ? "Launch a Crucible pack or study a file to seed your Knowledge Graph."
                    : "Every concept in your Knowledge Graph is above its FSRS retention threshold."}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="accent"
                  className="mt-4"
                  onClick={() => openWorkspace()}
                >
                  Open Mellon
                </Button>
              </div>
            )}
          </div>
          {currentTarget && !loading && (
            <footer className="mt-3 shrink-0 space-y-2 border-t border-line pt-3">
              {!revealed ? (
                <>
                  <div className="text-xs font-medium text-dim">How confident are you?</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {CONFIDENCE_OPTIONS.map((opt) => (
                      <button
                        key={opt.level}
                        type="button"
                        aria-pressed={confidence === opt.level}
                        onClick={() => setConfidence(opt.level)}
                        className={cn(
                          "rounded-md border px-1 py-2 text-xs transition-colors",
                          confidence === opt.level
                            ? "border-brand bg-brand-soft font-medium text-ink"
                            : "border-line bg-canvas text-dim hover:text-ink",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        openWorkspace(
                          `/quiz Test my recall and transfer on ${currentTarget.label}: ${currentTarget.prompt.question}`,
                        )
                      }
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Deep quiz
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="accent"
                      onClick={() => setRevealed(true)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Reveal invariant
                    </Button>
                  </div>
                </>
              ) : (
                <div>
                  <div className="text-xs font-medium text-dim">How well did you remember?</div>
                  <div className="grid grid-cols-4 gap-1.5 pt-1">
                    {FSRS_RATING_OPTIONS.map((opt) => (
                      <button
                        key={opt.rating}
                        type="button"
                        disabled={grading}
                        onClick={() => void handleGrade(opt.rating)}
                        className="rounded-lg border border-line bg-canvas px-1 py-2 text-center transition-colors hover:border-brand hover:bg-brand-soft/50 disabled:opacity-50"
                      >
                        <div className="text-[13px] font-semibold text-ink">{opt.label}</div>
                        <div className="text-[11px] text-dim">{opt.sublabel}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </footer>
          )}
        </>
      ) : (
        <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <form onSubmit={(e) => void handleSaveCapture(e)} className="space-y-2">
            <Textarea
              value={captureText}
              onChange={(e) => setCaptureText(e.target.value)}
              aria-label="Snippet to capture"
              placeholder="Paste a confusing error, code snippet, or concept to interrogate later…"
              className="min-h-[90px] resize-none border-line bg-canvas text-[12px] text-ink"
            />
            <div className="flex items-center gap-2">
              <Input
                value={captureSource}
                onChange={(e) => setCaptureSource(e.target.value)}
                aria-label="Source label"
                placeholder="Source label (optional, e.g. paper §3 or prod error)"
                className="h-8 flex-1 border-line bg-canvas text-[11.5px] text-ink"
              />
              <Button
                type="submit"
                size="sm"
                variant="accent"
                disabled={!captureText.trim() || savingCapture}
              >
                <Send className="h-3.5 w-3.5" aria-hidden />
                Save
              </Button>
            </div>
          </form>

          <div className="space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-dim">
              Capture inbox ({captures.length})
            </div>
            {captures.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line px-3 py-5 text-center text-[11.5px] text-dim">
                Empty inbox. Press <kbd className="font-mono text-ink">Cmd/Ctrl+Shift+C</kbd> anywhere in Electron to capture clipboard snippets.
              </p>
            ) : (
              captures.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-line bg-canvas/70 p-2.5"
                >
                  <p className="line-clamp-3 whitespace-pre-wrap text-[12px] text-ink">
                    {item.text}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[10px] text-dim">
                      {item.sourceTitle || new Date(item.createdAt).toLocaleDateString()}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void handlePromoteCapture(item)}
                      >
                        Study
                      </Button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCapture(item.id)}
                        aria-label="Delete capture"
                        className="rounded p-1 text-dim hover:bg-danger/10 hover:text-danger"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
