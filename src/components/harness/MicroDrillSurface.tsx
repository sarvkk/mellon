"use client";

import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { indentSketch, isImplementationPrompt, workspacePromptForDrill } from "@/lib/drill-mode";
import { recordLearning } from "@/lib/learning-insights";
import * as React from "react";
import {
  ArrowUpRight,
  Brain,
  CheckCircle2,
  Code2,
  CornerDownLeft,
  Eye,
  EyeOff,
  Lightbulb,
  Inbox,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { readLabsSettings, subscribeLabsSettings } from "@/lib/labs";
import { reviewKey, notifyProgress } from "./useReviewBatch";
import { ACTIVE_PROJECT_STORAGE_KEY } from "@/lib/projects";
import { resumeBatch, afterGrade, blankAttempt, type ReviewProgress } from "@/lib/review-batch";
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
import type { QuickCaptureItem as CaptureItem } from "@/lib/quick-captures-store";

const CONFIDENCE_OPTIONS: ReadonlyArray<{
  level: 1 | 2 | 3 | 4;
  label: string;
  suffix?: string;
}> = [
  { level: 1, label: "Guess" },
  { level: 2, label: "Shaky" },
  { level: 3, label: "Solid" },
  { level: 4, label: "Bet", suffix: " money" },
];

function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-[17px] min-w-[17px] items-center justify-center rounded border border-line bg-panel px-1 font-mono text-[10px] leading-none text-dim",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

function DrillEditor({
  inputRef, mode, modifier, hint, hideHint, attempt, onHintOpen, onModeChange, onChange, onReveal,
}: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  mode: NonNullable<ReviewProgress["mode"]>;
  modifier: string;
  hint?: string;
  hideHint?: boolean;
  attempt: string;
  onHintOpen?: () => void;
  onModeChange: (mode: NonNullable<ReviewProgress["mode"]>) => void;
  onChange: (value: string) => void;
  onReveal: () => void;
}) {
  const [showHint, setShowHint] = React.useState(false);
  const shortcuts = React.useId();
  const hintId = React.useId();
  const modeGroup = React.useRef<HTMLDivElement>(null);
  const code = mode === "code";
  const effectiveHint = hideHint ? undefined : hint;

  return (
    <div className={cn("flex flex-col overflow-hidden rounded-lg border border-line bg-canvas focus-within:border-brand/55", code && "min-h-fit grow")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-panel-2/50 px-2 py-1.5 text-[11px] text-dim">
        <ToggleGroup<"code" | "prose">
          ref={modeGroup}
          aria-label="Answer format"
          value={[mode]}
          onValueChange={([next]) => { if (next) onModeChange(next); }}
          className="inline-flex rounded-full border border-line bg-canvas p-0.5"
        >
          {(["code", "prose"] as const).map(value => (
            <Toggle key={value} value={value} className="rounded-full px-2.5 py-0.5 font-medium transition-colors hover:text-ink data-pressed:bg-brand-soft data-pressed:text-ink">
              {value === "code" ? "Code" : "Prose"}
            </Toggle>
          ))}
        </ToggleGroup>
        {effectiveHint && (
          <button type="button" aria-expanded={showHint} aria-controls={hintId}
            className="inline-flex items-center gap-1 rounded py-1 hover:text-ink aria-expanded:text-brand"
            onClick={() => {
              setShowHint(value => {
                const next = !value;
                if (next) onHintOpen?.();
                return next;
              });
            }}>
            <Lightbulb className="size-3.5" aria-hidden />
            {showHint ? "Hide hint" : "Hint"}
          </button>
        )}
        <span id={shortcuts} className="ml-auto">
          {code ? <>Tab indents 2 spaces · {modifier}↵ reveals<span className="sr-only">. Shift Tab unindents. Control M returns to answer format.</span></>
            : "Shift+Enter adds a line · Enter reveals"}
        </span>
      </div>
      {effectiveHint && <p id={hintId} hidden={!showHint} className="border-b border-line bg-brand-soft/30 px-3 py-2 text-xs leading-relaxed">{effectiveHint}</p>}
      <Textarea
        ref={inputRef}
        aria-label="Recall attempt from memory"
        aria-describedby={shortcuts}
        rows={code ? 5 : 3}
        value={attempt}
        spellCheck={!code}
        autoCapitalize={code ? "off" : "sentences"}
        autoCorrect={code ? "off" : "on"}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          const mod = event.metaKey || event.ctrlKey;
          if (code && event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === "m") {
            event.preventDefault();
            modeGroup.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
          } else if (code && event.key === "Tab" && !mod && !event.altKey) {
            event.preventDefault();
            const field = event.currentTarget;
            const edit = indentSketch(field.value, field.selectionStart, field.selectionEnd, event.shiftKey);
            field.value = edit.text;
            field.setSelectionRange(edit.start, edit.end);
            onChange(edit.text);
          } else if (event.key === "Enter" && !event.shiftKey && !event.altKey && (!code || mod)) {
            event.preventDefault();
            onReveal();
          }
        }}
        placeholder={code ? "Sketch the function, key invariant, or test structure…" : "Explain the idea or give an example from memory…"}
        className={cn(
          "field-sizing-fixed resize-none rounded-none border-0 px-3 py-2.5 text-[13px] leading-5 text-ink placeholder:text-dim focus-visible:ring-0 md:text-[13px] dark:bg-transparent",
          code && "min-h-28 flex-1 font-mono [tab-size:2]",
        )}
      />
    </div>
  );
}

export function MicroDrillSurface({
  projectId, onPause,
  initialTab = "drill",
  initialClip = "",
  compact = false,
  inDialog = false,
  onOpenInWorkspace,
}: {
  projectId?: string;
  onPause?: () => void;
  initialTab?: "drill" | "capture";
  initialClip?: string;
  compact?: boolean;
  inDialog?: boolean;
  onOpenInWorkspace?: (prompt?: string) => boolean;
}) {
  const [tab, setTab] = React.useState<"drill" | "capture">(initialTab);
  const [triage, setTriage] = React.useState<TriagePlan | null>(null);
  const [totalConcepts, setTotalConcepts] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [batch, setBatch] = React.useState<ReviewProgress>({remaining: [], size: 0, ...blankAttempt});
  const {attempt, confidence, revealed} = batch;
  const usedHint = Boolean(batch.usedHint);
  const [blindRecall, setBlindRecall] = React.useState(false);
  const [contextRevealed, setContextRevealed] = React.useState(false);
  React.useEffect(() => {
    setBlindRecall(readLabsSettings().blindRecall);
    return subscribeLabsSettings((next) => setBlindRecall(next.blindRecall));
  }, []);
  const setRevealed = React.useCallback((revealed: boolean) => setBatch(prev => ({...prev, revealed})), []);
  const setConfidence = React.useCallback((confidence: ReviewProgress["confidence"]) => setBatch(prev => ({...prev, confidence})), []);
  const [failure, setFailure] = React.useState("");
  const [scope, setScope] = React.useState(projectId);
  const [finished, setFinished] = React.useState(false);
  const requestId = React.useRef(0);
  const [grading, setGrading] = React.useState(false);
  const [nextReview,setNextReview] = React.useState<{label:string;dueAt:string|null}>();
  const [lastFireNotice, setLastFireNotice] = React.useState<string | null>(null);

  const [captures, setCaptures] = React.useState<CaptureItem[]>([]);
  const [captureText, setCaptureText] = React.useState(initialClip);
  const [captureSource, setCaptureSource] = React.useState("");
  const [savingCapture, setSavingCapture] = React.useState(false);

  const surface = React.useRef<HTMLDivElement>(null);
  const attemptInputRef = React.useRef<HTMLTextAreaElement>(null);
  const captureInputRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  React.useEffect(() => {
    if (initialClip) setCaptureText(initialClip);
  }, [initialClip]);

  const loadTriage = React.useCallback(async (silent = false, restart = false) => {
    const current = ++requestId.current;
    if (!silent) setLoading(true);
    try {
      const id = inDialog ? projectId : localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY) || undefined;
      const query = id ? "?" + new URLSearchParams({projectId: id}) : "";
      const res = await fetch("/api/review/triage" + query, {cache: "no-store"});
      if (!res.ok) throw new Error();
      const data = await res.json() as {triage: TriagePlan; totalConcepts: number};
      if (current !== requestId.current) return;
      let saved: unknown;
      try { if (!restart) saved = JSON.parse(localStorage.getItem(reviewKey(id)) ?? "null"); } catch { /* Start fresh. */ }
      setScope(id);
      setTriage(data.triage);
      setBatch(resumeBatch(data.triage, saved));
      setFinished(false);
      if (restart) setLastFireNotice(null);
      setFailure("");
      setTotalConcepts(data.totalConcepts);
    } catch {
      if (current === requestId.current) setFailure("Could not load review questions.");
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [projectId, inDialog]);

  React.useEffect(() => {
    if (!triage || loading) return;
    try {
      if (batch.remaining.length) localStorage.setItem(reviewKey(scope), JSON.stringify(batch));
      else localStorage.removeItem(reviewKey(scope));
      notifyProgress();
    } catch { setFailure("This device could not save review progress."); }
  }, [batch, scope, loading, triage]);

  const [captureFilter, setCaptureFilter] = React.useState<"inbox" | "promoted">("inbox");
  const captureReqSeqRef = React.useRef(0);
  const captureAbortRef = React.useRef<AbortController | null>(null);

  const loadCaptures = React.useCallback(async (status: "inbox" | "promoted" = captureFilter) => {
    captureAbortRef.current?.abort();
    const controller = new AbortController();
    captureAbortRef.current = controller;
    const seq = ++captureReqSeqRef.current;
    try {
      const res = await fetch(`/api/captures?status=${status}`, { signal: controller.signal });
      if (!res.ok) return;
      const data = (await res.json()) as { captures?: CaptureItem[] };
      if (seq === captureReqSeqRef.current && !controller.signal.aborted && Array.isArray(data.captures)) {
        setCaptures(data.captures);
      }
    } catch {
      // ignore abort or transient errors
    }
  }, [captureFilter]);

  React.useEffect(() => () => captureAbortRef.current?.abort(), []);

  React.useEffect(() => {
    void loadTriage(false);
    void loadCaptures();
  }, [loadTriage, loadCaptures]);

  const { isDesktop, isMacDesktop } = useDesktopPlatform();
  const modifier = isMacDesktop || (!isDesktop && typeof navigator !== "undefined" && /Mac/.test(navigator.platform)) ? "⌘" : "Ctrl+";
  const nativeWindow = isDesktop && !inDialog;

  // Refresh quietly when the warm Electron popover is re-focused.
  React.useEffect(() => {
    if (!nativeWindow) return;
    const onFocus = () => {
      if (!grading) void loadTriage(true);
      void loadCaptures();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [nativeWindow, loadTriage, loadCaptures, grading]);

  const currentTarget = triage?.targets.find(t => t.conceptId === batch.remaining[0]);
  React.useEffect(() => {
    setContextRevealed(false);
  }, [currentTarget?.conceptId]);
  const blindActive = blindRecall && !revealed && !contextRevealed;

  const implementation = currentTarget && isImplementationPrompt(currentTarget.prompt.question, currentTarget.label);
  const mode = batch.mode ?? (implementation ? "code" : "prose");

  const fireNotice = lastFireNotice && (
    <span role="status" className="inline-flex items-center gap-1 rounded-full bg-ok/10 px-2 py-0.5 text-[11px] text-ink">
      <CheckCircle2 className="size-3 text-ok" aria-hidden />FIRe · {lastFireNotice}
    </span>
  );

  const openWorkspace = React.useCallback(
    async (prompt?: string, afterHandoff?: () => Promise<void>) => {
      const desktop = (window as unknown as {
        mellonDesktop?: { focusMainWindow?: (p?: string) => Promise<boolean> };
      }).mellonDesktop;
      const navigate = !onOpenInWorkspace && !desktop?.focusMainWindow;
      try {
        if (onOpenInWorkspace) {
          if (!onOpenInWorkspace(prompt)) {
            toast.error("Wait for the current turn to finish.");
            return;
          }
        } else if (desktop?.focusMainWindow) {
          if (!await desktop.focusMainWindow(prompt)) {
            toast.error("Workspace is unavailable. Try again when it finishes loading.");
            return;
          }
        } else if (prompt) {
          sessionStorage.setItem("mellon-prompt-handoff", prompt);
        }
      } catch {
        toast.error("Could not open the workspace.");
        return;
      }
      await afterHandoff?.();
      if (navigate) window.location.href = "/";
    },
    [onOpenInWorkspace],
  );

  const handleGrade = React.useCallback(
    async (rating: FsrsRating) => {
      if (!currentTarget || grading) return;
      setGrading(true);
      setFailure("");
      ++requestId.current;
      try {
        const res = await fetch("/api/review/grade", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conceptId: currentTarget.conceptId, projectId: scope,
            rating,
            confidence,
            note: attempt.trim().slice(0, 300) || undefined,
            usedHint: usedHint || undefined,
          }),
        });
        if (!res.ok) {
          setFailure("Could not save your grade. Try again.");
          return;
        }
        const data = (await res.json()) as {
          nextReview?:typeof nextReview;
          triage?: TriagePlan;
          knockedOutIds?: string[];
          graph?: KnowledgeGraphData;
        };
        if (data.graph) {
          broadcastKnowledgeGraphUpdate(data.graph);
        }
        if (!data.triage) throw new Error();
        const next = afterGrade(data.triage, batch);
        setBatch(next);
        setTriage(data.triage);
        if (!next.remaining.length) recordLearning(["reviews"]);
        setNextReview(data.nextReview);
        setFinished(!next.remaining.length);
        const ko = data.knockedOutIds?.length ?? 0;
        if (ko > 0) {
          setLastFireNotice(
            `${ko} prerequisite${ko === 1 ? "" : "s"} refreshed`,
          );
        } else {
          setLastFireNotice(null);
        }

      } catch {
        setFailure("Could not save your grade. Try again.");
      } finally {
        setGrading(false);
      }
    },
    [currentTarget, grading, confidence, attempt, scope, batch],
  );

  React.useEffect(() => {
    if (tab === "drill" && !revealed && currentTarget) {
      attemptInputRef.current?.focus();
    } else if (tab === "capture") {
      captureInputRef.current?.focus();
    }
  }, [tab, revealed, currentTarget]);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || event.repeat || event.shiftKey || event.altKey) return;
      if (event.target instanceof HTMLElement && (event.target.closest("select,[role=textbox]") ||
          (event.key === "Enter" && event.target.closest("button,a")))) return;
      const dialogs = document.querySelectorAll('[role="dialog"],dialog[open]');
      if (dialogs.length && !dialogs[dialogs.length - 1].contains(surface.current)) return;
      if (inDialog && event.target instanceof Node && event.target !== document.body &&
          !surface.current?.closest('[role="dialog"]')?.contains(event.target)) return;
      const mod = event.metaKey || event.ctrlKey;
      const editable = isEditableElement(event.target);

      if (nativeWindow && event.key === "Escape") {
        event.preventDefault();
        window.close();
        return;
      }

      if (mod && event.key === "1") {
        event.preventDefault();
        setTab("drill");
        return;
      }
      if (mod && event.key === "2") {
        event.preventDefault();
        setTab("capture");
        return;
      }

      if (tab !== "drill" || !currentTarget || loading) return;

      if (mod && event.key.toLowerCase() === "o") {
        event.preventDefault();
        openWorkspace(workspacePromptForDrill(currentTarget));
        return;
      }

      if (mod && event.key === "Enter" && !revealed) {
        event.preventDefault();
        setRevealed(true);
        return;
      }
      if (mod || editable) return;
      if (!revealed) {
        if (event.key === "Enter" && mode === "prose") {
          event.preventDefault();
          setRevealed(true);
          return;
        }
        if (["1", "2", "3", "4"].includes(event.key)) {
          event.preventDefault();
          setConfidence(Number(event.key) as 1 | 2 | 3 | 4);
          return;
        }
      } else {
        if (["1", "2", "3", "4"].includes(event.key)) {
          event.preventDefault();
          const option = surface.current?.querySelector<HTMLButtonElement>(`[data-review-rating="${event.key}"]`);
          option?.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inDialog, nativeWindow, mode, tab, currentTarget, loading, revealed, openWorkspace, setConfidence, setRevealed]);

  const handleSaveCapture = async (e?: React.FormEvent) => {
    e?.preventDefault();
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

  const [promoting, setPromoting] = React.useState(false);
  const handlePromoteCapture = async (item: CaptureItem) => {
    const sourceLines = [
      item.sourceTitle?.trim() ? `Source: ${item.sourceTitle.trim()}` : null,
      item.sourceUrl?.trim() ? `URL: ${item.sourceUrl.trim()}` : null,
    ].filter(Boolean);
    const sourceBlock = sourceLines.length > 0 ? `\n${sourceLines.join("\n")}` : "";
    const prompt = `/explain Help me truly understand this captured snippet from first principles (don't give the full answer away upfront):${sourceBlock}\n\n${item.text}`;
    setPromoting(true);
    try {
      await openWorkspace(prompt, async () => {
        if (item.status === "promoted") return;
        try {
          const res = await fetch("/api/captures", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: item.id, status: "promoted" }),
          });
          if (!res.ok) throw new Error("Failed to update capture status");
          setCaptures((current) => current.filter((capture) => capture.id !== item.id));
        } catch {
          toast.error("Sent to tutor, but could not move capture to Studied.");
        }
      });
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div ref={surface}
      className={cn(
        "flex h-full flex-col bg-panel text-ink",
        !compact && "mx-auto max-w-[620px] rounded-xl border border-line",
      )}
    >
      <header
        className={cn(
          "flex shrink-0 items-center justify-between gap-2 border-b border-line px-3.5 py-2",
          inDialog && "pr-10",
          nativeWindow && "app-drag-region",
        )}
      >
        <div
          role="tablist"
          aria-label="Micro-drill mode"
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-line bg-canvas p-0.5 text-[11.5px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "drill"}
            onClick={() => setTab("drill")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2 py-1 transition-colors",
              tab === "drill"
                ? "bg-panel-2 font-medium text-ink"
                : "text-dim hover:text-ink",
            )}
          >
            <Brain className="h-3 w-3 text-brand" aria-hidden />
            <span>Drill</span>
            {triage && (
              <span className="text-[10px] tabular-nums text-ink">
                {triage.totalDue} due
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "capture"}
            onClick={() => setTab("capture")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2 py-1 transition-colors",
              tab === "capture"
                ? "bg-panel-2 font-medium text-ink"
                : "text-dim hover:text-ink",
            )}
          >
            <Inbox className="h-3 w-3 text-brand" aria-hidden />
            <span>Capture</span>
            {captures.length > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-dim">
                {captures.length}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {tab === "drill" && currentTarget && !loading && (
            <>
              <span className="hidden text-xs tabular-nums text-dim sm:inline">{batch.size - batch.remaining.length + 1} of {batch.size}</span>
              {onPause && <button type="button" className="rounded-md px-2 py-1 text-xs hover:bg-panel-2" onClick={onPause} disabled={grading}>Pause</button>}
            </>
          )}
          {!inDialog && (
            <>
              <button
                type="button"
                aria-label="Open workspace"
                onClick={() => openWorkspace()}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11.5px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              >
                <span className="hidden min-[440px]:inline">Workspace</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
              </button>
              {nativeWindow && (
                <button
                  type="button"
                  aria-label="Close window"
                  aria-keyshortcuts="Escape"
                  onClick={() => window.close()}
                  className="rounded p-1 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {tab === "drill" ? (
        <>
          <div
            key={currentTarget?.conceptId}
            className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-3 [overflow-wrap:anywhere] [scrollbar-width:thin]"
          >
            {failure && <p role="alert" className="mb-2 text-xs text-danger">{failure}
              <button type="button" onClick={() => void loadTriage()} className="ml-2 underline">Reload queue</button>
            </p>}
            {loading ? (
              <div className="py-8 text-center text-xs text-dim">Loading questions…</div>
            ) : currentTarget ? (
              <div className="flex grow flex-col gap-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {implementation && <span className="inline-flex items-center gap-1 rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-medium text-brand"><Code2 className="size-3" aria-hidden />Implementation</span>}
                  {blindActive ? (
                    <>
                      <span className="inline-flex items-center gap-1 rounded border border-line bg-panel-2 px-1.5 py-0.5 text-[11px] font-medium text-dim">
                        <EyeOff className="size-3" aria-hidden />
                        Blind recall
                      </span>
                      <button
                        type="button"
                        onClick={() => setContextRevealed(true)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-dim underline-offset-2 transition-colors hover:text-ink hover:underline"
                      >
                        <Eye className="size-3" aria-hidden />
                        Reveal context
                      </button>
                    </>
                  ) : (
                    <span className="text-[12px] font-semibold tracking-tight text-brand">
                      {currentTarget.label}
                    </span>
                  )}
                  {fireNotice}
                  <span className="ml-auto text-xs text-dim sm:hidden">{batch.size - batch.remaining.length + 1} of {batch.size}</span>
                </div>

                <p className="text-[15px] font-medium leading-snug text-ink">
                  {currentTarget.prompt.question}
                </p>

                {revealed ? (
                  <div className="space-y-2" role="status">
                    {attempt.trim() && (mode === "code" || attempt.includes("\n") ? (
                      <div className="overflow-hidden rounded-md border border-line bg-canvas">
                        <p className="border-b border-line bg-panel-2/50 px-3 py-1.5 text-xs font-medium text-dim">Your sketch</p>
                        <pre tabIndex={0} className="max-h-40 overflow-auto px-3 py-2 font-mono text-[13px] leading-5 [tab-size:2]">{attempt}</pre>
                      </div>
                    ) : (
                      <p className="text-[13px] text-dim"><span className="font-medium text-ink">You: </span>{attempt}</p>
                    ))}
                    <div className="rounded-md border border-brand/25 bg-brand-soft/30 px-3 py-2">
                      <p className="mb-1 text-xs font-medium text-brand">Expected invariant</p>
                      <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
                        {currentTarget.prompt.expectedInvariant ||
                          currentTarget.summary ||
                          "Check whether your answer explained both the invariant and a concrete failure case."}
                      </p>
                    </div>
                    <p className="text-xs text-dim">
                      Press 1–4 to choose a rating, then Enter to save. A transfer check needs a new example.
                      {usedHint && " Hint used — passing schedules a sooner unaided check."}
                    </p>
                  </div>
                ) : (
                  <DrillEditor
                    inputRef={attemptInputRef}
                    mode={mode}
                    modifier={modifier}
                    hint={currentTarget.prompt.hint}
                    hideHint={blindActive}
                    attempt={attempt}
                    onHintOpen={() =>
                      setBatch(prev => (prev.usedHint ? prev : { ...prev, usedHint: true }))
                    }
                    onModeChange={next => setBatch(prev => ({ ...prev, mode: next }))}
                    onChange={text => setBatch(prev => ({ ...prev, attempt: text }))}
                    onReveal={() => setRevealed(true)}
                  />
                )}
              </div>
            ) : finished && triage?.totalDue ? (
              <div className="space-y-3 text-sm">
                {fireNotice}
                <p>Batch complete. {triage.totalDue} still due. {nextReview && `Next up now: ${nextReview.label}`}</p>
                <Button variant="outline" onClick={() => void loadTriage(false, true)}>Start next batch</Button>
              </div>
            ) : failure ? null : (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-canvas/40 px-5 py-7 text-center">
                {fireNotice}
                <CheckCircle2 className="h-6 w-6 text-ok" />
                <p className="mt-2 text-[13.5px] font-semibold text-ink">
                  {totalConcepts === 0 ? "No concepts tracked yet" : "All caught up"}
                </p>
                <p className="mt-0.5 text-[11.5px] text-dim">
                  {totalConcepts === 0
                    ? "Launch a Crucible pack or study a file to seed your Knowledge Graph."
                    : finished && nextReview?.dueAt ? `Next: ${nextReview.label} · ${new Date(nextReview.dueAt).toLocaleString()}` : "No more questions are due right now."}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3 h-7 text-xs"
                  onClick={() => openWorkspace()}
                >
                  Open Mellon
                </Button>
              </div>
            )}
          </div>

          {currentTarget && !loading && (
            <footer className="shrink-0 border-t border-line bg-canvas/60 px-3.5 py-2">
              {!revealed ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className="inline-flex items-center gap-1"
                    role="group"
                    aria-label="Confidence before reveal"
                  >
                    {CONFIDENCE_OPTIONS.map((opt) => (
                      <button
                        key={opt.level}
                        type="button"
                        aria-pressed={confidence === opt.level}
                        onClick={() => setConfidence(opt.level)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] transition-colors",
                          confidence === opt.level
                            ? "bg-brand-soft font-medium text-ink"
                            : "text-dim hover:bg-panel-2 hover:text-ink",
                        )}
                      >
                        <Kbd
                          className={cn(
                            confidence === opt.level && "border-brand/40 text-brand",
                          )}
                        >
                          {opt.level}
                        </Kbd>{" "}
                        <span>
                          {opt.label}
                          {opt.suffix && <span className="sr-only">{opt.suffix}</span>}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        openWorkspace(workspacePromptForDrill(currentTarget))
                      }
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                    >
                      {implementation && <Code2 className="size-3.5" aria-hidden />}
                      <span>{implementation ? "Open in /code" : "Deep quiz"}</span>
                      <Kbd className="hidden sm:inline-flex">{modifier}O</Kbd>
                    </button>
                    <button
                      type="button"
                      aria-label="Reveal invariant"
                      onClick={() => setRevealed(true)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-brand/40 bg-brand-soft px-2.5 py-1 text-[11.5px] font-medium text-ink transition-colors hover:bg-brand-soft/80"
                    >
                      <span>Reveal</span>
                      <Kbd className="border-brand/30 text-brand">
                        {mode === "code" && modifier}
                        <CornerDownLeft className="h-2.5 w-2.5" aria-hidden />
                      </Kbd>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-1.5">
                  {FSRS_RATING_OPTIONS.map((opt) => (
                    <button
                      key={opt.rating}
                      data-review-rating={opt.rating}
                      type="button"
                      disabled={grading}
                      onClick={() => void handleGrade(opt.rating)}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1.5 text-[12px] font-medium text-ink transition-colors disabled:opacity-50",
                        opt.rating === 1 && "hover:border-danger/50 hover:bg-danger/10",
                        opt.rating === 2 && "hover:border-brand/50 hover:bg-panel-2",
                        opt.rating === 3 && "hover:border-brand/60 hover:bg-brand-soft/50",
                        opt.rating === 4 && "hover:border-ok/60 hover:bg-ok/10",
                      )}
                    >
                      <Kbd>{opt.rating}</Kbd>
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </footer>
          )}
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3.5 py-3">
          <form onSubmit={(e) => void handleSaveCapture(e)} className="space-y-2">
            <label className="grid gap-1 text-xs text-dim">Snippet to capture
            <Textarea
              ref={captureInputRef}
              value={captureText}
              onChange={(e) => setCaptureText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleSaveCapture();
                }
              }}
              aria-label="Snippet to capture"
              placeholder="Paste an error, example or question"
              className="min-h-[72px] resize-none border-line bg-canvas text-[12px] text-ink"
            />
            </label>
            <div className="flex items-end gap-1.5">
              <label className="grid flex-1 gap-1 text-xs text-dim">Source (optional)
              <Input
                value={captureSource}
                onChange={(e) => setCaptureSource(e.target.value)}
                aria-label="Source label"
                placeholder="Paper or section"
                className="h-7 flex-1 border-line bg-canvas text-[11.5px] text-ink"
              />
              </label>
              <Button
                type="submit"
                size="xs"
                variant="outline"
                disabled={!captureText.trim() || savingCapture}
                className="h-7 border-brand/40 bg-brand-soft px-2.5 text-ink hover:bg-brand-soft/80"
              >
                <Send className="h-3 w-3" aria-hidden />
                Save
              </Button>
            </div>
          </form>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="inline-flex items-center rounded-md border border-line bg-canvas p-0.5 text-[11px]">
              <button
                type="button"
                aria-pressed={captureFilter === "inbox"}
                onClick={() => {
                  setCaptures([]);
                  setCaptureFilter("inbox");
                }}
                className={cn(
                  "rounded px-2 py-0.5 transition-colors",
                  captureFilter === "inbox" ? "bg-panel-2 font-medium text-ink" : "text-dim hover:text-ink",
                )}
              >
                Inbox
              </button>
              <button
                type="button"
                aria-pressed={captureFilter === "promoted"}
                onClick={() => {
                  setCaptures([]);
                  setCaptureFilter("promoted");
                }}
                className={cn(
                  "rounded px-2 py-0.5 transition-colors",
                  captureFilter === "promoted" ? "bg-panel-2 font-medium text-ink" : "text-dim hover:text-ink",
                )}
              >
                Studied
              </button>
            </div>
            <span className="text-[10.5px] text-dim">
              {captureFilter === "inbox"
                ? "Study sends text + source to tutor and moves item to Studied."
                : "Previously studied captures (source metadata preserved)."}
            </span>
          </div>

          <div className="space-y-1.5">
            {captures.length === 0 ? (
              <p className="rounded-md border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-dim">
                {captureFilter === "inbox" ? (
                  <>Inbox empty. Press <Kbd>⌘⇧C</Kbd> anywhere in Electron to capture clipboard snippets.</>
                ) : (
                  "No studied captures yet."
                )}
              </p>
            ) : (
              captures.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-line bg-canvas/70 px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 whitespace-pre-wrap text-[12px] text-ink">
                      {item.text}
                    </p>
                    <span className="font-mono text-[10px] text-dim">
                      {item.sourceTitle || new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      title={
                        captureFilter === "inbox"
                          ? "Send snippet and source to tutor and move to Studied"
                          : "Send snippet and source to tutor again"
                      }
                      disabled={promoting}
                      onClick={() => void handlePromoteCapture(item)}
                    >
                      {captureFilter === "inbox" ? "Study" : "Study again"}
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
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
