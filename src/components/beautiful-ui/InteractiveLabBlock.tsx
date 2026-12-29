"use client";

import { ShareLab } from "./ShareLab";
import { recordLearning } from "@/lib/learning-insights";
import * as React from "react";
import {
  CheckCircle2,
  Code2,
  Copy,
  Lightbulb,
  Play,
  RotateCcw,
  Send,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { loadLabDraft, saveLabDraft, type LabDraftState } from "@/lib/preferences-sync";
import { cn } from "@/lib/utils";
import {
  assembleHumanTodoCode,
  buildRefereeIframeDocument,
  emitLabSubmission,
  extractHumanTodoSegments,
  getLabHintState,
  type CrucibleLabSpec,
  type RefereeCheckResult,
} from "@/lib/interactive-labs";

export function HumanTodoLab({
  language,
  codeText,
}: {
  language: string;
  codeText: string;
}) {
  const segments = React.useMemo(() => extractHumanTodoSegments(codeText), [codeText]);
  const initialAnswers = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const seg of segments) {
      if (seg.kind === "todo" && seg.initialValue) {
        map[seg.id] = seg.initialValue;
      }
    }
    return map;
  }, [segments]);

  const [answers, setAnswers] = React.useState<Record<string, string>>(initialAnswers);
  React.useEffect(() => {
    setAnswers((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [id, val] of Object.entries(initialAnswers)) {
        if (!(id in next)) {
          next[id] = val;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [initialAnswers]);
  const todoSegments = React.useMemo(
    () => segments.filter((s) => s.kind === "todo"),
    [segments],
  );
  const todoCount = todoSegments.length;
  const filledCount = React.useMemo(
    () =>
      todoSegments.filter((s) => {
        const val = (answers[s.id] ?? "").trim();
        return val.length > 0 && val !== s.initialValue.trim();
      }).length,
    [todoSegments, answers],
  );

  const assembled = React.useMemo(
    () => assembleHumanTodoCode(segments, answers),
    [segments, answers],
  );

  const handleCopy = () => {
    navigator.clipboard.writeText(assembled).then(
      () => toast.success("Copied completed snippet"),
      () => toast.error("Could not copy code"),
    );
  };

  const handleSubmitToTutor = () => {
    const prompt = `Here is my completed implementation for the TODO(human) block(s). Critique my invariants and edge cases before showing any alternative:\n\n\`\`\`${language || ""}\n${assembled}\n\`\`\``;
    const sent = emitLabSubmission(prompt);
    if (!sent) {
      navigator.clipboard.writeText(prompt).catch(() => {});
      toast.success("Copied attempt to clipboard — paste into composer");
    } else {
      toast.success("Loaded into composer");
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-brand/30 bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel-2/70 px-3 py-1.5">
        <div className="flex items-center gap-2">
          <Code2 className="h-3.5 w-3.5 text-brand" />
          <span className="font-mono text-[11px] font-semibold text-ink">
            Active Fill-In ({language || "code"})
          </span>
          <span className="rounded border border-brand/30 bg-brand-soft px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink">
            {filledCount}/{todoCount} edited
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAnswers(initialAnswers)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim hover:bg-panel-2 hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim hover:bg-panel-2 hover:text-ink"
          >
            <Copy className="h-3 w-3" />
            Copy
          </button>
          <Button type="button" size="xs" variant="accent" onClick={handleSubmitToTutor}>
            <Send className="h-3 w-3" />
            Submit to tutor
          </Button>
        </div>
      </div>

      <div className="space-y-1.5 bg-canvas p-3 font-mono text-[12px] leading-relaxed">
        {segments.map((seg) =>
          seg.kind === "static" ? (
            <pre key={seg.id} className="overflow-x-auto whitespace-pre text-ink/90">
              <code>{seg.text}</code>
            </pre>
          ) : (
            <div
              key={seg.id}
              className="rounded-lg border border-brand/40 bg-brand-soft/25 p-2"
            >
              <div className="mb-1 flex items-center justify-between text-[10.5px] text-brand">
                <span>TODO(human): {seg.hint}</span>
                <span className="text-dim">L{seg.lineNumber}</span>
              </div>
              <Textarea
                value={answers[seg.id] ?? ""}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [seg.id]: e.target.value }))
                }
                rows={3}
                aria-label={`Fill in TODO(human): ${seg.hint}`}
                placeholder={`Write your logic here (${seg.hint})…`}
                className="min-h-[68px] resize-y border-line bg-panel px-2.5 py-1.5 font-mono text-[12px] text-ink"
              />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

const pythonKeywords = new Set("and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield match case".split(" "));
const scriptKeywords = new Set("abstract as async await break case catch class const continue default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of private protected public readonly return static super switch this throw true try type typeof undefined var void while yield".split(" "));

function highlightCode(code: string, python: boolean) {
  const keywords = python ? pythonKeywords : scriptKeywords;
  const tokens = python
    ? /#[^\n]*|"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|\b\d[\d_]*(?:\.\d+)?|\w+/g
    : /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|`(?:\\.|[^`\\])*`?|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|\b\d[\d_]*(?:\.\d+)?|[\w$]+/g;
  const parts: React.ReactNode[] = [];
  let offset = 0;
  for (const match of code.matchAll(tokens)) {
    const token = match[0];
    let color: string;
    if (keywords.has(token)) color = "text-brand";
    else if (/^[#/]/.test(token)) color = "text-dim";
    else if (/^["'`]/.test(token)) color = "text-ok";
    else if (/^\d/.test(token)) color = "text-danger";
    else continue;
    parts.push(code.slice(offset, match.index), <span key={match.index} className={color}>{token}</span>);
    offset = match.index + token.length;
  }
  parts.push(code.slice(offset), "\n");
  return parts;
}

function indentSelection(editor: HTMLTextAreaElement, width: number, outdent: boolean) {
  const { value, selectionStart: start, selectionEnd: end, selectionDirection } = editor;
  const indent = " ".repeat(width);
  if (!outdent && start === end) {
    editor.setRangeText(indent, start, end, "end");
    return;
  }

  const first = value.slice(0, start).lastIndexOf("\n") + 1;
  // A selection ending at column zero excludes that last line.
  const last = end > start && value[end - 1] === "\n" ? end - 1 : end;
  const newline = value.indexOf("\n", last);
  const limit = newline === -1 ? value.length : newline;
  let firstDelta = 0;
  const replacement = value.slice(first, limit).split("\n").map((line, index) => {
    const next = outdent ? line.replace(/^\t|^ +/, (spaces) => spaces.slice(width)) : indent + line;
    if (index === 0) firstDelta = next.length - line.length;
    return next;
  }).join("\n");
  editor.setRangeText(replacement, first, limit);
  editor.setSelectionRange(
    Math.max(first, start + firstDelta),
    Math.max(first, end + replacement.length - (limit - first)),
    selectionDirection,
  );
}

function LabEditor({ code, python, onChange, onRun }: {
  code: string;
  python: boolean;
  onChange: (code: string) => void;
  onRun: () => void;
}) {
  const gutter = React.useRef<HTMLDivElement>(null);
  const highlight = React.useRef<HTMLPreElement>(null);
  const width = python ? 4 : 2;
  const highlighted = React.useMemo(() => highlightCode(code, python), [code, python]);
  const count = code.split("\n").length;
  const numbers = React.useMemo(() => Array.from({ length: count }, (_, i) => i + 1).join("\n"), [count]);
  const layer = "m-0 block w-full border-0 p-3 font-mono leading-5 tracking-normal";
  // Override global pre wrapping and font-size preferences on both layers.
  const metrics = { whiteSpace: "pre", fontSize: "12px", tabSize: width, fontVariantLigatures: "none" } as const;
  return (
    <div
      className="flex min-h-[260px] h-80 resize-y overflow-hidden rounded-lg border border-line bg-panel font-mono text-[12px] leading-5 text-ink focus-within:border-brand forced-colors:focus-within:[border-color:Highlight]"
      style={{ tabSize: width, fontVariantLigatures: "none" }}
    >
      <div aria-hidden className="pointer-events-none shrink-0 select-none overflow-hidden border-r border-line bg-panel-2/50 text-dim">
        <div ref={gutter} className="min-w-9 whitespace-pre px-2 py-3 text-right">{numbers}</div>
      </div>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <pre ref={highlight} style={metrics} aria-hidden className={cn(layer, "pointer-events-none absolute inset-0 select-none")}>{highlighted}</pre>
        <textarea
          value={code}
          aria-label="Crucible implementation editor"
          aria-description="Tab indents, Shift+Tab outdents. Press Escape to leave the editor."
          aria-keyshortcuts="Meta+Enter Control+Enter"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          style={metrics}
          className={cn(layer, "relative h-full resize-none overflow-auto bg-transparent text-transparent caret-ink outline-hidden selection:bg-brand/25 forced-colors:text-ink")}
          onChange={(event) => onChange(event.target.value)}
          onScroll={({ currentTarget }) => {
            const { scrollLeft, scrollTop } = currentTarget;
            if (highlight.current) highlight.current.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
            if (gutter.current) gutter.current.style.transform = `translateY(${-scrollTop}px)`;
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              event.stopPropagation();
              event.currentTarget.blur();
            } else if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              if (!event.repeat) onRun();
            } else if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) {
              event.preventDefault();
              indentSelection(event.currentTarget, width, event.shiftKey);
              onChange(event.currentTarget.value);
            }
          }}
        />
      </div>
    </div>
  );
}

export const LabTurnContext = React.createContext<string | null>(null);

type LabProps = {
  spec: CrucibleLabSpec;
  labId?: string;
  projectPath?: string;
  onSendToTutor?: (prompt: string) => void;
};

export function CrucibleRefereeLab(props: LabProps) {
  const { spec, labId, projectPath } = props;
  const turnId = React.useContext(LabTurnContext);
  const draftKey = JSON.stringify(labId
    ? ["pack", projectPath ?? null, labId, spec.language]
    : ["inline", turnId, spec.language, spec.title]);
  const key = JSON.stringify([draftKey, projectPath, spec.language, spec.starterCode, spec.harnessCode]);
  return <LabSession key={key} {...props} draftKey={draftKey} />;
}

function LabSession({ spec, projectPath, draftKey, onSendToTutor }: LabProps & { draftKey: string }) {
  const [draft, setDraft] = React.useState<LabDraftState | null>(null);
  const [saved, setSaved] = React.useState<LabDraftState | null>(null);
  const [legacyDraft, setLegacyDraft] = React.useState<LabDraftState | null>(null);
  const [restored, setRestored] = React.useState<LabDraftState | null>(null);
  const initial = React.useMemo(() => ({
    code: spec.starterCode,
    generation: 0,
    failedAttempts: 0,
    revealedHintCount: 0,
    updatedAt: "",
  }), [spec.starterCode]);
  const { code, generation, failedAttempts, revealedHintCount } = draft ?? initial;

  const updateDraft = React.useCallback((change: (current: LabDraftState) => Partial<LabDraftState>) => {
    const updatedAt = new Date().toISOString();
    setDraft((previous) => {
      const current = previous ?? initial;
      return { ...current, ...change(current), updatedAt };
    });
  }, [initial]);

  const pending = React.useRef<LabDraftState | null>(null);
  React.useEffect(() => {
    if (!draft || saved === draft) return;
    pending.current = draft;
    const timer = window.setTimeout(() => {
      if (pending.current !== draft) return;
      saveLabDraft(draftKey, draft);
      pending.current = null;
      setSaved(draft);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [draft, draftKey, saved]);

  React.useLayoutEffect(() => {
    // Restore after the outgoing session has flushed, even on a same-key project switch.
    const stored = loadLabDraft(draftKey);
    if (stored) {
      setRestored(stored);
      setDraft(stored);
      setSaved(stored);
    } else {
      // Old drafts had no project identity. Only import after an explicit choice.
      setLegacyDraft(loadLabDraft(spec.language + ":" + spec.title));
    }
    const flush = () => {
      if (pending.current) saveLabDraft(draftKey, pending.current);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [draftKey, spec.language, spec.title]);

  const [venvs, setVenvs] = React.useState<{ id: string; label: string }[]>([]);
  const [venvId, setVenvId] = React.useState("");
  React.useEffect(() => {
    if (spec.language !== "python" || !projectPath) return;
    const controller = new AbortController();
    void fetch(`/api/labs/venvs?projectPath=${encodeURIComponent(projectPath)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (!controller.signal.aborted && Array.isArray(data?.venvs)) setVenvs(data.venvs);
      })
      .catch(() => { /* System Python remains available without discovery. */ });
    return () => controller.abort();
  }, [projectPath, spec.language]);

  const [running, setRunning] = React.useState(false);
  const [runnerDoc, setRunnerDoc] = React.useState<{ runId: string; srcDoc: string } | null>(null);
  const [results, setResults] = React.useState<RefereeCheckResult[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [stdout, setStdout] = React.useState<string | null>(null);
  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const activeRunIdRef = React.useRef<string | null>(null);

  // Edits invalidate the active run. Only accepted responses reach this function.
  const complete = React.useCallback((checks: RefereeCheckResult[], failure: string | null, output: string | null = null) => {
    if (!draft?.runs?.length) recordLearning(["attempts"]);
    activeRunIdRef.current = null;
    setRunning(false);
    setRunnerDoc(null);
    setResults(checks);
    setError(failure);
    setStdout(output);
    const failed = Boolean(failure || !checks.length || checks.some(check => !check.passed));
    updateDraft(current => ({
      failedAttempts: current.failedAttempts + Number(failed),
      runs: [{ code: current.code, generation: current.generation, results: checks, error: failure, stdout: output },
        ...(current.runs ?? []).slice(0, 1)],
    }));
  }, [updateDraft, draft?.runs?.length]);

  const isPython = spec.language === "python";
  const langBadge = isPython ? "python" : spec.language === "typescript" ? "ts" : "js";
  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  React.useEffect(() => {
    if (!runnerDoc) return;
    const activeRunId = runnerDoc.runId;
    const timeout = window.setTimeout(() => {
      if (activeRunIdRef.current !== activeRunId) return;
      complete([], "Execution timed out after 2 seconds (possible infinite loop).");
    }, 2000);

    const onMessage = (event: MessageEvent) => {
      if (activeRunIdRef.current !== activeRunId || event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as
        | {
            type?: string;
            runId?: string;
            ok?: boolean;
            results?: RefereeCheckResult[];
            error?: string;
          }
        | undefined;
      if (!data || data.type !== "mellon-referee-result" || data.runId !== activeRunId) return;
      window.clearTimeout(timeout);
      complete(data.error || !Array.isArray(data.results) ? [] : data.results, data.error || null);
    };

    window.addEventListener("message", onMessage);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
    };
  }, [runnerDoc, complete]);

  // Ignore late worker messages and HTTP responses after an edit.
  const invalidateRun = () => {
    activeRunIdRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunnerDoc(null);
    setRunning(false);
    setResults([]);
    setError(null);
    setStdout(null);
  };

  const runAdversary = () => {
    if (running) return;
    setResults([]);
    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    abortRef.current?.abort();
    abortRef.current = null;
    activeRunIdRef.current = runId;
    updateDraft((d) => ({ generation: d.generation + 1 }));
    setRunning(true);
    setError(null);
    setStdout(null);

    if (isPython) {
      const controller = new AbortController();
      abortRef.current = controller;
      void fetch("/api/labs/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: "python",
          learnerCode: code,
          ...(venvId && projectPath ? { projectPath, venvId } : {}),
          harnessCode: spec.harnessCode,
        }),
        signal: controller.signal,
      })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            results?: RefereeCheckResult[];
            error?: string;
            stdout?: string;
          };
          if (activeRunIdRef.current !== runId) return;
          const failure = data.error || (!res.ok ? `Python referee request failed (${res.status}).` : null);
          complete(failure || !Array.isArray(data.results) ? [] : data.results, failure, data.stdout || null);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (activeRunIdRef.current !== runId) return;
          complete([], err instanceof Error ? err.message : "Failed to reach local Python referee.");
        });
      return;
    }

    setRunnerDoc({
      runId,
      srcDoc: buildRefereeIframeDocument(runId, code, spec.harnessCode),
    });
  };

  const passedCount = results.filter((r) => r.passed).length;
  const allPassed = !error && !running && results.length > 0 && passedCount === results.length;
  const hintState = getLabHintState(spec, failedAttempts);
  const revealedHints = hintState.availableHints.slice(0, revealedHintCount);
  const hasMoreHints = revealedHintCount < hintState.availableHints.length;

  const handleRequestHintFromTutor = () => {
    const failing = results
      .filter((r) => !r.passed)
      .map((r) => `- [KILL] ${r.name}: ${r.detail}`)
      .join("\n");
    const prompt = `Give me ONLY a single small nudge (Level 1 hint — do NOT give the full solution) for why my v${generation} failed after ${failedAttempts} failed attempt${failedAttempts === 1 ? "" : "s"}:\n\n\`\`\`${langBadge}\n${code}\n\`\`\`\n\nFailing checks:\n${failing || error || "(runtime error)"}`;
    if (onSendToTutor) {
      onSendToTutor(prompt);
      return;
    }
    const sent = emitLabSubmission(prompt);
    if (sent) toast.success("Loaded hint request into composer");
    else toast.error("Could not reach composer");
  };

  const handleSendAttempt = () => {
    const summary = results
      .map((r) => `- [${r.passed ? "PASS" : "KILL"}] ${r.name}: ${r.detail}`)
      .join("\n");
    const stdoutSection = stdout ? `\n\nCaptured stdout:\n\`\`\`\n${stdout}\n\`\`\`` : "";
    const prompt = `Here is my Crucible v${generation} implementation and sandboxed referee output:\n\n\`\`\`${langBadge}\n${code}\n\`\`\`\n\nReferee telemetry:\n${summary || error || "(not run yet)"}${stdoutSection}\n\nRespond as the Crucible adversary (or unmask in Phase 3 if all invariants survived).`;
    if (onSendToTutor) {
      onSendToTutor(prompt);
      return;
    }
    const sent = emitLabSubmission(prompt);
    if (sent) toast.success(`Loaded v${generation} into composer`);
    else toast.error("Could not reach composer");
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-brand/30 bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel-2/70 px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {!onSendToTutor && <span className="text-sm font-semibold text-ink">{spec.title}</span>}
          <span className="text-xs text-dim">
            {spec.language}
          </span>
          <span className="text-xs tabular-nums text-dim">
            {running ? "Run " + generation : draft?.runs?.[0]?.code === code ? "Tested in run " + draft.runs[0].generation : "Untested"}
          </span>
          <span role="status" className="text-xs font-medium text-ink">
            {results.length > 0 && (allPassed ? "All tests passed" : passedCount + " of " + results.length + " tests passed")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              invalidateRun();
              pending.current = null;
              saveLabDraft(draftKey, null);
              setDraft(null);
              setSaved(null);
              setRestored(null);
              setLegacyDraft(null);
            }}
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
            Reset
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={running || (!results.length && !error)}
            onClick={handleSendAttempt}
          >
            <Send className="h-3 w-3" />
            Send to tutor
          </Button>
          <Button
            type="button"
            size="xs"
            variant="accent"
            disabled={running}
            onClick={runAdversary}
          >
            <Play className="h-3 w-3" />
            {running ? "Testing…" : "Run tests"}
            <kbd className="hidden font-mono text-[10px] sm:inline">⌘/Ctrl+Enter</kbd>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 divide-y divide-line lg:grid-cols-[1.35fr_1fr] lg:divide-x lg:divide-y-0">
        <div className="min-w-0 bg-canvas p-3">
          {!draft && legacyDraft && (
            <Button size="sm" variant="outline" className="mb-2" onClick={() => {
              invalidateRun();
              setDraft(legacyDraft);
              setLegacyDraft(null);
            }}>
              Load draft from before project tracking
            </Button>
          )}
          <div className="mb-1.5 text-xs font-medium text-dim">Implementation</div>
          <LabEditor
            code={code}
            python={isPython}
            onChange={(value) => {
              invalidateRun();
              updateDraft(() => ({ code: value }));
            }}
            onRun={() => { if (!running) runAdversary(); }}
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-dim">
            {isPython && projectPath && venvs.length > 0 && (
              <select
                aria-label="Python environment"
                className="max-w-full rounded border border-line bg-panel px-1.5 py-1 text-ink"
                value={venvId}
                onChange={(event) => {
                  invalidateRun();
                  setVenvId(event.target.value);
                }}
                disabled={running}
              >
                <option value="">System Python 3</option>
                {venvs.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            )}
            {code !== spec.starterCode && (
              <span className="ml-auto">
                {draft === restored ? "Draft restored" : draft === saved ? "Draft saved" : "Saving…"}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2 bg-panel-2/25 p-3">
          <div className="text-xs font-medium text-dim">
            Test results
          </div>

          {spec.invariants && spec.invariants.length > 0 && (
            <div className="rounded-lg border border-line bg-canvas/70 px-2.5 py-2">
              <div className="text-xs font-medium text-dim">
                Requirements
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] leading-snug text-dim">
                {spec.invariants.map((inv, idx) => (
                  <li key={`${inv}-${idx}`}>{inv}</li>
                ))}
              </ul>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-danger/45 bg-danger/10 p-2.5 font-mono text-[11.5px] text-ink">
              <span className="font-semibold">Runtime error:</span> {error}
            </div>
          )}

          {results.length === 0 && !error ? null : (
            <div className="space-y-1.5">
              {results.map((r, idx) => (
                <div
                  key={`${r.name}-${idx}`}
                  className={cn(
                    "rounded-lg border px-2.5 py-2 text-[12px]",
                    r.passed
                      ? "border-ok/35 bg-ok/10"
                      : "border-danger/35 bg-danger/10",
                  )}
                >
                  <div className="flex items-center gap-1.5 font-medium text-ink">
                    {r.passed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-ok" aria-hidden />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-danger" aria-hidden />
                    )}
                    <span>{r.name}</span>
                  </div>
                  {r.detail && (
                    <p className="mt-1 pl-5 font-mono text-[11px] text-dim">{r.detail}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {stdout && (
            <div className="rounded-lg border border-line bg-canvas px-2.5 py-2">
              <div className="text-xs font-medium text-dim">
                Stdout
              </div>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-snug text-ink">
                {stdout}
              </pre>
            </div>
          )}

          {allPassed && <ShareLab failures={failedAttempts} checks={passedCount} />}
          {!allPassed && failedAttempts > 0 && (
            <div className="rounded-lg border border-line bg-canvas/80 px-2.5 py-2">
              {!hintState.unlocked ? (
                <div className="flex items-center gap-1.5 text-[11px] text-dim">
                  <Lightbulb className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                  <span>
                    Hints unlock after{" "}
                    <strong className="font-mono tabular-nums text-ink">
                      {hintState.attemptsRemaining}
                    </strong>{" "}
                    more failed {hintState.attemptsRemaining === 1 ? "try" : "tries"}.
                  </span>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-dim">
                      <Lightbulb className="h-3.5 w-3.5 text-brand" aria-hidden />
                      <span>
                        {hintState.noHintsMode
                          ? `Safety-net hints (${failedAttempts} failed tries)`
                          : "Progressive hints"}
                      </span>
                      {hintState.availableHints.length > 0 && (
                        <span className="tabular-nums text-ink">
                          {revealedHintCount}/{hintState.availableHints.length}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {hasMoreHints && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => updateDraft((d) => ({ revealedHintCount: d.revealedHintCount + 1 }))}
                        >
                          <Lightbulb className="h-3 w-3 text-brand" aria-hidden />
                          {revealedHintCount === 0 ? "Reveal hint" : "Next hint"}
                        </Button>
                      )}
                      {(!hasMoreHints || hintState.availableHints.length === 0) && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={handleRequestHintFromTutor}
                        >
                          <Send className="h-3 w-3" aria-hidden />
                          Ask tutor for nudge
                        </Button>
                      )}
                    </div>
                  </div>

                  {revealedHints.length > 0 && (
                    <ol className="space-y-1.5 pl-4 text-[11.5px] leading-snug text-ink list-decimal">
                      {revealedHints.map((hint, idx) => (
                        <li
                          key={`${idx}-${hint.slice(0, 20)}`}
                          className="rounded border border-brand/25 bg-brand-soft/20 px-2 py-1"
                        >
                          {hint}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {draft?.runs?.length ? (
        <details className="border-t border-line px-3 py-2 text-xs">
          <summary className="cursor-pointer py-1 font-medium">
            {draft.runs.length === 2 ? "Compare last two runs" : "View tested code"}
          </summary>
          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            {draft.runs.map(run => (
              <section key={run.generation} className="min-w-0 space-y-2">
                <h4 className="font-medium">Run {run.generation} {run.code === code ? "(matches editor)" : "(earlier code)"}</h4>
                <pre className="max-h-64 overflow-auto rounded-lg border border-line bg-canvas p-2">{run.code}</pre>
                {run.error && <pre className="whitespace-pre-wrap text-danger">{run.error}</pre>}
                {run.stdout && <pre className="whitespace-pre-wrap">{run.stdout}</pre>}
                {run.results.map((check, index) => <p key={index} className="break-words">
                  <strong>{check.passed ? "Passed" : "Failed"}</strong> {check.name} {check.detail}
                </p>)}
              </section>
            ))}
          </div>
        </details>
      ) : null}

      {runnerDoc && (
        <iframe
          ref={iframeRef}
          key={runnerDoc.runId}
          title="Sandboxed Crucible referee"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={runnerDoc.srcDoc}
          className="hidden"
        />
      )}
    </div>
  );
}
