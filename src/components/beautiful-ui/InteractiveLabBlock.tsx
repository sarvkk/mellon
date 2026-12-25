"use client";

import * as React from "react";
import {
  CheckCircle2,
  Code2,
  Copy,
  Flame,
  Lightbulb,
  Play,
  RotateCcw,
  Send,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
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

export function CrucibleRefereeLab({
  spec,
  onSendToTutor,
}: {
  spec: CrucibleLabSpec;
  onSendToTutor?: (prompt: string) => void;
}) {
  const [code, setCode] = React.useState(spec.starterCode);
  const [generation, setGeneration] = React.useState(0);
  const [running, setRunning] = React.useState(false);
  const [runnerDoc, setRunnerDoc] = React.useState<{ runId: string; srcDoc: string } | null>(null);
  const [results, setResults] = React.useState<RefereeCheckResult[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [stdout, setStdout] = React.useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = React.useState(0);
  const [revealedHintCount, setRevealedHintCount] = React.useState(0);
  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const activeRunIdRef = React.useRef<string | null>(null);

  const isPython = spec.language === "python";
  const langBadge = isPython ? "python" : spec.language === "typescript" ? "ts" : "js";
  const specKey = `${spec.title}\0${spec.language}\0${spec.starterCode}\0${spec.harnessCode}`;
  const prevSpecKeyRef = React.useRef(specKey);

  React.useEffect(() => {
    if (prevSpecKeyRef.current === specKey) return;
    prevSpecKeyRef.current = specKey;
    abortRef.current?.abort();
    abortRef.current = null;
    activeRunIdRef.current = null;
    setCode(spec.starterCode);
    setGeneration(0);
    setRunning(false);
    setRunnerDoc(null);
    setResults([]);
    setError(null);
    setStdout(null);
    setFailedAttempts(0);
    setRevealedHintCount(0);
  }, [specKey, spec.starterCode]);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  React.useEffect(() => {
    if (!runnerDoc) return;
    const activeRunId = runnerDoc.runId;
    const timeout = window.setTimeout(() => {
      setRunning(false);
      setError("Execution timed out after 2 seconds (possible infinite loop).");
      setFailedAttempts((n) => n + 1);
      setRunnerDoc(null);
    }, 2000);

    const onMessage = (event: MessageEvent) => {
      if (iframeRef.current && event.source !== iframeRef.current.contentWindow) return;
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
      setRunning(false);
      setRunnerDoc(null);
      if (data.error) {
        setError(data.error);
        setResults([]);
        setFailedAttempts((n) => n + 1);
      } else {
        const nextResults = Array.isArray(data.results) ? data.results : [];
        setError(null);
        setResults(nextResults);
        if (nextResults.length === 0 || nextResults.some((r) => !r.passed)) {
          setFailedAttempts((n) => n + 1);
        }
      }
    };

    window.addEventListener("message", onMessage);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
    };
  }, [runnerDoc]);

  const runAdversary = () => {
    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    abortRef.current?.abort();
    abortRef.current = null;
    activeRunIdRef.current = runId;
    setGeneration((g) => g + 1);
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
          setRunning(false);
          setStdout(typeof data.stdout === "string" && data.stdout ? data.stdout : null);
          if (!res.ok || data.error) {
            setError(data.error || `Python referee request failed (${res.status}).`);
            setResults([]);
            setFailedAttempts((n) => n + 1);
          } else {
            const nextResults = Array.isArray(data.results) ? data.results : [];
            setError(null);
            setResults(nextResults);
            if (nextResults.length === 0 || nextResults.some((r) => !r.passed)) {
              setFailedAttempts((n) => n + 1);
            }
          }
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (activeRunIdRef.current !== runId) return;
          setRunning(false);
          setError(err instanceof Error ? err.message : "Failed to reach local Python referee.");
          setResults([]);
          setFailedAttempts((n) => n + 1);
        });
      return;
    }

    setRunnerDoc({
      runId,
      srcDoc: buildRefereeIframeDocument(runId, code, spec.harnessCode),
    });
  };

  const passedCount = results.filter((r) => r.passed).length;
  const allPassed = results.length > 0 && passedCount === results.length;
  const hintState = React.useMemo(
    () => getLabHintState(spec, failedAttempts),
    [spec, failedAttempts],
  );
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
        <div className="flex items-center gap-2">
          <Flame className="h-4 w-4 text-brand" />
          <span className="text-[12.5px] font-semibold text-ink">{spec.title}</span>
          <span className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-dim">
            {langBadge}
          </span>
          <span className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-dim">
            v{generation}
          </span>
          {results.length > 0 && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink",
                allPassed
                  ? "border-ok/45 bg-ok/15"
                  : "border-danger/45 bg-danger/15",
              )}
            >
              <span
                aria-hidden="true"
                className={cn("h-1.5 w-1.5 rounded-full", allPassed ? "bg-ok" : "bg-danger")}
              />
              {allPassed ? "SURVIVED" : `KILLED (${passedCount}/${results.length})`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              abortRef.current?.abort();
              abortRef.current = null;
              activeRunIdRef.current = null;
              setCode(spec.starterCode);
              setGeneration(0);
              setRunning(false);
              setRunnerDoc(null);
              setResults([]);
              setError(null);
              setStdout(null);
              setFailedAttempts(0);
              setRevealedHintCount(0);
            }}
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
            Reset
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={handleSendAttempt}
          >
            <Send className="h-3 w-3" />
            Send v{generation}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="accent"
            disabled={running}
            onClick={runAdversary}
          >
            <Play className="h-3 w-3" />
            {running ? "Testing…" : "Run Adversary"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 divide-y divide-line lg:grid-cols-[1.35fr_1fr] lg:divide-x lg:divide-y-0">
        <div className="bg-canvas p-3">
          <Textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !running) {
                e.preventDefault();
                runAdversary();
              }
            }}
            spellCheck={false}
            rows={14}
            aria-label="Crucible implementation editor"
            className="min-h-[260px] resize-y border-line bg-panel p-3 font-mono text-[12px] leading-relaxed text-ink"
          />
          <p className="mt-1.5 text-[10.5px] text-dim">
            Press <kbd className="rounded border border-line bg-panel px-1 py-0.5 font-mono text-[10px] text-ink">⌘/Ctrl+Enter</kbd> to run adversary checks locally.
          </p>
        </div>

        <div className="flex flex-col gap-2 bg-panel-2/25 p-3">
          <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-dim">
            Adversary Kill Traces
          </div>

          {spec.invariants && spec.invariants.length > 0 && (
            <div className="rounded-lg border border-line bg-canvas/70 px-2.5 py-2">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-dim">
                Target invariants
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

          {results.length === 0 && !error ? (
            <p className="rounded-lg border border-dashed border-line p-4 text-[12px] text-dim">
              Edit <code className="font-mono text-ink">v{generation}</code> on the left and click{" "}
              <strong className="text-ink">Run Adversary</strong> to test your design in{" "}
              {isPython ? "an isolated local Python 3 runner" : "an isolated sandbox"}.
            </p>
          ) : (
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
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-dim">
                Stdout
              </div>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-snug text-ink">
                {stdout}
              </pre>
            </div>
          )}

          {!allPassed && failedAttempts > 0 && (
            <div className="rounded-lg border border-line bg-canvas/80 px-2.5 py-2">
              {!hintState.unlocked ? (
                <div className="flex items-center gap-1.5 text-[11px] text-dim">
                  <Lightbulb className="h-3.5 w-3.5 shrink-0 text-dim" aria-hidden />
                  <span>
                    No-hints mode — safety-net hint unlocks after{" "}
                    <strong className="font-mono tabular-nums text-ink">
                      {hintState.attemptsRemaining}
                    </strong>{" "}
                    more failed {hintState.attemptsRemaining === 1 ? "try" : "tries"}.
                  </span>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-dim">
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
                          onClick={() => setRevealedHintCount((c) => c + 1)}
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
